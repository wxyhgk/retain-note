import { ChangeSet, type ChangeSpec } from '@codemirror/state';
import { diffChars } from 'diff';
import { mergeMarkdownBody } from '@blog/document/merge.ts';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { t } from '@blog/i18n/index.mjs';
import type { EditorView } from '@milkdown/prose/view';
import type { ArticleSession } from '../state/article-session';
import type { RetainNoteEditor } from '../editor/retainnote-editor';
import type { PageChannel } from './channel';
import { bindPresence } from './native-presence';
import { writable } from './types';

type NativeEditor = {
	view(): EditorView | null;
	markdown(): string;
	settle(): void;
	apply(body: string, options: { undoable: boolean }): Promise<string>;
};

const lf = (value: string) => value.replace(/\r\n?/gu, '\n');

/** Minimal UTF-16 edits keep concurrent Y.Text insertions and comment anchors intact. */
function edits(before: string, after: string) {
	const parts = diffChars(before, after, { maxEditLength: 1024 });
	if (!parts) {
		// Bound work on a large paste. Keep both unchanged ends, including whole surrogate pairs.
		let start = 0, end = 0;
		const n = Math.min(before.length, after.length);
		while (start < n && before[start] === after[start]) start++;
		if (start && /[\uD800-\uDBFF]/u.test(before[start - 1]!)) start--;
		while (end < n - start && before.at(-end - 1) === after.at(-end - 1)) end++;
		if (end && /[\uDC00-\uDFFF]/u.test(before.at(-end)!)) end--;
		return ChangeSet.of({ from: start, to: before.length - end, insert: after.slice(start, after.length - end) }, before.length);
	}
	const changes: ChangeSpec[] = [];
	let pos = 0;
	for (const part of parts) {
		if (part.added) changes.push({ from: pos, insert: part.value });
		else {
			if (part.removed) changes.push({ from: pos, to: pos + part.value.length });
			pos += part.value.length;
		}
	}
	return ChangeSet.of(changes, before.length);
}

/**
 * The visible editor owns input, selection and undo. The offscreen Markdown view
 * supplies the shared coordinates and durable Yjs transport for both surfaces.
 */
export function bindMarkdown(channel: PageChannel, editor: NativeEditor, initialBody: string) {
	const view = editor.view();
	if (!view || !channel.editor()) throw new Error(t('请等待页面载入后再共享'));
	let raw = lf(initialBody);
	let normalized = lf(editor.markdown());
	let active = true;
	let composing = false;
	let applying = false;
	let pushing = false;
	let pending: Promise<void> | undefined;
	let queued = false;
	let timer: number | undefined;
	let failed = false;
	let unreported = false;
	const inComposition = () => composing || view.composing;
	const unbindPresence = bindPresence(channel, view);
	let lastDoc = channel.editor()?.state.doc;

	function changed(markdown: string) {
		if (!active || applying || inComposition()) return;
		const next = lf(markdown);
		if (next === normalized) { unreported = false; return; }
		const cm = channel.editor();
		if (!cm || channel.state().ended || !writable(channel.state().role)) {
			unreported = true;
			return;
		}
		unreported = false;
		// Preserve the original spelling of every untouched block, including trailing newlines.
		const target = mergeMarkdownBody(raw, next).body;
		const actual = cm.state.doc.toString();
		let changes = edits(raw, target);
		// A peer may have typed while an IME or the editor's delayed listener held our input.
		if (actual !== raw) changes = changes.map(edits(raw, actual));
		pushing = true;
		try {
			if (!changes.empty) cm.dispatch({ changes });
			raw = target;
			normalized = next;
			lastDoc = cm.state.doc;
		} finally {
			pushing = false;
		}
		if (cm.state.doc.toString() !== raw) schedule();
	}

	async function pull() {
		if (!active || applying || inComposition()) return;
		const cm = channel.editor();
		if (!cm) return;
		// Report local typing before the remote transaction touches the document.
		editor.settle();
		if (unreported) return;
		const body = cm.state.doc.toString();
		if (body === raw) return;
		applying = true;
		try {
			const rendered = await editor.apply(body, { undoable: false });
			if (!active) return;
			raw = body;
			normalized = lf(rendered);
			failed = false;
		} catch {
			failed = true;
			channel.patch({ error: t('同步内容暂时无法显示，请保留本地修改后重试') });
		} finally {
			applying = false;
		}
		if (active && !failed && channel.editor()?.state.doc.toString() !== raw) schedule();
	}

	function schedule() {
		if (queued || !active) return;
		queued = true;
		// Never dispatch to CodeMirror from its own update listener.
		queueMicrotask(() => {
			queued = false;
			if (active && !applying && !inComposition()) pending = pull();
		});
	}
	const stop = channel.subscribe(() => {
		const doc = channel.editor()?.state.doc;
		if (doc === lastDoc) return;
		lastDoc = doc;
		if (!pushing) schedule();
	});
	const start = () => { composing = true; window.clearTimeout(timer); };
	const end = () => {
		timer = window.setTimeout(() => {
			if (!active) return;
			composing = false;
			if (view.composing) { end(); return; }
			// Also cover a composition reported by the editor before compositionend.
			editor.settle();
			changed(editor.markdown());
			schedule();
		}, 24);
	};
	view.dom.addEventListener('compositionstart', start, true);
	view.dom.addEventListener('compositionend', end, true);
	schedule();

	return {
		changed,
		async flush() {
			if (!active || inComposition()) return false;
			await pending;
			if (!active || inComposition()) return false;
			editor.settle();
			changed(editor.markdown());
			await pull();
			if (failed || unreported || inComposition() || !active || !await channel.flush()) return false;
			// An acknowledgement can take several seconds. Keep a late keystroke on this page.
			if (!active || inComposition()) return false;
			await pending;
			if (!active || inComposition()) return false;
			editor.settle();
			return !unreported && !failed && !channel.state().dirty;
		},
		destroy() {
			active = false;
			window.clearTimeout(timer);
			view.dom.removeEventListener('compositionstart', start, true);
			view.dom.removeEventListener('compositionend', end, true);
			stop();
			unbindPresence();
		},
	};
}

export function bindNative(channel: PageChannel, editor: RetainNoteEditor, session: ArticleSession) {
	const source = session.current.source;
	const binding = bindMarkdown(channel, editor, parseRetainNoteDocument(source).body.raw);
	const detach = session.attachSharing({
		changed: binding.changed,
		flush: binding.flush,
		dirty: () => channel.state().dirty || channel.state().writeback === 'failed',
		saveProperties: (previous, next) => channel.saveProperties(previous, next),
	});
	let lastDoc: import('@codemirror/state').Text | undefined, lastPrefix: string | undefined, lastRevision: string | undefined;
	function sync() {
		const doc = channel.editor()?.state.doc;
		const { prefix, properties, revision } = channel.state();
		if (!doc || (lastDoc === doc && lastPrefix === prefix && lastRevision === revision)) return;
		lastDoc = doc;
		lastPrefix = prefix;
		lastRevision = revision;
		session.receiveSharing(doc.toString(), prefix, properties, revision);
	}
	const stop = channel.subscribe(sync);
	sync();
	return {
		changed: binding.changed,
		flush: () => session.flush(),
		destroy() {
			stop();
			binding.destroy();
			detach();
		},
	};
}
