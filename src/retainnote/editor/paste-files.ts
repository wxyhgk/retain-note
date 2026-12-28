import { blockMenuAPI } from '@milkdown/crepe/feature/block-edit';
import { parserCtx, schemaCtx, serializerCtx } from '@milkdown/kit/core';
import { Slice, type Node as ProseNode } from '@milkdown/prose/model';
import { Plugin, TextSelection, type EditorState } from '@milkdown/prose/state';
import { CellSelection } from '@milkdown/prose/tables';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { articlePath } from '@blog/markdown/articles/article-references.mjs';
import { figureOriginal, withOriginal } from '@blog/markdown/figures/figures.mjs';
import { decoded, isPicture, pictureUrl } from '@blog/answer-text/references.ts';
import { selectBlockInHand } from '@blog/editor-kit/blocks/block-keys.ts';
import { BlockRangeSelection, selectableBlock, selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';
import { htmlWithCopied, readCopied, writeCopied, type Copied } from '@blog/editor-kit/clipboard/copied.ts';
import { closeWholeEnds, placePasted, unwrapLoneColumn } from '@blog/editor-kit/clipboard/fit.ts';
import { adopted, blockClipboardOf } from '@blog/editor-kit/clipboard/blocks.ts';
import { linkPath } from '../files/article-files.ts';
import { linkedArticleFile } from './file-links.ts';
import { blocksAsPage, pagesIn } from './move-blocks.ts';
import { showToast } from '../common/toast.ts';
import { t } from '@blog/i18n/index.mjs';

/**
 * Blocks copied in the RetainNote and pasted in it, as they were (clipboard/copied.ts: its own kind on the clipboard,
 * the same in the HTML): the slice the editor had, else its Markdown. And their files, as SiYuan's go between
 * notebooks that keep their own: a page's files are in its own folder (`./assets/paper.pdf`), so a PDF's card, a
 * picture or a structure's `@file` pasted in another page would point at nothing there. The copy says which page it
 * came from and the files it shows; the paste has them copied into the open page first (one of the same name there
 * already is kept, the one coming in named beside it), and its links pointed at them. Pictures an AI's answer shows
 * from this machine come into the page's `img/`.
 */

export type PasteFilesHost = {
	/** The open page's folder, or null when none is open. */
	page(): string | null;
	/** Files of page `from` copied into the open page: where each one is now (missing ones left out). */
	fromPage(from: string, paths: readonly string[]): Promise<Record<string, string>>;
	/** Files put into the open page (pictures into `img/`): their paths in it. */
	upload(files: File[]): Promise<string[]>;
	/** Page blocks cut from page `from` are in the open page now: the pages they are, that were under that one, go under this. */
	cutPages(from: string, pages: string[]): void;
	report(message: string, error?: boolean): void;
};

const FILE_DIRECTIVE = /^(@file[ \t]+)(\S.*?)([ \t]*)$/gmu;
const PATH_ATTRIBUTES = ['href', 'src', 'poster', 'url'];

/** The page's files a slice shows: in links and pictures, the `@file` lines of blocks, and what the plugins' blocks say they show. */
export function filesInSlice(slice: Slice): string[] {
	const found = new Set<string>();
	slice.content.descendants((node) => {
		for (const attrs of [node.attrs, ...node.marks.map((mark) => mark.attrs)])
			for (const name of PATH_ATTRIBUTES) {
				const value = attrs[name];
				const path = typeof value === 'string' ? linkedArticleFile(value) : null;
				if (path) found.add(path);
			}
		const original = figureOriginal(node.attrs.attributes as string | undefined);
		const whole = original && linkedArticleFile(original.src);
		if (whole) found.add(whole);
		if (node.isText)
			for (const match of (node.text ?? '').matchAll(FILE_DIRECTIVE)) {
				const path = articlePath(match[2]!);
				if (path) found.add(path);
			}
		for (const written of blockClipboardOf(node)?.files?.(node) ?? []) {
			const path = articlePath(written);
			if (path) found.add(path);
		}
		return true;
	});
	return [...found];
}

/** Each path written in `text` (`./assets/a.xyz`, as a link writes it) changed to where `placed` says it is now. */
export function movedText(text: string, placed: Readonly<Record<string, string>>): string {
	let moved = text;
	for (const [from, to] of Object.entries(placed)) {
		if (from === to) continue;
		moved = moved.split(linkPath(from)).join(linkPath(to));
		if (`./${from}` !== linkPath(from)) moved = moved.split(`./${from}`).join(linkPath(to));
	}
	return moved;
}

/** The slice's JSON with the files it names moved to where `placed` says they are now. */
function movedJson(value: unknown, placed: Readonly<Record<string, string>>): unknown {
	if (Array.isArray(value)) return value.map((item) => movedJson(item, placed));
	if (!value || typeof value !== 'object') return value;
	const node = value as Record<string, unknown>;
	const next: Record<string, unknown> = { ...node };
	if (node.attrs && typeof node.attrs === 'object') {
		const attrs = { ...(node.attrs as Record<string, unknown>) };
		for (const name of PATH_ATTRIBUTES) {
			const written = attrs[name];
			const path = typeof written === 'string' ? linkedArticleFile(written) : null;
			if (path && placed[path] && placed[path] !== path) attrs[name] = linkPath(placed[path]!);
		}
		// What a cropped picture was cut from.
		const original = typeof attrs.attributes === 'string' ? figureOriginal(attrs.attributes) : null;
		const whole = original && linkedArticleFile(original.src);
		if (whole && placed[whole] && placed[whole] !== whole) attrs.attributes = withOriginal(attrs.attributes as string, { ...original, src: linkPath(placed[whole]!) });
		next.attrs = attrs;
	}
	if (typeof node.text === 'string') next.text = movedText(node.text, placed);
	if (node.content) next.content = movedJson(node.content, placed);
	// A link's marks (a PDF's card is a link on its line).
	if (node.marks) next.marks = movedJson(node.marks, placed);
	return next;
}

/** A picture an AI's answer shows from this machine (`![](/Users/…/plot.png)`, or as the panel serves it). */
const MACHINE_PICTURE = /(!\[[^\]]*\]\()(\/api\/retainnote\/conversations\/picture\?path=[^)\s]+|\/(?:Users|home|var|tmp|private|[a-z]:)\/[^)\s]+?\.(?:png|jpe?g|gif|webp|svg))((?:\s+"[^"]*")?\))/giu;

/** The answer's pictures from this machine put into the page's `img/`, the Markdown pointed at them there. */
async function withPicturesIn(markdown: string, host: PasteFilesHost, current: () => boolean): Promise<string> {
	const placed = new Map<string, string>();
	for (const match of markdown.matchAll(MACHINE_PICTURE)) {
		const written = match[2]!;
		if (placed.has(written)) continue;
		// A Windows file URL's pathname has a slash before its drive. Only ask the
		// panel's existing local image route, never fetch a URL from the clipboard.
		const source = written.startsWith('/api/') ? new URLSearchParams(written.slice(written.indexOf('?'))).get('path') : decoded(written);
		if (!source) continue;
		const path = source.replace(/^file:\/\/(?=\/)/iu, '').replace(/^\/(?=[a-z]:\/)/iu, '');
		if (!isPicture(path) || /^(?:[/\\]{2}|[a-z][\w+.-]+:)/iu.test(path) || path.split(/[/\\]/u).includes('..')) continue;
		const response = await fetch(pictureUrl(path));
		if (!response.ok) continue;
		const name = path.split(/[/\\]/u).pop() || 'picture.png';
		const blob = await response.blob();
		// upload chooses the page open at the time it is called.
		if (!current()) break;
		const [put] = await host.upload([new File([blob], name, { type: response.headers.get('content-type') ?? '' })]);
		if (put) placed.set(written, linkPath(put));
	}
	return markdown.replace(MACHINE_PICTURE, (whole, start: string, written: string, end: string) => (placed.has(written) ? `${start}${placed.get(written)}${end}` : whole));
}

/** Whether a copy's slice is a table's cells (rows, selected as cells): the HTML pastes them as a table, or into cells. */
function cellsOf(slice: unknown): boolean {
	const content = (slice as { content?: Array<{ type?: string }> } | null)?.content;
	return Array.isArray(content) && content.length > 0 && content.every((node) => node.type === 'table_row' || node.type === 'table_header_row');
}

/** A nested item needs its own list type and children, but not its ancestors or siblings. */
function blockPayload(view: EditorView, doc: ProseNode, from: number, to: number, page: string | null) {
	const made = blocksAsPage(view.state.schema, doc, from, to);
	if (!made) throw new Error('Invalid block range');
	const { dom, text, slice } = view.serializeForClipboard(new Slice(made.page.content, 0, 0));
	const copied: Copied = { from: page, markdown: text, slice: slice.toJSON(), files: filesInSlice(slice) };
	return { copied, html: dom.innerHTML };
}

function writeBlock(data: DataTransfer, { copied, html }: ReturnType<typeof blockPayload>) {
	data.clearData();
	data.setData('text/plain', copied.markdown);
	data.setData('text/html', html);
	writeCopied(data, copied);
}

const menuCopies = new WeakSet<ClipboardEvent>();

/** A block menu can leave a caret or a partial text selection inside its block.
 * Serialize the menu target directly without changing that selection or the undo stack. */
export async function copyBlock(view: EditorView, node: ProseNode, pos: number, page: string | null) {
	try {
		const { state } = view;
		if (state.doc.nodeAt(pos) !== node) throw new Error('Block changed');
		const range = selectBlockForHandle(state, pos);
		if (!range) throw new Error('No block');
		const payload = blockPayload(view, state.doc, range.from, range.to, page);
		const doc = view.dom.ownerDocument;
		let written = false;
		const take = (event: ClipboardEvent) => {
			event.preventDefault();
			menuCopies.add(event);
			if (!event.clipboardData) return;
			try {
				writeBlock(event.clipboardData, payload);
				written = true;
			} catch {
				// Some hosts decline a custom MIME type. Try the standard HTML API below.
			}
		};
		doc.addEventListener('copy', take, true);
		try {
			written = doc.execCommand('copy') && written;
		} catch {
			written = false;
		} finally {
			doc.removeEventListener('copy', take, true);
		}
		if (!written) {
			const { copied, html } = payload;
			const clipboard = doc.defaultView!.navigator.clipboard;
			if (!clipboard?.write || typeof ClipboardItem === 'undefined') {
				await clipboard.writeText(copied.markdown);
				showToast(t('已复制为 Markdown'));
				return;
			}
			await clipboard.write([new ClipboardItem({
				'text/plain': new Blob([copied.markdown], { type: 'text/plain' }),
				'text/html': new Blob([htmlWithCopied(html, copied)], { type: 'text/html' }),
			})]);
		}
		showToast(t('已复制块'));
	} catch {
		showToast(t('无法复制块，请重试'), true);
	}
}

export function pasteFilesPlugin(host: PasteFilesHost) {
	return $prose((ctx) => {
		// By the time cut bubbles to the document, ProseMirror has deleted the selection.
		const cuts = new WeakMap<ClipboardEvent, EditorState>();
		/** The editor's copy, its own kind added (and in the HTML). */
		const copied = (view: EditorView, event: ClipboardEvent) => {
			const data = event.clipboardData;
			// Only what the editor put there itself (it took the event), from it or while it has the focus.
			if (!data || !event.defaultPrevented || menuCopies.has(event)) return;
			if (!(event.target instanceof Node && view.dom.contains(event.target)) && !view.hasFocus()) return;
			const state = cuts.get(event) ?? view.state;
			let selection = state.selection;
			// A cut from just the caret took the enclosing block (block-key-plugins.ts).
			if (event.type === 'cut' && state.doc !== view.state.doc && selection.empty && selection instanceof TextSelection) {
				selectBlockInHand(state, (tr) => { selection = tr.selection; });
			}
			if (selection.empty) return;
			// Preserve the editor's native open wrappers for columns and other containers.
			if (selection instanceof BlockRangeSelection && selection.$from.nodeAfter?.type.name === 'list_item') {
				const payload = blockPayload(view, state.doc, selection.from, selection.to, host.page());
				writeBlock(data, event.type === 'cut' ? { ...payload, copied: { ...payload.copied, cut: true } } : payload);
				return;
			}
			const slice = selection.content();
			let markdown = data.getData('text/plain');
			try {
				// Its Markdown without what it is in (words from a table's cell are words, not a table of one cell).
				const own = state.doc.slice(selection.from, selection.to);
				const doc = state.schema.topNodeType.createAndFill(undefined, own.content);
				if (doc && !(selection instanceof CellSelection)) markdown = ctx.get(serializerCtx)(doc);
			} catch {
				// Not Markdown of its own: the plain text, as it is.
			}
			writeCopied(data, { from: host.page(), markdown, slice: slice.toJSON(), files: filesInSlice(slice), ...(event.type === 'cut' ? { cut: true } : {}) });
		};
		/** What was copied, as a slice of this editor: its own slice if it can take it, else its Markdown read. */
		const sliceOf = (from: Copied, placed: Readonly<Record<string, string>>): Slice | null => {
			if (from.slice) {
				try {
					return Slice.fromJSON(ctx.get(schemaCtx), movedJson(from.slice, placed) as Parameters<typeof Slice.fromJSON>[1]);
				} catch {
					// Of another editor (another schema): its Markdown.
				}
			}
			const doc = ctx.get(parserCtx)(movedText(from.markdown, placed));
			if (!doc || typeof doc === 'string' || !doc.childCount) return null;
			const inline = doc.childCount === 1 && doc.firstChild?.type.name === 'paragraph';
			return new Slice(doc.content, inline ? 1 : 0, inline ? 1 : 0);
		};
		const put = (view: EditorView, from: Copied, placed: Readonly<Record<string, string>> = {}) => {
			if (view.isDestroyed) return;
			const slice = sliceOf(from, placed);
			if (!slice) return;
			const fitted = closeWholeEnds(unwrapLoneColumn(adopted(slice, view.state.doc)));
			if (!placePasted(view, fitted)) view.dispatch(view.state.tr.replaceSelection(fitted).scrollIntoView().setMeta('uiEvent', 'paste'));
			const page = host.page();
			if (!from.cut || !from.from || !page || from.from === page) return;
			const pages = pagesIn(slice.content);
			if (pages.length) host.cutPages(from.from, pages);
		};
		return new Plugin({
			view(view) {
				// After the editor's own handling, which fills the clipboard (and empties it first).
				const copy = (event: ClipboardEvent) => copied(view, event);
				const root = view.dom.ownerDocument;
				// While the menu owns focus, Ctrl/Cmd+C otherwise copies the browser's
				// old selection. Use the block the handle has selected in this editor.
				const container = view.dom.parentElement;
				const copyKey = (event: KeyboardEvent) => {
					if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'c') return;
					if (!(event.target instanceof Element) || event.target.closest('.milkdown-block-menu[data-show="true"]')?.parentElement !== container) return;
					const target = selectableBlock(view.state.doc, view.state.selection.from);
					if (!target) return;
					event.preventDefault();
					ctx.get(blockMenuAPI.key).hide();
					void copyBlock(view, target.node, target.pos, host.page());
				};
				container?.addEventListener('keydown', copyKey);
				const beforeCut = (event: ClipboardEvent) => cuts.set(event, view.state);
				root.defaultView?.addEventListener('cut', beforeCut, true);
				root.addEventListener('copy', copy);
				root.addEventListener('cut', copy);
				return {
					destroy() {
						container?.removeEventListener('keydown', copyKey);
						root.defaultView?.removeEventListener('cut', beforeCut, true);
						root.removeEventListener('copy', copy);
						root.removeEventListener('cut', copy);
					},
				};
			},
			props: {
				handleDOMEvents: {
					paste(view, event) {
						const data = event.clipboardData;
						if (!data || view.state.selection.$from.parent.type.spec.code) return false;
						const from = readCopied(data);
						// Not ours, or a table's cells (the clipboard's own handling makes a table of them, smart-paste.ts puts them
						// into cells): as before.
						if (!from || cellsOf(from.slice)) return false;
						// Cells into a table's cells: put cell by cell (smart-paste.ts), as from a sheet.
						const { $from } = view.state.selection;
						let inCell = false;
						for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.spec.tableRole === 'cell' || $from.node(depth).type.spec.tableRole === 'header_cell') inCell = true;
						if (inCell && /<table[\s>]/iu.test(data.getData('text/html'))) return false;
						event.preventDefault();
						const page = host.page();
						const files = from.files ?? [];
						// A page switch normally reuses the view. Keep the original insertion point
						// through selection changes, but never replace text in a different document.
						const { doc, selection } = view.state;
						const current = () => !view.isDestroyed && host.page() === page && view.state.doc === doc;
						const finish = (copy: Copied, placed?: Record<string, string>) => {
							if (!current()) {
								host.report(t('页面或正文已变化，已取消粘贴，请重新粘贴。'));
								return;
							}
							if (!view.state.selection.eq(selection)) view.dispatch(view.state.tr.setSelection(selection));
							put(view, copy, placed);
						};
						const failed = (say: (error: string) => string) => (error: unknown) => {
							host.report(say(error instanceof Error ? error.message : String(error)), true);
							finish(from);
						};
						if (from.from && page && from.from !== page && files.length) {
							host.fromPage(from.from, files).then(
								(placed) => finish(from, placed),
								failed((error) => t('没能把文件带过来：{error}', { error })),
							);
						} else if (!from.from && page && from.markdown.search(MACHINE_PICTURE) >= 0) {
							withPicturesIn(from.markdown, host, current).then(
								(markdown) => finish({ ...from, slice: undefined, markdown }),
								failed((error) => t('没能把图片放进这一页：{error}', { error })),
							);
						} else put(view, from);
						return true;
					},
				},
			},
		});
	});
}
