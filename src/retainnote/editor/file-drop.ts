import type { Ctx } from '@milkdown/ctx';
import { placePick } from '@milkdown/crepe/feature/block-edit';
import { editorViewCtx, parserCtx } from '@milkdown/kit/core';
import type { Fragment } from '@milkdown/prose/model';
import { Plugin, PluginKey, type EditorState } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { DRIVE_DRAG_TYPE, fileName, linkPath, readMarkdownReference, RETAINNOTE_FILE_DRAG_TYPE, RETAINNOTE_MARKDOWN_DRAG_TYPE } from '../files/article-files.ts';
import { rowDropHere } from '../common/row-drag.ts';
import { PAGE_DRAG_TYPE, PAGES_DRAG_TYPE } from '../common/page-drag.ts';
import { dropHasFolder } from '../files/dropped-files.ts';
import { t } from '@blog/i18n/index.mjs';
import { blocksAsLine } from '@blog/editor-kit/clipboard/fit.ts';
import { pictureSize } from '@blog/markdown/figures/picture-size.mjs';
import { FIGURE_TYPE, rememberPictureSize, welcomeFigures } from './figure-block.ts';
import { hideFileDrop, leaveFileDrop, showFileDrop, type DropLine } from './editor-touches.ts';

/** What dropping files into the editor needs from the RetainNote around it. */
export type ArticleFileDropHost = {
	/** Uploads into the open article (pictures to `img/`, the rest to `assets/`); the paths they got. */
	upload(files: readonly File[]): Promise<string[]>;
	/** Copies a file of the drive (资料库) into the open article; the path it got there. */
	fromDrive(path: string): Promise<string>;
	/**
	 * Markdown from elsewhere (an AI's answer) as the article takes it: the pictures it shows from this machine copied
	 * into the article, their links pointed there.
	 */
	withPictures(markdown: string): Promise<string>;
	/** Links to these pages, each a line of its own (a page block); not to the open one. */
	pageLinks(slugs: readonly string[]): string[];
	/** The start of a file of the open article, to tell what wrote it (a Gaussian output among other logs). */
	head(path: string): Promise<string | null>;
	/** Something went wrong, or something the author should know happened. */
	report(message: string, error?: boolean): void;
};

type PlaceholderAction = { add: { id: symbol; pos: number; label: string } } | { remove: symbol };

/** What is said when files have come into the article, or not. */
type Brought = { lost(paths: string): string; one(path: string): string; many(count: number): string; failed(): string };

const UPLOADED: Brought = {
	lost: (paths) => t('已上传 {paths}，但插入的位置已被删除', { paths }),
	one: (path) => t('已上传 {path}', { path }),
	many: (count) => t('已上传 {count} 个文件', { count }),
	failed: () => t('上传失败'),
};

const COPIED: Brought = {
	lost: (paths) => t('已复制到页面 {paths}，但插入的位置已被删除', { paths }),
	one: (path) => t('已复制到页面 {path}', { path }),
	many: (count) => t('已复制到页面 {count} 个文件', { count }),
	failed: () => t('复制到页面失败'),
};

const placeholderKey = new PluginKey<DecorationSet>('article-file-placeholders');

function findPlaceholder(state: EditorState, id: symbol): number {
	const found = placeholderKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id);
	return found?.[0]?.from ?? -1;
}

/**
 * Where blocks go for a drop or paste at `pos`: in place of an empty
 * paragraph, before a paragraph when at its start, otherwise after it, so a
 * picture never splits a sentence.
 */
function blockRange(state: EditorState, pos: number): { from: number; to: number } {
	const $pos = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)));
	if (!$pos.parent.isTextblock || $pos.depth === 0) return { from: $pos.pos, to: $pos.pos };
	const depth = $pos.depth;
	if ($pos.parent.content.size === 0) return { from: $pos.before(depth), to: $pos.after(depth) };
	const at = $pos.parentOffset === 0 ? $pos.before(depth) : $pos.after(depth);
	return { from: at, to: at };
}

/** Where blockRange puts what is dropped at `pos`, as a line across the article (window px). */
function dropLine(view: EditorView, pos: number): DropLine | null {
	const { state } = view;
	const $pos = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)));
	if ($pos.parent.isTextblock && $pos.depth > 0) {
		const dom = view.nodeDOM($pos.before($pos.depth));
		if (!(dom instanceof HTMLElement)) return null;
		const box = dom.getBoundingClientRect();
		// In the gap between that block and the one before or after it (the middle of it), over as little of their text
		// as can be; in place of an empty paragraph, over it.
		const gap = (edge: number, other: Element | null, after: boolean): number => {
			if (!(other instanceof HTMLElement)) return edge + (after ? 8 : -8);
			const near = other.getBoundingClientRect();
			return (edge + (after ? near.top : near.bottom)) / 2;
		};
		const y = $pos.parent.content.size === 0 ? box.top + box.height / 2 : $pos.parentOffset === 0 ? gap(box.top, dom.previousElementSibling, false) : gap(box.bottom, dom.nextElementSibling, true);
		return { y, left: box.left, width: box.width };
	}
	const at = view.coordsAtPos($pos.pos);
	const box = view.dom.getBoundingClientRect();
	const style = getComputedStyle(view.dom);
	const left = box.left + parseFloat(style.paddingLeft);
	return { y: (at.top + at.bottom) / 2, left, width: box.right - parseFloat(style.paddingRight) - left };
}

/** The pages dragged from the tree, once let go of (while they are dragged over, only that they are pages is known). */
function droppedPages(transfer: DataTransfer): string[] {
	try {
		const list: unknown = JSON.parse(transfer.getData(PAGES_DRAG_TYPE) || 'null');
		if (Array.isArray(list)) return list.filter((each): each is string => typeof each === 'string');
	} catch {
		// Only the one, then.
	}
	return [transfer.getData(PAGE_DRAG_TYPE)].filter(Boolean);
}

/** Rows of a database held over the lines of the page (not over a database, nor in a row's peek): what takes them. */
function rowsOver(view: EditorView, event: DragEvent) {
	if (view.dom.closest('.db-peek-editor') || (event.target instanceof Element && event.target.closest('.database-block'))) return null;
	return rowDropHere(event.dataTransfer);
}

/** Whether a drag carries files (from Finder, the file panel, the drive), and whether all of them are pictures. */
function draggedFiles(transfer: DataTransfer | null): { pictures: boolean } | null {
	if (!transfer) return null;
	const types = [...transfer.types];
	if (types.includes(RETAINNOTE_FILE_DRAG_TYPE) || types.includes(DRIVE_DRAG_TYPE)) return { pictures: false };
	if (!types.includes('Files')) return null;
	const items = [...transfer.items].filter((item) => item.kind === 'file');
	return { pictures: items.length > 0 && items.every((item) => item.type.startsWith('image/')) };
}

/** A picture's size from the start of its file, before it is uploaded; null for what is not a picture. */
async function readPictureSize(file: File): Promise<[number, number] | null> {
	if (!file.type.startsWith('image/')) return null;
	try {
		const size = pictureSize(new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer()));
		return size && size.width > 0 && size.height > 0 ? [size.width, size.height] : null;
	} catch {
		return null;
	}
}

/**
 * Files go into the article the way a writer means them: dropped or pasted
 * into the editor, they are uploaded to the article folder and the editor
 * gets the Markdown that uses them (a picture, an `@file` chemistry block, a
 * link). A file dragged from the file panel is inserted the same way without
 * uploading. The editor's own Markdown parser builds the blocks, so they are
 * exactly what opening that Markdown would give.
 *
 * These run as DOM handlers, ahead of Crepe's own uploader, which only knows
 * pictures and keeps them as `blob:` URLs.
 */
export function articleFileDrop(host: ArticleFileDropHost) {
	let editorCtx: Ctx | null = null;

	function blocks(markdown: readonly string[]): Fragment {
		return editorCtx!.get(parserCtx)(markdown.join('\n\n')).content;
	}

	/**
	 * Puts `markdown`'s blocks at `pos`; the pictures among them spring in, the last one's caption to be written
	 * (`caption`; not for a paste: the author goes on typing where they were).
	 */
	function insertAt(view: EditorView, pos: number, markdown: readonly string[], placeholder?: symbol, caption = true): void {
		const tr = view.state.tr;
		if (placeholder) tr.setMeta(placeholderKey, { remove: placeholder } satisfies PlaceholderAction);
		const figures: number[] = [];
		// In a table's cell: in its line (a picture in the words), the table not split round a block (clipboard/fit.ts).
		const $at = tr.doc.resolve(Math.min(pos, tr.doc.content.size));
		let inCell = false;
		for (let depth = $at.depth; depth > 0; depth--) if (['cell', 'header_cell'].includes(String($at.node(depth).type.spec.tableRole))) inCell = true;
		if (markdown.length && inCell && $at.parent.inlineContent) {
			tr.insert(pos, blocksAsLine(blocks(markdown), view.state.schema));
			view.dispatch(tr.scrollIntoView());
			return;
		}
		if (markdown.length) {
			const { from, to } = blockRange(view.state, pos);
			const content = blocks(markdown);
			tr.replaceWith(from, to, content);
			tr.doc.nodesBetween(from, Math.min(from + content.size, tr.doc.content.size), (node, at) => {
				if (node.type.name === FIGURE_TYPE) figures.push(at);
				return node.type.name !== FIGURE_TYPE;
			});
		}
		view.dispatch(tr.scrollIntoView());
		if (figures.length) welcomeFigures(view, figures, caption);
	}

	function upload(view: EditorView, pos: number, files: readonly File[], caption = true): void {
		const label = files.length === 1 ? t('正在上传 {name}…', { name: files[0].name }) : t('正在上传 {count} 个文件…', { count: files.length });
		// The pictures' sizes read meanwhile, from the files here: their room kept as soon as they are put in.
		const sizes = Promise.all(files.map(readPictureSize));
		const uploaded = async () => {
			const [paths, known] = await Promise.all([host.upload(files), sizes]);
			paths.forEach((path, index) => {
				const size = known[index];
				// The file itself shown meanwhile, so that the picture is there as it springs in (figure-block.ts).
				if (size) rememberPictureSize(linkPath(path), size, files[index] ? URL.createObjectURL(files[index]) : undefined);
			});
			return paths;
		};
		bring(view, pos, label, uploaded, UPLOADED, caption);
	}

	/** Files coming into the article (`task`), a placeholder at `pos` until they are there and put in its place. */
	function bring(view: EditorView, pos: number, label: string, task: () => Promise<string[]>, said: Brought, caption = true): void {
		const id = Symbol('upload');
		view.dispatch(view.state.tr.setMeta(placeholderKey, { add: { id, pos, label } } satisfies PlaceholderAction));
		task().then(
			async (paths) => {
				const references = await Promise.all(paths.map((path) => readMarkdownReference(path, host.head)));
				if (view.isDestroyed) return;
				const at = findPlaceholder(view.state, id);
				const markdown = references.filter((reference): reference is string => reference !== null);
				if (at < 0) {
					host.report(said.lost(paths.join('、')));
					return;
				}
				insertAt(view, at, markdown, id, caption);
				host.report(paths.length === 1 ? said.one(paths[0]) : said.many(paths.length));
			},
			(error: unknown) => {
				if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(placeholderKey, { remove: id } satisfies PlaceholderAction));
				host.report(error instanceof Error ? error.message : said.failed(), true);
			},
		);
	}

	const plugin = $prose((ctx) => {
		editorCtx = ctx;
		return new Plugin<DecorationSet>({
			key: placeholderKey,
			state: {
				init: () => DecorationSet.empty,
				apply(tr, set) {
					const mapped = set.map(tr.mapping, tr.doc);
					const action = tr.getMeta(placeholderKey) as PlaceholderAction | undefined;
					if (!action) return mapped;
					if ('remove' in action) return mapped.remove(mapped.find(undefined, undefined, (spec) => spec.id === action.remove));
					const widget = document.createElement('span');
					widget.className = 'upload-placeholder';
					widget.textContent = action.add.label;
					return mapped.add(tr.doc, [Decoration.widget(action.add.pos, widget, { id: action.add.id, side: -1 })]);
				},
			},
			props: {
				decorations: (state) => placeholderKey.getState(state),
				handleDOMEvents: {
					// Files dragged over the article: where they would go (editor-touches.ts).
					dragover(view, event) {
						// (Rows of a database shown here: out of it, into this page.)
						const rows = rowsOver(view, event);
						const pages = Boolean(event.dataTransfer?.types.includes(PAGE_DRAG_TYPE)) || Boolean(rows);
						const files = pages ? { pictures: false } : draggedFiles(event.dataTransfer);
						if (!files) return false;
						const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
						const line = pos === undefined ? null : dropLine(view, pos);
						if (!line) return false;
						view.dom.closest('.milkdown')?.classList.add('files-over');
						showFileDrop(line, { x: event.clientX, y: event.clientY }, rows ? t('松手移到这一页') : pages ? t('松手放一个页面链接') : files.pictures ? t('松手插入图片') : t('松手插入文件'), files.pictures);
						if (pages) {
							event.preventDefault();
							event.dataTransfer!.dropEffect = 'move';
							return true;
						}
						return false;
					},
					dragleave(view) {
						view.dom.closest('.milkdown')?.classList.remove('files-over');
						leaveFileDrop();
						return false;
					},
					paste(view, event) {
						const data = event.clipboardData;
						const files = [...(data?.files ?? [])];
						// Word and Excel put a picture of the copied text next to the text; that is a text paste.
						if (!data || !files.length || data.getData('text/plain').trim()) return false;
						event.preventDefault();
						upload(view, view.state.selection.from, files, false);
						return true;
					},
					drop(view, event) {
						view.dom.closest('.milkdown')?.classList.remove('files-over');
						hideFileDrop();
						const transfer = event.dataTransfer;
						if (!transfer) return false;
						// Rows of a database: their pages under this one, a page block for each where they were let go.
						const rows = rowsOver(view, event);
						if (rows) {
							event.preventDefault();
							const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
							insertAt(view, at, host.pageLinks(rows.rows), undefined, false);
							void rows.move();
							return true;
						}
						// Pages of the tree: a page block for each, as `/` 链接页面 puts one (they stay where they are in the tree).
						if (transfer.types.includes(PAGE_DRAG_TYPE)) {
							event.preventDefault();
							const links = host.pageLinks(droppedPages(transfer));
							const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
							if (links.length) {
								insertAt(view, at, links, undefined, false);
								view.focus();
							}
							return true;
						}
						// Blocks of what an AI said (the AI panel): their Markdown made blocks here, as pasted Markdown is.
						const said = transfer.getData(RETAINNOTE_MARKDOWN_DRAG_TYPE);
						if (said) {
							event.preventDefault();
							const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
							// Its pictures copied in first (a placeholder there meanwhile), so that they show in the article.
							const id = Symbol('blocks');
							view.dispatch(view.state.tr.setMeta(placeholderKey, { add: { id, pos: at, label: t('正在放进来…') } } satisfies PlaceholderAction));
							host.withPictures(said).then(
								(markdown) => {
									if (view.isDestroyed) return;
									const there = findPlaceholder(view.state, id);
									insertAt(view, there < 0 ? view.state.selection.from : there, [markdown], id, false);
									view.focus();
								},
								(error: unknown) => {
									if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(placeholderKey, { remove: id } satisfies PlaceholderAction));
									host.report(error instanceof Error ? error.message : t('没能放进来'), true);
								},
							);
							return true;
						}
						// From the drive: copied into the article first.
						const fromDrive = transfer.getData(DRIVE_DRAG_TYPE);
						if (fromDrive) {
							event.preventDefault();
							const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
							bring(view, at, t('正在从资料库复制 {name}…', { name: fileName(fromDrive) }), async () => [await host.fromDrive(fromDrive)], COPIED);
							return true;
						}
						const path = transfer.getData(RETAINNOTE_FILE_DRAG_TYPE);
						const files = [...transfer.files];
						if (!path && !files.length) return false;
						event.preventDefault();
						if (dropHasFolder(transfer)) {
							host.report(t('文件夹请拖到右侧的文件面板，那里会保留它的子文件夹'), true);
							return true;
						}
						const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
						if (files.length) {
							upload(view, pos, files);
							return true;
						}
						void readMarkdownReference(path, host.head).then((reference) => {
							if (view.isDestroyed) return;
							if (reference) insertAt(view, Math.min(pos, view.state.doc.content.size), [reference]);
							else host.report(t('ai/ 里的文件不随页面发布，不能插入正文'), true);
						});
						return true;
					},
				},
			},
		});
	});

	/** The slash menu's 图片 (`accept` pictures) and 文件: choose some, upload them, and put them where the menu was opened. */
	function choose(ctx: Ctx, accept: string): void {
		placePick(ctx, 'below');
		const view = ctx.get(editorViewCtx);
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = accept;
		input.multiple = true;
		input.addEventListener('change', () => {
			const files = [...(input.files ?? [])];
			if (files.length && !view.isDestroyed) upload(view, view.state.selection.from, files);
		});
		input.click();
	}

	return { plugin, chooseImages: (ctx: Ctx) => choose(ctx, 'image/*'), chooseFiles: (ctx: Ctx) => choose(ctx, '') };
}

type SlashMenuItems = { getGroup(key: string): { group: { items: Array<{ key: string; onRun?: (ctx: Ctx) => void }> } } };

/** Points the slash menu's 图片 at `run` instead of Crepe's image block. */
export function replaceSlashImageItem(builder: SlashMenuItems, run: (ctx: Ctx) => void): void {
	const item = builder.getGroup('advanced').group.items.find((entry) => entry.key === 'image');
	if (item) item.onRun = run;
}
