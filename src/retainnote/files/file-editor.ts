import { basicSetup } from 'codemirror';
import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';

import { textFileLanguage } from '@blog/markdown/code-files/languages.mjs';
import { t } from '@blog/i18n/index.mjs';
import { openBlockSheet } from '@blog/ui/block-sheet.ts';
import { articleFileSnapshot, externalEditors, openArticleFileInApp, restoreArticleFileVersion, saveArticleFile, uploadArticleFile } from '../api/article-files';
import { RetainNoteApiError } from '../api/http';
import { showToast } from '../common/toast';
import { annotateFile } from '../ai/panel/file-annotation';
import { drawFileHistory, versionText } from './file-history-view';
import { fileLineBreaks, fileText, sameFileText } from './file-line-breaks';
import { fileDraft, keepFileDraft, trackFileSave } from './file-editor-drafts';
import { openExternalEditor, preferredEditor } from './file-open';
import { fileSelection } from './file-selection';
import { codeFileLanguageDescriptions } from '../editor/code-files';

type EditorOptions = { slug: string; path: string; saved?(path: string): void; toast(message: string, error?: boolean): void; initial?: 'file' | 'history'; attachText(text: string): void };
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function button(label: string, run: () => void): HTMLButtonElement {
	const control = document.createElement('button');
	control.type = 'button';
	control.className = 'block-sheet-action';
	control.textContent = label;
	control.addEventListener('click', run);
	return control;
}

/** Like Kettu src/renderer/src/stores/files.ts, serialize saves against the
 * exact bytes last acknowledged. Only a successful save may close a dirty
 * editor, launch another app or proceed to a history restore. */
export function openFileEditor(options: EditorOptions): void {
	const { slug, path, saved, toast, initial, attachText } = options;
	const name = path.split('/').pop() ?? path;
	const key = 'retainnote.fileDraft.' + JSON.stringify([slug, path]);
	const status = document.createElement('span');
	status.className = 'file-editor-status';
	const notice = document.createElement('div');
	notice.className = 'file-editor-conflict';
	notice.hidden = true;
	const lock = new Compartment();
	let view: EditorView | null = null;
	let kept: EditorState | null = null;
	let revision = '';
	let bom = '';
	let pending: Promise<void> | null = null;
	let restoring = false;
	let discarded = false;
	let reread: { text: string; revision: string } | null = null;

	const changed = () => !!view && (!kept || !sameFileText(view.state, kept));
	const say = () => {
		status.textContent = pending ? t('正在保存…') : !view ? '' : changed() ? t('有改动，⌘S 保存') : t('已保存');
	};
	const draft = () => ({ text: bom + fileText(view!.state), revision });

	function save(): Promise<void> {
		if (!view || (!changed() && !pending)) return Promise.resolve();
		const state = view.state;
		const write = (pending ?? Promise.resolve()).then(async () => {
			if (!kept || !sameFileText(state, kept)) {
				const result = await saveArticleFile(slug, path, bom + fileText(state), revision);
				revision = result.revision;
				kept = state;
				saved?.(path);
			}
			if (pending === write) {
				keepFileDraft(key, null);
				notice.hidden = true;
			}
		}).finally(() => {
			if (pending === write) pending = null;
			say();
		});
		pending = write;
		trackFileSave(key, write);
		say();
		return write;
	}

	function failed(error: unknown): void {
		if (!sheet.isOpen() || !view) {
			if (!sheet.isOpen()) showToast(t('{path} 没能保存，已留下草稿', { path }), { error: true, action: { label: t('查看草稿'), run: () => openFileEditor({ ...options, initial: 'file' }) } });
			else toast(errorText(error), true);
			return;
		}
		if (changed()) keepFileDraft(key, draft());
		const conflict = error instanceof RetainNoteApiError && error.status === 409;
		showProblem(conflict ? t('磁盘上的文件已改动或删除，未覆盖。草稿仍在。') : errorText(error));
	}

	function showProblem(message: string): void {
		sheet.select('file');
		const label = document.createElement('span');
		label.setAttribute('role', 'alert');
		label.textContent = message;
		const controls = document.createElement('div');
		const comparison = document.createElement('div');
		controls.append(
			label,
			button(t('比较磁盘版本'), () => {
				void readDisk().then(({ text }) => {
					if (!view) return;
					comparison.replaceChildren(t('磁盘版本（标出与草稿不同的内容）'), versionText(text, draft().text));
				}).catch((error) => { comparison.textContent = errorText(error); });
			}),
			button(t('重新读取'), () => {
				if (pending || restoring || (changed() && !window.confirm(t('放弃草稿，重新读取磁盘上的文件？')))) return;
				const current = view?.state;
				void readDisk().then((snapshot) => {
					if (!view || !current || !sameFileText(current, view.state) || pending || restoring) return;
					reread = snapshot;
					keepFileDraft(key, null);
					sheet.redraw('file');
				}).catch((error) => { comparison.textContent = errorText(error); });
			}),
			button(t('另存副本'), () => {
				if (!view || pending || restoring) return;
				const state = view.state;
				const suffix = name.lastIndexOf('.');
				const copy = suffix > 0 ? name.slice(0, suffix) + '-copy' + name.slice(suffix) : name + '-copy';
				void uploadArticleFile(slug, 'assets', new File([draft().text], copy)).then(({ path: placed }) => {
					saved?.(placed);
					toast(t('副本已保存到 {path}', { path: placed }));
					if (!view || !sameFileText(state, view.state) || pending) return;
					keepFileDraft(key, null);
					discarded = true;
					sheet.close();
				}).catch((error) => { comparison.textContent = errorText(error); });
			}),
			button(t('关闭并保留草稿'), () => {
				if (!view || pending || restoring) return;
				keepFileDraft(key, changed() ? draft() : null);
				discarded = true;
				sheet.close();
			}),
		);
		notice.replaceChildren(controls, comparison);
		notice.hidden = false;
	}

	async function restore(id: string, expected: string) {
		if (restoring) throw new Error(t('正在恢复，请稍候'));
		restoring = true;
		view?.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(true)) });
		try {
			if (!view && await fileDraft(key)) throw new Error(t('请先在文件标签中检查未保存的草稿'));
			const modified = changed() || !!pending;
			await save().catch((error) => { failed(error); throw error; });
			if (!sheet.isOpen()) throw new Error(t('已关闭，取消恢复'));
			await restoreArticleFileVersion(slug, id, path, modified ? revision : expected);
		} finally {
			restoring = false;
			view?.dispatch({ effects: lock.reconfigure([]) });
		}
	}

	const sheet = openBlockSheet({
		kind: textFileLanguage(path) ?? t('文件'),
		title: path,
		tabs: [
			{
				key: 'file',
				label: t('文件'),
				wide: true,
				draw(panel) {
					panel.classList.add('file-editor');
					const note = document.createElement('p');
					note.className = 'file-editor-note';
					note.textContent = t('正在读 {path}…', { path });
					panel.append(note);
					void read(panel, note);
					return () => {
						// A replacement bypasses beforeClose. Snapshot before destroying the view.
						if (!sheet.isOpen() && !discarded && view && (changed() || pending)) {
							keepFileDraft(key, draft());
							void save().catch(failed);
						}
						view?.destroy();
						view = null;
						kept = null;
						notice.hidden = true;
					};
				},
			},
			{
				key: 'history',
				label: t('历史版本'),
				wide: true,
				draw: (panel) => drawFileHistory(panel, {
					slug, path, toast, restore,
					restored() {
						saved?.(path);
						sheet.redraw('file');
					},
				}),
			},
		],
		initial,
		beforeClose() {
			if (restoring) return false;
			if (discarded) return true;
			if (!pending && !changed()) {
				if (view) keepFileDraft(key, null);
				return true;
			}
			void save().then(() => sheet.close()).catch(failed);
			return false;
		},
		onClose: () => window.removeEventListener('keydown', escape, true),
		actions: [
			{ label: t('用默认程序打开'), run: () => launch(() => openArticleFileInApp(slug, path)) },
			{ label: t('保存'), title: '⌘S', primary: true, run: () => void save().catch(failed) },
		],
	});

	function launch(action: () => Promise<unknown>) {
		if (restoring) return;
		void save().then(() => {
			if (sheet.isOpen() && !changed()) void action().catch((error) => toast(errorText(error), true));
		}, failed);
	}

	function escape(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || event.isComposing) return;
		if (view?.dom.querySelector('.cm-tooltip-autocomplete, .cm-search')) return;
		event.preventDefault();
		event.stopPropagation();
		sheet.close();
	}
	window.addEventListener('keydown', escape, true);

	async function readDisk() {
		const { text, revision } = await articleFileSnapshot(slug, path);
		if (text === null) throw new Error(t('{path} 不是 UTF-8 文本，请用外部编辑器打开', { path }));
		return { text, revision };
	}

	async function read(panel: HTMLElement, note: HTMLElement): Promise<void> {
		const recovered = await fileDraft(key);
		let snapshot;
		try {
			snapshot = recovered ?? reread ?? await readDisk();
			reread = null;
		} catch (error) {
			note.textContent = errorText(error);
			return;
		}
		if (!sheet.isOpen() || !note.isConnected) return;
		revision = snapshot.revision;
		bom = snapshot.text.startsWith('\ufeff') ? '\ufeff' : '';
		const text = snapshot.text.slice(bom.length);
		note.remove();
		panel.append(notice);
		const language = new Compartment();
		const bar = document.createElement('div');
		bar.className = 'file-editor-selection';
		bar.hidden = true;
		const hint = document.createElement('span');
		hint.setAttribute('role', 'status');
		const ask = document.createElement('button');
		ask.type = 'button';
		ask.className = 'block-sheet-action';
		ask.textContent = t('选中问 AI');
		ask.addEventListener('click', () => {
			if (!view || !sheet.isOpen()) return;
			const dirty = changed();
			const quote = fileSelection(`blog/${slug}/${path}`, view.state.doc, view.state.selection.main, dirty);
			if (!quote) {
				hint.textContent = t('请先选中要提问的文字');
				return;
			}
			// Closing an editor saves its changes. Taking a quote must never write a draft.
			if (!dirty) sheet.close();
			attachText(quote);
			if (dirty) {
				ask.disabled = true;
				hint.textContent = t('已附到 AI 草稿。关闭编辑器后可继续提问。');
			}
		});
		const annotate = button(t('批注'), () => {
			if (!view || !sheet.isOpen()) return;
			const { doc, selection } = view.state;
			let { from, to } = selection.main;
			const raw = doc.sliceString(from, to);
			if (!raw.trim()) return;
			from += raw.match(/^\n*/u)![0].length;
			to -= raw.match(/\n*$/u)![0].length;
			const first = doc.lineAt(from);
			const last = doc.lineAt(to - 1);
			const dirty = changed();
			annotateFile({ slug, path, from: first.number, to: last.number, text: doc.sliceString(from, to), dirty,
				prefix: doc.sliceString(first.from, from), suffix: doc.sliceString(to, last.to) });
			if (!dirty) sheet.close();
			else hint.textContent = t('已添加批注，草稿仍未保存');
		});
		bar.append(hint, annotate, ask);
		view = new EditorView({
			parent: panel,
			state: EditorState.create({
				doc: text,
				extensions: [
					keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (void save().catch(failed), true) }]),
					fileLineBreaks(text),
					lock.of(restoring ? EditorState.readOnly.of(true) : []),
					basicSetup,
					language.of([]),
					EditorView.updateListener.of((update) => {
						if (update.docChanged) say();
						if (update.selectionSet || update.docChanged) {
							bar.hidden = update.state.selection.main.empty;
							hint.textContent = t('仅将选区和行号附到 AI 草稿');
							ask.disabled = false;
						}
					}),
				],
			}),
		});
		kept = recovered ? null : view.state;
		if (recovered) showProblem(t('有未保存的草稿，请比较磁盘版本后再保存。'));
		panel.append(bar);
		say();
		view.focus();
		// Its language's colours, once loaded (Python, Fortran, a Gaussian input…).
		const described = LanguageDescription.matchFilename([...codeFileLanguageDescriptions, ...languages], name) ?? LanguageDescription.matchLanguageName([...codeFileLanguageDescriptions, ...languages], textFileLanguage(path) ?? '', true);
		const support = await described?.load().catch(() => null);
		if (support && view && bar.isConnected) view.dispatch({ effects: language.reconfigure(support) });
	}

	status.setAttribute('role', 'status');
	document.querySelector('.block-sheet-actions')?.prepend(status);
	void externalEditors().then((list) => {
		if (!sheet.isOpen() || !list.length) return;
		const picker = document.createElement('select');
		picker.className = 'block-sheet-action';
		picker.setAttribute('aria-label', t('外部编辑器'));
		for (const { name, id } of list) picker.append(new Option(name, id));
		picker.value = preferredEditor(list)!.id;
		const open = button(t('外部打开'), () => launch(() => openExternalEditor(slug, path, picker.value)));
		status.after(picker, open);
	}).catch(() => {});
}
