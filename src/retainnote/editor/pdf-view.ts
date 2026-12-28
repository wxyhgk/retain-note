import { closeHistory } from '@milkdown/prose/history';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { Plugin } from '@milkdown/prose/state';
import { Decoration, type EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { BlockRangeSelection, selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';
import { stageBlock, type Stage, type StageSize } from '@blog/editor-kit/blocks/block-stage.ts';
import { loadWhenNear } from '@blog/editor-kit/near-screen.ts';
import { t } from '@blog/i18n/index.mjs';
import { expand, externalLink, eye, eyeOff } from '@blog/icons/actions.ts';
import { markup, type Drawing } from '@blog/icons/draw.ts';
import { fileKind, fileSize } from '@blog/markdown/files/file-kinds.mjs';
import { PDF_LEAST, PDF_MOST, PDF_MOST_BYTES, PDF_READER, pdfView, webPdf, withPdfView, type PdfView } from '@blog/markdown/files/pdf-view.mjs';
import { blockButton, element } from '@blog/ui/dom.ts';
import { showToast } from '../common/toast.ts';
import { linkedArticleFile } from './file-links.ts';

/**
 * A PDF shown in the article, as Notion's PDF block: its line stays the link it is, its title saying so and how large
 * (files/pdf-view.mjs); the browser's own reader (pages, zoom, search) under it, worked in once 点击操作 is clicked
 * (block-stage.ts). Drawn by decorations, so an editor without this (a shared page's) has the link.
 *
 * The reader opens in no sandboxed frame. The article's own files are served as PDFs and nothing else; one of another
 * site is fetched and shown as a PDF from here, never framed at its address, which could answer with any page.
 */

export type LinedPdf = { href: string; /** The article's file; null: another site's. */ path: string | null; title: string | null; view: PdfView | null };

/** The PDF a paragraph links to when it is that link and nothing else (spaces aside); null for any other block. */
export function pdfLined(node: ProseNode): LinedPdf | null {
	if (node.type.name !== 'paragraph' || !node.childCount) return null;
	let found: { href: string; title: string | null } | null = null;
	let alone = true;
	node.forEach((child) => {
		const link = child.marks.find((mark) => mark.type.name === 'link');
		if (!link) {
			if (!child.isText || child.text?.trim()) alone = false;
			return;
		}
		const href = String(link.attrs.href ?? '');
		if (found && found.href !== href) alone = false;
		found ??= { href, title: (link.attrs.title as string | null) || null };
	});
	const link = found as { href: string; title: string | null } | null;
	if (!alone || !link) return null;
	const path = linkedArticleFile(link.href);
	if (path ? fileKind(path) !== 'pdf' : !webPdf(link.href)) return null;
	return { ...link, path, view: pdfView(link.title) };
}

/** The PDF's line at `pos` shown as `shown` says (null: its name only), one step to undo. */
export function showPdf(view: EditorView, pos: number, shown: PdfView | null): void {
	const node = view.state.doc.nodeAt(pos);
	const pdf = node && pdfLined(node);
	if (!view.editable || !pdf) return;
	const title = withPdfView(pdf.title, shown);
	if (title === pdf.title) return;
	const tr = view.state.tr;
	node.forEach((child, offset) => {
		const link = child.marks.find((mark) => mark.type.name === 'link');
		if (link) tr.addMark(pos + 1 + offset, pos + 1 + offset + child.nodeSize, link.type.create({ ...link.attrs, title }));
	});
	view.dispatch(closeHistory(tr));
}

/** Whether PDFs open in a page here: not on phones and tablets (one page of it, or a download). Electron has the reader, whatever it says. */
const readerHere = () => (navigator.pdfViewerEnabled !== false || / Electron\//u.test(navigator.userAgent)) && !matchMedia('(hover: none) and (pointer: coarse)').matches;

const tooLarge = (size: number) => t('这个 PDF 有 {size}，太大了，没有在页面里打开。点上面的名字打开。', { size: fileSize(size) });
const NOT_PDF = () => t('这个文件不是 PDF，或者已经损坏。');

const isPdf = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-');

/** The article's file at `url` looked at first (its start only): the reader says nothing of one that is gone. */
async function ownPdf(url: string, path: string, signal: AbortSignal): Promise<string> {
	const answer = await fetch(url, { headers: { Range: 'bytes=0-1023' }, cache: 'no-store', signal });
	if (answer.status === 404) throw new Error(t('找不到文件 ./{path}', { path }));
	// An empty file has no first byte to give.
	if (answer.status === 416) throw new Error(t('文件是空的'));
	if (!answer.ok) throw new Error(t('读不到 {path}', { path }));
	const size = Number(answer.headers.get('content-range')?.split('/')[1] ?? answer.headers.get('content-length') ?? 0);
	const start = new Uint8Array(await answer.arrayBuffer());
	if (!start.length) throw new Error(t('文件是空的'));
	if (!isPdf(start)) throw new Error(NOT_PDF());
	if (size > PDF_MOST_BYTES) throw new Error(tooLarge(size));
	return url;
}

/** Another site's, read here and given to the reader as a PDF whatever it is. */
async function sitePdf(url: string, signal: AbortSignal): Promise<string> {
	let answer: Response;
	try {
		answer = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
	} catch (error) {
		if (signal.aborted) throw error;
		throw new Error(t('连不上这个网站，或者它不让别的页面读这个 PDF。点上面的名字打开；下载后拖进来就能在这里看。'));
	}
	if (!answer.ok) throw new Error(t('网站没有给出这个 PDF（{status}）', { status: answer.status }));
	const said = Number(answer.headers.get('content-length') ?? 0);
	const parts: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	const reader = answer.body?.getReader();
	while (reader) {
		if (Math.max(size, said) > PDF_MOST_BYTES) {
			void reader.cancel();
			throw new Error(tooLarge(Math.max(size, said)));
		}
		const { done, value } = await reader.read();
		if (done) break;
		parts.push(value);
		size += value.length;
	}
	const whole = new Blob(parts, { type: 'application/pdf' });
	if (!isPdf(new Uint8Array(await whole.slice(0, 1024).arrayBuffer()))) throw new Error(NOT_PDF());
	return URL.createObjectURL(whole);
}

const AGAIN = 'retainnote:pdf-again';
const destroyers = new WeakMap<Node, () => void>();

/** The article's file `path` was written anew: shown again as it is now. */
export function redrawPdfs(root: ParentNode, path: string): void {
	for (const shown of root.querySelectorAll<HTMLElement>('.pm-pdf[data-path]')) if (shown.dataset.path === path) shown.dispatchEvent(new Event(AGAIN));
}

/** What a line's reader is drawn into, handed on as its decoration is made anew: ProseMirror draws a widget beside typed text again. */
type Held = { dom?: HTMLElement; getPos: () => number | undefined };

/** The reader in the line whose widget is at `held.getPos`. */
function drawPdf(view: EditorView, held: Held, pdf: LinedPdf, url: string): HTMLElement {
	const root = element('div', 'file-pdf pm-pdf');
	root.contentEditable = 'false';
	if (pdf.path) root.dataset.path = pdf.path;
	const box = element('div', 'file-pdf-box');
	const frame = element('div', 'file-pdf-frame');
	box.append(frame);
	root.append(box);

	/** The line it is in, now. */
	const line = () => {
		const at = held.getPos();
		if (at === undefined) return null;
		const pos = at - 1;
		const node = view.state.doc.nodeAt(pos);
		const now = node && pdfLined(node);
		return now ? { pos, view: now.view ?? { height: null, width: null } } : null;
	};
	const select = () => {
		const at = line();
		const selection = at && selectBlockForHandle(view.state, at.pos);
		if (selection) view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false));
		view.focus();
	};
	const read = (): StageSize => line()?.view ?? { height: null, width: null };
	/** While it is dragged, over what the line's own style says (shownPdf). */
	const show = ({ height, width }: StageSize) => {
		const written = read();
		const same = written.height === height && written.width === width;
		root.style.setProperty('--pdf-height', same ? '' : height ? `${height}px` : 'initial');
		root.style.setProperty('--pdf-width', same ? '' : width ? `${width}%` : 'initial');
	};
	const stage: Stage = stageBlock(box, {
		stage: () => (frame.querySelector('iframe') ? frame : null),
		live: () => true,
		select,
		size: {
			least: PDF_LEAST,
			most: PDF_MOST,
			show,
			read,
			write: (size) => {
				const at = line();
				if (at) showPdf(view, at.pos, size);
				show(read());
			},
		},
	});

	let reading: AbortController | null = null;
	let blob = '';
	const letGo = () => {
		reading?.abort();
		if (blob) URL.revokeObjectURL(blob);
		blob = '';
	};
	const say = (words: string, again = false) => {
		const note = element('p', 'pm-pdf-note', words);
		note.setAttribute('role', 'status');
		frame.classList.add('is-said');
		frame.replaceChildren(note, ...(again ? [blockButton(t('重试'), () => void load())] : []));
		stage.sync();
	};
	const load = async () => {
		letGo();
		if (!readerHere()) return say(t('这里的浏览器不能在页面里显示 PDF，点上面的名字打开。'));
		const { signal } = (reading = new AbortController());
		say(t('正在打开 PDF…'));
		// Its room kept meanwhile.
		frame.classList.remove('is-said');
		try {
			const from = pdf.path ? await ownPdf(url, pdf.path, signal) : await sitePdf(url, signal);
			if (signal.aborted) {
				if (!pdf.path) URL.revokeObjectURL(from);
				return;
			}
			if (!pdf.path) blob = from;
			const shown = element('iframe');
			shown.title = pdf.path?.split('/').pop() ?? pdf.href;
			shown.src = from + PDF_READER;
			frame.replaceChildren(shown);
			stage.sync();
		} catch (error) {
			if (!signal.aborted) say(error instanceof Error && !(error instanceof TypeError) ? error.message : t('读不到这个 PDF'), true);
		}
	};
	say(t('正在打开 PDF…'));
	frame.classList.remove('is-said');
	loadWhenNear(view.dom, root, () => void load());
	root.addEventListener(AGAIN, () => frame.querySelector('iframe, .pm-pdf-note') && void load());
	destroyers.set(root, () => {
		letGo();
		stage.destroy();
	});
	return root;
}

/** A button of the card, an icon that says what it does. */
function tool(drawing: Drawing, label: string, run: (button: HTMLElement) => void, turns = false): HTMLButtonElement {
	const button = blockButton('', () => run(button), label);
	button.className = `pm-file-card-tool${turns ? ' is-turn' : ''}`;
	button.setAttribute('aria-label', label);
	button.innerHTML = markup(drawing, { size: 16 });
	return button;
}

/** A PDF card's own buttons, before what it is: shown in the page, or full screen and its name only. */
export function pdfTools(view: EditorView, getPos: () => number | undefined, pdf: LinedPdf): HTMLElement {
	const tools = element('span', 'pm-file-card-tools');
	tools.contentEditable = 'false';
	const turn = (shown: PdfView | null) => {
		const at = getPos();
		if (at === undefined) return;
		showPdf(view, view.state.doc.resolve(at).before(), shown);
		view.focus();
	};
	if (!pdf.view) {
		tools.append(tool(eye, t('直接看 PDF'), () => turn({ height: null, width: null }), true));
		return tools;
	}
	tools.append(
		tool(expand, t('全屏'), (button) => {
			const frame = button.closest('.pm-file-card')?.querySelector<HTMLElement>('.file-pdf-frame:has(iframe)');
			if (!frame) return showToast(t('PDF 还没有打开'));
			void frame.requestFullscreen?.().catch(() => showToast(t('现在不能全屏'), true));
		}),
		...(pdf.path ? [] : [tool(externalLink, t('打开'), () => window.open(pdf.href, '_blank', 'noopener,noreferrer'))]),
		tool(eyeOff, t('只显示文件名'), () => turn(null), true),
	);
	return tools;
}

/** The line's own style (its size) and the reader in it, before its link: a widget first in the line is kept as the link changes, its frame not loaded again. `before`: the decorations there were. */
export function shownPdf(node: ProseNode, pos: number, pdf: LinedPdf, url: string, before: readonly Decoration[] = []): Decoration[] {
	const key = `pdf:${url}`;
	const held: Held = before.find((line) => line.from === pos + 1 && line.spec.key === key)?.spec.held ?? { getPos: () => undefined };
	const { height, width } = pdf.view!;
	const style = [height && `--pdf-height: ${height}px`, width && `--pdf-width: ${width}%`].filter(Boolean).join('; ');
	return [
		Decoration.node(pos, pos + node.nodeSize, { class: 'is-shown', ...(style ? { style } : {}) }),
		// Over the title that says how it is shown.
		Decoration.inline(pos + 1, pos + node.nodeSize - 1, { title: pdf.path?.split('/').pop() ?? pdf.href }),
		Decoration.widget(pos + 1, (view, getPos) => {
			held.getPos = getPos;
			return (held.dom ??= drawPdf(view, held, pdf, url));
		}, {
			side: -1,
			ignoreSelection: true,
			stopEvent: () => true,
			key,
			held,
			// Gone, unless it was drawn again where it is.
			destroy: (dom) => queueMicrotask(() => {
				if (dom.isConnected) return;
				destroyers.get(dom)?.();
				if (held.dom === dom) held.dom = undefined;
			}),
		}),
	];
}

/** Tab on the PDF selected as a block: to its 点击操作, as on the blocks drawn whole (block-stage.ts, stageViews). */
export const pdfKeys = $prose(
	() =>
		new Plugin({
			view(view) {
				const tab = (event: KeyboardEvent) => {
					if (event.key !== 'Tab' || event.shiftKey || event.defaultPrevented || event.isComposing || event.target !== view.dom) return;
					const { selection, doc } = view.state;
					if (!(selection instanceof BlockRangeSelection)) return;
					const node = doc.nodeAt(selection.from);
					if (!node || selection.to > selection.from + node.nodeSize || !pdfLined(node)?.view) return;
					const dom = view.nodeDOM(selection.from);
					const button = dom instanceof Element ? dom.querySelector<HTMLElement>('.block-stage:not([hidden]) .block-stage-enter') : null;
					if (!button) return;
					event.preventDefault();
					event.stopPropagation();
					button.focus();
				};
				view.dom.addEventListener('keydown', tab, { capture: true });
				return { destroy: () => view.dom.removeEventListener('keydown', tab, { capture: true }) };
			},
		}),
);
