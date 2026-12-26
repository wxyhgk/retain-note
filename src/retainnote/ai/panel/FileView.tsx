import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react';

import { createPortal } from 'react-dom';
import { AppWindow, ArrowLeft, Check, Copy, File, FileArchive, FileCode2, FileImage, FileSpreadsheet, FileText, Folder, FolderSearch, PanelLeftOpen, Presentation, TriangleAlert, X, type LucideIcon } from '../../icons/index.ts';

import { locale, t } from '@blog/i18n/index.mjs';
import { fileSize } from '@blog/ui/file-size.mjs';
import { linesLabel } from '@blog/document/note-citations.ts';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { useStore, type Store } from '../../common/store';
import { chatFileRawUrl, chatFileRoots, openChatFile, readChatFile, revealChatFile, type ChatFile } from '../../api/chat-files';
import { RetainNoteApiError } from '../../api/http';
import { useFileLines } from '../code-highlight';
import { OFFICE_PREVIEW_LIMIT, type DocumentFailure } from '@blog/office/bytes.ts';
import { canChooseEncoding, previewEncodings, type PreviewChoice, type PreviewEncoding } from '@blog/office/preview-text.mjs';
import { SheetView } from './SheetView';
import { WordView } from './WordView';
import { COPIED_FOR } from './copy-button';
import { Diff, Markdown, useItems } from './item-base';
import { backFileView, closeFileView, fileRoots, fileView, isOutside, openFileView, parseFileRef, shownPath, type FileLines, type FileRequest, type FileMode as Mode, type FilePlace } from './file-view-state';
import type { PanelState } from './panel-state';

/**
 * A file the conversation names, looked at beside it (the AI panel's file view): clicked wherever it is written (a step
 * that read or changed it, a path in what a command printed or in what the AI said, a file changed in the turn, a file
 * given with what was said), it opens over the conversation in the 340px column (← back to it) and as a column at its
 * right where the panel is wide (AI 问答). A text in its language's colours with its lines numbered, the lines read
 * marked and scrolled to; a change as its diff (and the whole file); a picture, a PDF as themselves; a Markdown page
 * drawn; a Word document as its pages, a workbook or a CSV as a grid of its cells (WordView.tsx, SheetView.tsx); a
 * folder's files; what it cannot show (a PowerPoint, a Keynote, an archive) as a card: open it with its own app, show it
 * in Finder. Its head: the path from the notes (whole on hover; 笔记文件夹外 for one outside them), copy it, open
 * it in the editor (a page, a page's file), show it in Finder.
 *
 * After codeg's src/components/files/file-viewer-drawer.tsx and file-document-view.tsx (Apache-2.0,
 * THIRD_PARTY_NOTICES.md): a transcript's file opened read-only where the transcript is (a panel over it, its own ←
 * history), its source highlighted with numbered lines, the line asked scrolled to the middle; and Open Vetta's inline
 * preview (apps/desktop/src/renderer/shared/hooks/useRendererMarkdownModel.ts, Apache-2.0): a wide panel shows it at
 * the side, a narrow one over the conversation. Rewritten in RetainNote's own way (its server reads the file: chat-files.mjs).
 */

/** Wider than this, the panel keeps the conversation beside the file (a column each). */
const SIDE_BY_SIDE = 760;
/** Past this many lines, the rest of a file is said, not drawn (the page would crawl). */
const LINES_SHOWN = 20_000;

/** A CSV or TSV: shown as a table (its delimiter), or as its text. */
const delimiterOf = (path: string): string | undefined => (/\.csv$/iu.test(path) ? ',' : /\.tsv$/iu.test(path) ? '\t' : undefined);

/** Where a 子 AI writes (delegation-tools.mjs): ai/delegations/<id>/. */
const DELEGATION_FOLDER = /(?:^|\/)ai\/delegations\/[^/]+\/?$/u;

/** The roots, asked once (paths said from the notes). */
let asked = false;
export function useFileRoots() {
	const { roots } = useStore(fileRoots);
	useEffect(() => {
		if (asked) return;
		asked = true;
		chatFileRoots().then(
			(found) => fileRoots.set({ roots: found }),
			() => {
				asked = false;
			},
		);
	}, []);
	return roots;
}

/** Its icon, by what it is. */
export function iconOf(path: string, kind: ChatFile['kind'] | null): LucideIcon {
	if (kind === 'folder' || path.endsWith('/')) return Folder;
	if (kind === 'image') return FileImage;
	if (/\.(?:pptx?|key|odp)$/iu.test(path)) return Presentation;
	if (/\.(?:xlsx?|numbers|ods|csv|tsv)$/iu.test(path)) return FileSpreadsheet;
	if (/\.(?:docx?|pages|odt|rtfd?)$/iu.test(path)) return FileText;
	if (/\.(?:zip|gz|tgz|bz2|xz|7z|rar|tar|dmg|pkg)$/iu.test(path)) return FileArchive;
	if (/\.app\/?$/iu.test(path)) return AppWindow;
	if (/\.(?:md|markdown|txt|rst|tex)$/iu.test(path)) return FileText;
	if (kind === 'text' || /\.\w+$/u.test(path)) return FileCode2;
	return File;
}

/**
 * Where a click on a file in the conversation goes: an element with `data-file-path` (the path as written, its place
 * after it maybe), `data-file-lines` (`10-40`), `data-file-tool` (the step that changed it: its diff), `data-file-changes`
 * (a turn's changes; `data-file-changes-where`: of the notes, its path from them, or of the conversation's own folder); in an element with `data-file-of` (a 子 AI's row on its card, its column side by side), the path is
 * that conversation's (from where its AI works). Heard first (capture), so that the row it is in does not open as well.
 */
function useFileLinks(pane: HTMLElement, store: Store<PanelState>) {
	useEffect(() => {
		const targetOf = (event: Event) => {
			const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-file-path]') : null;
			if (!target || target.closest('.ai-page-link, a[data-page]')) return null;
			return pane.contains(target) || fileView.get().dock?.target.contains(target) || target.closest('.ai-aside') ? target : null;
		};
		const go = async (target: HTMLElement) => {
			const { conversation, items } = store.get();
			if (!conversation) return;
			const request = requestFor(target, conversation);
			const tool = target.dataset.fileTool ? items.find((item) => item.id === target.dataset.fileTool) : undefined;
			const diff = tool?.kind === 'tool' ? diffOf(tool, request.path, conversation.cwd) : null;
			if (diff) request.diff = diff;
			if (target.dataset.fileChanges) request.changes = target.dataset.fileChanges;
			if (target.dataset.fileChangesOf) request.changesOf = target.dataset.fileChangesOf;
			const where = target.dataset.fileChangesWhere;
			if (where === 'workspace' || where === 'notes') request.changesWhere = where;
			// A file of the notes a turn changed: its path is from the notes (blog/), not from where the AI works (its own
			// folder, since 4ee4fd75): read there; its change asked by the path it is listed by.
			if (where === 'notes' && !request.path.startsWith('/')) {
				const roots = fileRoots.get().roots ?? (await chatFileRoots().catch(() => null));
				if (roots) {
					fileRoots.set({ roots });
					request.changesPath = request.path;
					request.path = `${roots.blog.replace(/\/+$/u, '')}/${request.path}`;
				}
			}
			openFileView(request, { push: Boolean(target.closest('.ai-file-view')) });
		};
		const click = (event: MouseEvent) => {
			const target = targetOf(event);
			if (!target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			// A selection being made across it is not a click on it.
			if (!document.getSelection()?.isCollapsed && target.contains(document.getSelection()?.anchorNode ?? null)) return;
			event.preventDefault();
			event.stopPropagation();
			void go(target);
		};
		const key = (event: KeyboardEvent) => {
			if (event.key !== 'Enter' || event.isComposing) return;
			const target = targetOf(event);
			if (!target || event.target !== target) return;
			event.preventDefault();
			event.stopPropagation();
			void go(target);
		};
		document.addEventListener('click', click, true);
		document.addEventListener('keydown', key, true);
		return () => {
			document.removeEventListener('click', click, true);
			document.removeEventListener('keydown', key, true);
		};
	}, [pane, store]);
}

/**
 * The file an element with `data-file-path` names (FileView, FilePeek): the path as written, its lines (`data-file-lines`
 * or written after it); in an element with `data-file-of` (a 子 AI's row on its card), that conversation's, where the
 * server finds where it works (the parent's, as it starts them; its cwd here only says the path before the server has).
 */
export function requestFor(target: HTMLElement, conversation: { id: string; cwd: string }): FileRequest {
	const written = parseFileRef(target.dataset.filePath ?? '');
	const lines = target.dataset.fileLines ? linesOf(target.dataset.fileLines) : written.lines;
	const of = target.closest<HTMLElement>('[data-file-of]')?.dataset.fileOf;
	return of && of !== conversation.id ? { conversation: of, askedIn: conversation.id, cwd: conversation.cwd, path: written.path, lines } : { conversation: conversation.id, cwd: conversation.cwd, path: written.path, lines };
}

function linesOf(written: string): FileLines | null {
	const match = /^(\d+)(?:-(\d+))?$/u.exec(written);
	if (!match) return null;
	const from = Number(match[1]);
	return { from, to: Math.max(from, Number(match[2] ?? from)) };
}

/** The change a step made of `path` (its diff naming it, or its only one). */
function diffOf(item: Extract<ConversationItem, { kind: 'tool' }>, path: string, cwd: string): FileRequest['diff'] {
	const diffs = item.content.flatMap((content) => (content.type === 'diff' ? [content] : []));
	const same = (written: string) => written === path || (cwd && `${cwd.replace(/\/$/u, '')}/${path}` === written) || written.endsWith(`/${path}`);
	const found = diffs.find((diff) => same(diff.path)) ?? (diffs.length === 1 ? diffs[0] : undefined);
	return found ? { before: found.oldText ?? '', after: found.newText, line: found.line ?? undefined } : null;
}

/** The file view, over the conversation or beside it; nothing while no file is asked. */
export function FileView({ pane, store }: { pane: HTMLElement; store: Store<PanelState> }) {
	const { stack, dock, place } = useStore(fileView);
	const roots = useFileRoots();
	useFileLinks(pane, store);
	const shown = stack.at(-1) ?? null;
	/** Its width beside the conversation; null: over it. */
	const [side, setSide] = useState<number | null>(null);
	// Beside the conversation where there is room (AI 问答), over it in the column; the conversation drawn narrower then
	// (the pane's padding: not inherited, nothing below it styled again).
	useLayoutEffect(() => {
		const clear = () => {
			pane.classList.remove('has-file-view');
			pane.style.paddingRight = '';
		};
		if (!shown || dock) return clear();
		const measure = () => {
			const width = pane.clientWidth >= SIDE_BY_SIDE ? Math.round(Math.min(760, Math.max(380, pane.clientWidth * 0.46))) : null;
			setSide(width);
			pane.classList.add('has-file-view');
			pane.style.paddingRight = width ? `${width}px` : '';
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(pane);
		return () => {
			observer.disconnect();
			clear();
		};
	}, [pane, Boolean(shown), dock]);
	// Another conversation shown: its files are not this one's.
	const conversation = useSyncExternalStore(store.subscribe, () => store.get().conversation?.id ?? null);
	useEffect(() => {
		if (!fileView.get().dock && shown && (shown.askedIn ?? shown.conversation) !== conversation) closeFileView();
	}, [conversation]);
	if (!shown) return null;
	const view = (
		<section className={cn('ai-file-view', dock || side ? 'is-side' : 'is-over')} style={!dock && side ? { width: side } : undefined} role="dialog" aria-label={t('查看文件')} data-file-view="">
			<FileBody key={`${shown.conversation}:${stack.length}:${shown.path}:${shown.lines?.from}:${shown.changes}:${Boolean(shown.diff)}`} request={shown} depth={stack.length} roots={roots} place={place} />
		</section>
	);
	return dock ? createPortal(view, dock.target) : view;
}

const FileBody = memo(function FileBody({ request, depth, roots, place }: { request: FileRequest; depth: number; roots: ReturnType<typeof useFileRoots>; place?: FilePlace }) {
	const { actions } = useItems();
	const [file, setFile] = useState<ChatFile | null>(null);
	const [failed, setFailed] = useState<string | null>(null);
	const [texts, setTexts] = useState<{ before: string; after: string } | null>(request.diff ? { before: request.diff.before, after: request.diff.after } : null);
	const canDiff = Boolean(request.diff || request.changes);
	const [changeRead, setChangeRead] = useState(false);
	const [pickedMode, setMode] = useState<Mode | null>(place?.mode ?? null);
	const body = useRef<HTMLDivElement>(null);
	// After the contents (including line markers) have been laid out, return to the last scroll in this tab.
	useLayoutEffect(() => {
		if (!place || !body.current || (!file && !texts)) return;
		if (place.top !== undefined) body.current.scrollTop = place.top;
		if (place.left !== undefined) body.current.scrollLeft = place.left;
	}, [file, texts, place]);
	const [encoding, setEncoding] = useState<PreviewChoice>();
	const [sheetEncoding, setSheetEncoding] = useState<PreviewEncoding>();
	const root = useRef<HTMLDivElement>(null);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		let live = true;
		readChatFile(request.conversation, request.path, encoding).then(
			(found) => {
				if (!live) return;
				setFile(found);
			},
			(error: unknown) => {
				if (!live) return;
				// A 子 AI's folder (ai/delegations/<id>/) not there: it wrote nothing.
				const missing = error instanceof RetainNoteApiError && error.code === 'missing';
				setFailed(missing && DELEGATION_FOLDER.test(request.path) ? t('还没写任何文件') : error instanceof Error ? error.message : String(error));
			},
		);
		return () => {
			live = false;
		};
	}, [request, encoding]);
	useEffect(() => {
		let live = true;
		if (request.changes)
			actions.changeOf(request.changes, request.changesPath ?? request.path, request.changesOf ?? undefined, request.changesWhere ?? 'notes').then(
				(change) => {
					if (!live) return;
					setChangeRead(true);
					setTexts(change.before === null && change.after === null ? null : { before: (change.before ?? '').replace(/\n$/u, ''), after: (change.after ?? '').replace(/\n$/u, '') });
				},
				() => live && setChangeRead(true),
			);
		return () => {
			live = false;
		};
	}, [request]);
	useEffect(() => {
		root.current?.focus({ preventScroll: true });
	}, []);

	const path = file?.path ?? request.path;
	const said = file?.shown ?? shownPath(request.path, request.cwd, roots);
	const outside = file ? file.where === 'outside' : isOutside(request.path, roots);
	const cut = said.replace(/\/$/u, '').lastIndexOf('/');
	const folder = cut >= 0 ? said.slice(0, cut + 1) : '';
	const name = cut >= 0 ? said.slice(cut + 1) : said;
	const Icon = iconOf(said, file?.kind ?? null);
	const page = file?.page ?? null;
	const markdown = file?.kind === 'text' && /\.(?:md|markdown)$/iu.test(path);
	const html = file?.kind === 'text' && /\.(?:html?|xhtml)$/iu.test(path);
	const table = file?.kind === 'text' && Boolean(delimiterOf(path));
	// A file opened on a particular line starts as source. Picking another encoding
	// must not switch the reader away from the current mode.
	const mode = pickedMode ?? (canDiff ? 'diff' : request.lines ? 'file' : table ? 'sheet' : html ? 'preview' : markdown && page?.path === 'index.md' ? 'drawn' : 'file');
	// A grid or pages: they scroll themselves, filling the body.
	const fills = (file?.kind === 'office' && file.size <= OFFICE_PREVIEW_LIMIT) || (table && mode === 'sheet');
	const openInEditor = page ? (page.path === 'index.md' ? () => (request.lines ? actions.openLines(page.slug, request.lines.from, request.lines.to) : actions.openArticle(page.slug)) : actions.openArticleFile ? () => actions.openArticleFile!(page.slug, page.path) : null) : null;

	const keyDown = (event: ReactKeyboardEvent) => {
		if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
		// Not the panel's (Esc stops the AI there).
		event.preventDefault();
		event.stopPropagation();
		if (depth > 1) backFileView();
		else closeFileView();
	};
	const copyPath = async () => {
		if (!(await actions.copy(file?.path ?? request.path, null))) return;
		setCopied(true);
		window.setTimeout(() => setCopied(false), COPIED_FOR);
	};
	const reveal = () => void revealChatFile(request.conversation, request.path).catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)));

	const modes: Array<{ mode: Mode; label: string }> = [...(canDiff ? [{ mode: 'diff' as const, label: t('改动') }] : []), { mode: 'file', label: canDiff ? t('完整文件') : t('源码') }, ...(markdown ? [{ mode: 'drawn' as const, label: t('渲染') }] : []), ...(html ? [{ mode: 'preview' as const, label: t('渲染') }] : []), ...(table ? [{ mode: 'sheet' as const, label: t('表格') }] : [])];
	return (
		<div ref={root} className="ai-file-view-inner" tabIndex={-1} onKeyDown={keyDown}>
			<header className="ai-file-head">
				{depth > 1 && (
					<button type="button" className="ai-file-icon-button" title={t('返回')} aria-label={t('返回')} onClick={backFileView}>
						<ArrowLeft aria-hidden />
					</button>
				)}
				<Icon className="ai-file-kind" aria-hidden />
				<span className="ai-file-path" title={path} dir="ltr">
					{/* Its folder cut at its start (…/deep/folder/), its name kept: a long path cut in the middle. */}
					{folder && (
						<span className="ai-file-folder" dir="rtl">
							<span dir="ltr">{folder}</span>
						</span>
					)}
					<span className="ai-file-name">{name}</span>
				</span>
				{request.lines && (
					<span className="ai-file-lines" title={t('第 {from}–{to} 行', { from: request.lines.from, to: request.lines.to })}>
						{linesLabel(request.lines.from, request.lines.to)}
					</span>
				)}
				<span className="ai-file-actions">
					<button type="button" className="ai-file-icon-button" title={copied ? t('已复制') : t('复制路径')} aria-label={t('复制路径')} onClick={() => void copyPath()}>
						{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
					</button>
					{openInEditor && (
						<button type="button" className="ai-file-icon-button" title={t('在编辑器打开')} aria-label={t('在编辑器打开')} onClick={openInEditor}>
							<PanelLeftOpen aria-hidden />
						</button>
					)}
					<button type="button" className="ai-file-icon-button" title={/Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示')} aria-label={/Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示')} onClick={reveal}>
						<FolderSearch aria-hidden />
					</button>
					<button type="button" className="ai-file-icon-button" title={t('关上（Esc）')} aria-label={t('关上')} onClick={closeFileView}>
						<X aria-hidden />
					</button>
				</span>
			</header>
			{(outside || modes.length > 1 || (file && file.kind !== 'folder')) && (
				<div className="ai-file-sub">
					{modes.length > 1 && file?.kind !== 'folder' && (
						<span className="ai-file-modes" role="tablist" aria-label={t('怎么看')}>
							{modes.map((each) => (
								<button key={each.mode} type="button" role="tab" aria-selected={mode === each.mode} className={cn('ai-file-mode', mode === each.mode && 'is-on')} onClick={() => {
									if (place) place.mode = each.mode;
									setMode(each.mode);
								}}>
									{each.label}
								</button>
							))}
						</span>
					)}
					{outside && (
						<span className="ai-file-outside" title={t('这个文件不在笔记文件夹里')}>
							<TriangleAlert aria-hidden />
							{t('笔记文件夹外')}
						</span>
					)}
					{file?.kind === 'text' && mode !== 'diff' && (
						file.marked ? <span className="ai-file-encoding">{previewEncodings[file.encoding]}</span> : (
							<select className="ai-file-encoding" aria-label={t('预览编码')} value={encoding ?? ''} onChange={(event) => {
								const choice = event.target.value;
								setFailed(null);
								setSheetEncoding(undefined);
								setEncoding(canChooseEncoding(choice) ? choice : undefined);
							}}>
								<option value="">{encoding ? t('自动识别') : t('自动 · {encoding}', { encoding: previewEncodings[mode === 'sheet' && sheetEncoding ? sheetEncoding : file.encoding] })}</option>
								{Object.keys(previewEncodings).filter(canChooseEncoding).map((key) => <option key={key} value={key}>{previewEncodings[key]}</option>)}
							</select>
						)
					)}
					{file && file.kind !== 'folder' && <span className="ai-file-size">{fileSize(file.size)}</span>}
				</div>
			)}
			<div ref={body} className={cn('ai-file-body', fills && !failed && 'is-fill')} onScroll={place ? event => {
				place.top = event.currentTarget.scrollTop;
				place.left = event.currentTarget.scrollLeft;
			} : undefined}>
				{mode === 'diff' ? (
					texts ? (
						<div className="ai-file-diff">
							<Diff bare path={path} before={texts.before} after={texts.after} line={request.diff?.line} />
						</div>
					) : changeRead || failed ? (
						<p className="ai-file-note">{t('不是文本文件，看不了改动')}</p>
					) : (
						<p className="ai-file-note">{t('正在读…')}</p>
					)
				) : failed ? (
					<p className="ai-file-note is-failed" role="alert">
						<TriangleAlert aria-hidden />
						{failed}
					</p>
				) : !file ? (
					<p className="ai-file-note">{t('正在读…')}</p>
				) : mode === 'sheet' && file.kind === 'text' && table ? (
					<TableText key={encoding ?? 'auto'} file={file} request={request} encoding={encoding} onEncoding={setSheetEncoding} />
				) : (
					<FileContent file={file} request={request} mode={mode} reveal={reveal} onFailed={setFailed} />
				)}
			</div>
		</div>
	);
});

function FileContent({ file, request, mode, reveal, onFailed }: { file: ChatFile; request: FileRequest; mode: Mode; reveal: () => void; onFailed: (message: string) => void }) {
	if (file.kind === 'image') return <Picture src={chatFileRawUrl(request.conversation, request.path)} alt={file.shown} />;
	if (file.kind === 'pdf') return <iframe className="ai-file-pdf" src={chatFileRawUrl(request.conversation, request.path)} title={file.shown} />;
	if (file.kind === 'binary') return <Unshown file={file} request={request} reveal={reveal} onFailed={onFailed} />;
	if (file.kind === 'office') return <Office file={file} request={request} reveal={reveal} onFailed={onFailed} />;
	if (file.kind === 'folder') return <FolderList file={file} request={request} />;
	if (mode === 'preview' && /\.(?:html?|xhtml)$/iu.test(file.path))
		return (
			<>
				<iframe className="ai-file-html" sandbox="allow-scripts" srcDoc={file.text} title={file.shown} />
				{file.truncated && <p className="ai-file-note is-foot">{t('只显示了前 {shown}（文件共 {size}）', { shown: fileSize(file.bytesRead), size: fileSize(file.size) })}</p>}
			</>
		);
	if (mode === 'drawn')
		return (
			<div className="ai-file-drawn">
				<Markdown className="ai-message" text={file.text.replace(/^---\n[\s\S]*?\n---\n/u, '')} />
			</div>
		);
	return (
		<>
			<CodeLines name={file.path.split('/').pop() ?? file.path} text={file.text} lines={request.lines ?? null} />
			{file.truncated && <p className="ai-file-note is-foot">{t('只显示了前 {shown}（文件共 {size}）', { shown: fileSize(file.bytesRead), size: fileSize(file.size) })}</p>}
		</>
	);
}

/** Why a Word or Excel file was not drawn, said on its card. */
function failureNote(reason: DocumentFailure, message?: string): string {
	if (reason === 'encrypted') return t('这个文件有密码，这里打不开');
	if (reason === 'invalid') return t('读不懂这个文件，可能已损坏或不是它的格式');
	return message ?? t('读不到这个文件');
}

/**
 * A Word document (its pages) or a workbook (its sheets); too large, or not drawn (a password, broken), its card
 * (Unshown) saying why.
 */
function Office({ file, request, reveal, onFailed }: { file: Extract<ChatFile, { kind: 'office' }>; request: FileRequest; reveal: () => void; onFailed: (message: string) => void }) {
	const [failure, setFailure] = useState<string | null>(null);
	const name = file.path.replace(/\/$/u, '').split('/').pop() ?? file.shown;
	const url = chatFileRawUrl(request.conversation, request.path);
	const failed = (reason: DocumentFailure, message?: string) => setFailure(failureNote(reason, message));
	if (file.size > OFFICE_PREVIEW_LIMIT) return <Unshown file={file} request={request} reveal={reveal} onFailed={onFailed} note={t('文件太大，这里不显示')} />;
	if (failure) return <Unshown file={file} request={request} reveal={reveal} onFailed={onFailed} note={failure} />;
	return file.office === 'document' ? <WordView url={url} name={name} onFailed={failed} /> : <SheetView url={url} name={name} onFailed={failed} />;
}

/** A CSV or TSV as a table: the whole file (its text here may be only its start), read as a workbook is. */
function TableText({ file, request, encoding, onEncoding }: { file: Extract<ChatFile, { kind: 'text' }>; request: FileRequest; encoding?: PreviewChoice; onEncoding(encoding: PreviewEncoding): void }) {
	const [failure, setFailure] = useState<string | null>(null);
	if (file.size > OFFICE_PREVIEW_LIMIT) return <p className="ai-file-note">{t('文件太大，这里不显示')}</p>;
	if (failure)
		return (
			<p className="ai-file-note is-failed" role="alert">
				<TriangleAlert aria-hidden />
				{failure}
			</p>
		);
	return <SheetView url={chatFileRawUrl(request.conversation, request.path)} name={file.shown} delimiter={delimiterOf(file.path)} encoding={encoding} onEncoding={onEncoding} onFailed={(reason, message) => setFailure(failureNote(reason, message))} />;
}

/**
 * What the panel cannot show (a PowerPoint, a Keynote, an archive; a Word or Excel file it could not draw: `note` says
 * why): what it is (its name, size, when it was changed) and two ways on: open it with its own app, show it in Finder.
 * Asked from another device, no opening (it would open on the Mac, not there).
 */
function Unshown({ file, request, reveal, onFailed, note }: { file: Extract<ChatFile, { kind: 'binary' | 'office' }>; request: FileRequest; reveal: () => void; onFailed: (message: string) => void; note?: string }) {
	const name = file.path.replace(/\/$/u, '').split('/').pop() ?? file.shown;
	const Icon = iconOf(name, null);
	const [opening, setOpening] = useState(false);
	const openIt = () => {
		setOpening(true);
		openChatFile(request.conversation, request.path).then(
			() => setOpening(false),
			(error: unknown) => {
				setOpening(false);
				onFailed(error instanceof Error ? error.message : String(error));
			},
		);
	};
	const changed = new Date(file.modified).toLocaleString(locale(), { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
	const finder = /Mac/u.test(navigator.platform) ? t('在 Finder 中显示') : t('在文件管理器中显示');
	return (
		<div className="ai-file-unshown">
			<Icon className="ai-file-unshown-icon" aria-hidden />
			<p className="ai-file-unshown-name">{name}</p>
			<p className="ai-file-unshown-facts">
				<span>{fileSize(file.size)}</span>
				<span>{t('修改于 {time}', { time: changed })}</span>
			</p>
			<p className="ai-file-unshown-note">{note ?? t('这里看不了这种文件')}</p>
			<div className="ai-file-unshown-actions">
				{file.opens && (
					<button type="button" className="ai-file-unshown-button is-primary" disabled={opening} onClick={openIt}>
						{t('用默认应用打开')}
					</button>
				)}
				<button type="button" className="ai-file-unshown-button" onClick={reveal}>
					{finder}
				</button>
			</div>
		</div>
	);
}

/** A picture: fitted, or (clicked) as large as it is. */
function Picture({ src, alt }: { src: string; alt: string }) {
	const [whole, setWhole] = useState(false);
	return (
		<div className={cn('ai-file-picture', whole && 'is-whole')}>
			<img src={src} alt={alt} title={whole ? t('适应窗口') : t('原始大小')} onClick={() => setWhole(!whole)} />
		</div>
	);
}

/** A folder's files, each opened over it (← back). */
function FolderList({ file, request }: { file: Extract<ChatFile, { kind: 'folder' }>; request: FileRequest }) {
	if (!file.entries.length) return <p className="ai-file-note">{t('空文件夹')}</p>;
	return (
		<ul className="ai-file-entries">
			{file.entries.map((entry) => {
				const Icon = entry.folder ? Folder : iconOf(entry.name, null);
				return (
					<li key={entry.name}>
						<button type="button" className="ai-file-entry" onClick={() => openFileView({ conversation: request.conversation, askedIn: request.askedIn, cwd: request.cwd, path: `${file.path.replace(/\/$/u, '')}/${entry.name}` }, { push: true })}>
							<Icon aria-hidden />
							<span className="ai-file-entry-name">{entry.folder ? `${entry.name}/` : entry.name}</span>
							{entry.size !== null && <span className="ai-file-entry-size">{fileSize(entry.size)}</span>}
						</button>
					</li>
				);
			})}
			{file.more > 0 && <li className="ai-file-note">{t('还有 {count} 个没列出', { count: file.more })}</li>}
		</ul>
	);
}

/** A text with its lines numbered, in its language's colours; the lines asked marked, the first of them in the middle. */
function CodeLines({ name, text, lines: marked }: { name: string; text: string; lines: FileLines | null }) {
	const lines = useFileLines(name, text.replace(/\n$/u, ''));
	const shown = useMemo(() => lines.slice(0, LINES_SHOWN), [lines]);
	const box = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (!marked) return;
		const first = box.current?.querySelector<HTMLElement>(`[data-line="${marked.from}"]`);
		if (!first || !box.current) return;
		const scroller = box.current.closest<HTMLElement>('.ai-file-body') ?? box.current;
		scroller.scrollTop = Math.max(0, first.offsetTop - scroller.clientHeight / 3);
	}, [marked?.from, shown.length > 0]);
	const width = String(shown.length).length;
	return (
		<div ref={box} className="ai-file-code" role="table" aria-label={name} style={{ ['--line-digits' as string]: width }}>
			{shown.map((tokens, at) => {
				const number = at + 1;
				const on = marked && number >= marked.from && number <= marked.to;
				return (
					<div key={at} className={cn('ai-file-line', on && 'is-marked')} data-line={number} role="row">
						<span className="ai-file-number" aria-hidden>
							{number}
						</span>
						<span className="ai-file-text">
							{tokens.length ? tokens.map(([words, classes], index) => (classes ? <span key={index} className={classes}>{words}</span> : words)) : ' '}
						</span>
					</div>
				);
			})}
			{lines.length > LINES_SHOWN && <p className="ai-file-note is-foot">{t('后面还有 {count} 行没显示', { count: lines.length - LINES_SHOWN })}</p>}
		</div>
	);
}
