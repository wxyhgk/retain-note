import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, nodeViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeView, type NodeViewConstructor } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark } from '@milkdown/utils';

import { figureAlign, figureCaption, figureLabel, figureWidth, standaloneImage, withAlign, withWidth } from '@blog/markdown/figures/figures.mjs';
import '@blog/markdown/figures/figures.css';
import { t } from '@blog/i18n/index.mjs';
import { loadWhenNear } from '@blog/editor-kit/near-screen.ts';
import { animate } from 'motion';
import { DUR, EASE_OUT, OUT, SPRING } from '../ui/motion-tokens';
import * as actions from '@blog/icons/actions.ts';
import * as icons from '@blog/icons/blocks.ts';
import { markup, type Drawing } from '@blog/icons/draw.ts';

/**
 * Pictures as the blog shows them (`src/figures/`): an image alone in its
 * paragraph is a figure, with its width (`{width=60%}`, dragged at its edge)
 * and its caption (the alt text, typed under it), numbered 图 1, 图 2….
 */

export const FIGURE_TYPE = 'figure_image';

type MdastNode = { type: string; url?: string; alt?: string | null; title?: string | null; value?: string; children?: MdastNode[] };
type MdastImage = { type: 'image'; url: string; alt?: string | null; title?: string | null };
type RemarkPlugin = ReturnType<Parameters<typeof $remark>[1]>;

function figureNode(image: { url?: string; alt?: string | null; title?: string | null }, attributes: string): MdastNode & { attributes: string } {
	return { type: 'articleFigure', url: image.url ?? '', alt: image.alt ?? '', title: image.title ?? '', attributes };
}

/**
 * Images open as the Markdown wrote them: one alone in its paragraph as a
 * figure, others inline. Crepe makes its own image block of a lone image,
 * which keeps a size ratio in the alt text; that becomes a figure too. A
 * missing title or alt becomes `''`, or ProseMirror would drop the image.
 */
function figures(node: MdastNode): void {
	node.children?.forEach((child, index, siblings) => {
		if (child.type === 'image-block') {
			siblings[index] = figureNode(child, '');
			return;
		}
		const alone = child.type === 'paragraph' ? standaloneImage<MdastImage>(child) : null;
		if (alone) {
			siblings[index] = figureNode(alone.image, alone.attributes);
			return;
		}
		if (child.type === 'image') {
			child.alt ??= '';
			child.title ??= '';
		} else figures(child);
	});
}

export const figureRemark = $remark('article-figures', () => (() => figures) as unknown as RemarkPlugin);

export const figureSchema = $nodeSchema(FIGURE_TYPE, () => ({
	group: 'block',
	atom: true,
	selectable: true,
	draggable: true,
	isolating: true,
	marks: '',
	attrs: {
		src: { default: '' },
		alt: { default: '' },
		title: { default: '' },
		/** What the braces after the image hold, as written: `width=60%`. */
		attributes: { default: '' },
	},
	parseDOM: [
		{
			tag: `figure[data-type="${FIGURE_TYPE}"]`,
			getAttrs: (dom) => {
				const image = (dom as HTMLElement).querySelector('img');
				return {
					// A copy holds the address it is served at, for other programs, and its own path beside it.
					src: image?.getAttribute('data-src') || (image?.getAttribute('src') ?? ''),
					alt: image?.getAttribute('alt') ?? '',
					title: image?.getAttribute('title') ?? '',
					attributes: (dom as HTMLElement).dataset.attributes ?? '',
				};
			},
		},
	],
	toDOM: (node) => [
		'figure',
		{ 'data-type': FIGURE_TYPE, 'data-attributes': node.attrs.attributes },
		['img', { src: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title || null }],
	],
	parseMarkdown: {
		match: (node) => node.type === 'articleFigure',
		runner: (state, node, type) => {
			state.addNode(type, {
				src: node.url ?? '',
				alt: node.alt ?? '',
				title: node.title ?? '',
				attributes: (node as { attributes?: string }).attributes ?? '',
			});
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === FIGURE_TYPE,
		runner: (state, node) => {
			state.openNode('paragraph');
			state.addNode('image', undefined, undefined, { url: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title || null });
			if (node.attrs.attributes) state.addNode('text', undefined, `{${node.attrs.attributes}}`);
			state.closeNode();
		},
	},
}));

const numbersKey = new PluginKey<DecorationSet>('figure-numbers');

/** The number of each figure with a caption, as the blog counts them. */
function numberFigures(doc: ProseNode): DecorationSet {
	const marks: Decoration[] = [];
	let number = 0;
	doc.descendants((node, pos) => {
		if (node.type.name !== FIGURE_TYPE) return true;
		if (figureCaption(node.attrs.alt, node.attrs.src)) {
			number += 1;
			marks.push(Decoration.node(pos, pos + node.nodeSize, {}, { figureNumber: number }));
		}
		return false;
	});
	return DecorationSet.create(doc, marks);
}

const figureNumbers = $prose(
	() =>
		new Plugin<DecorationSet>({
			key: numbersKey,
			state: {
				init: (_, state) => numberFigures(state.doc),
				apply: (tr, set) => (tr.docChanged ? numberFigures(tr.doc) : set),
			},
			props: { decorations: (state) => numbersKey.getState(state) },
		}),
);

/** Widths the edge snaps to, in percent of the column. */
const SNAP = 5;
const NARROWEST = 10;

const figureViews = new WeakMap<Node, FigureView>();

/** How large the shown article's pictures are, by their `src` as written (the article's `pictures`, picture-sizes.mjs). */
let pictureSizes: Record<string, [number, number]> = {};

/** The article about to be shown: its pictures' sizes, for their room to be kept till they are loaded. */
export function usePictureSizes(sizes: Record<string, [number, number]> | undefined): void {
	pictureSizes = sizes ?? {};
}

/** Pictures just put in, shown from the file dropped (a `blob:` address) till they come from the article's folder. */
const previews = new Map<string, string>();

/**
 * A picture just put in the article (uploaded): its size, known before it is loaded, its room kept from the start;
 * and `preview`, the file it was made from, shown under it meanwhile (so that it is there as it springs in).
 */
export function rememberPictureSize(src: string, size: [number, number], preview?: string): void {
	pictureSizes = { ...pictureSizes, [src]: size };
	if (preview) previews.set(src, preview);
}

/**
 * Pictures just put in (dropped, pasted, chosen; at `positions`): each springs to its size from a tilted card, and
 * (`caption`: dropped or chosen, not pasted — the author pasting goes on typing where they were) the last one's
 * caption takes the caret, what it says selected, so that typing writes it (ArcMD's
 * `FocusInsertedImage`, MIT, Copyright (c) 2026 ArcMD contributors; the spring is figure-arrive in editor-touches.css).
 */
export function welcomeFigures(view: EditorView, positions: readonly number[], caption = true): void {
	positions.forEach((pos, index) => figureViews.get(view.nodeDOM(pos) as Node)?.arrive(caption && index === positions.length - 1));
}

/** The picture's tools, each with its icon. */
const TOOLS = {
	left: icons.placeLeft,
	center: icons.placeCenter,
	right: icons.placeRight,
	caption: icons.caption,
	replace: actions.arrowRightLeft,
	large: actions.maximize2,
	download: actions.download,
	remove: actions.trash2,
	more: actions.ellipsis,
} satisfies Record<string, Drawing>;

/** The picture as large as the window holds it, over everything (看大图); a click, Esc or space and it is gone. */
function showLarge(src: string, alt: string): void {
	const cover = document.createElement('div');
	cover.className = 'pm-figure-large';
	cover.setAttribute('role', 'dialog');
	cover.setAttribute('aria-label', alt || t('图片'));
	const image = document.createElement('img');
	image.src = src;
	image.alt = alt;
	cover.append(image);
	// Fading in, the picture springing to its size (motion); going, fading out.
	animate(cover, { opacity: [0, 1] }, { duration: DUR, ease: EASE_OUT });
	animate(image, { scale: [0.96, 1] }, SPRING);
	const close = () => {
		document.removeEventListener('keydown', onKey, true);
		void animate(cover, { opacity: 0 }, OUT).finished.then(() => cover.remove());
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' && event.key !== ' ') return;
		event.preventDefault();
		event.stopPropagation();
		close();
	};
	cover.addEventListener('click', close);
	document.addEventListener('keydown', onKey, true);
	document.body.append(cover);
}

/** What a figure asks of the editor around it: where its picture loads from, and a new one put in its page's folder. */
export type FigureHost = {
	fileUrl(src: string): string | Promise<string>;
	/** Its article's pictures' sizes, when the editor has its own (one beside the article open): else the article open's (`usePictureSizes`). */
	pictureSizes?(): Record<string, [number, number]> | undefined;
	/** Pictures put in the page's folder (`img/`): the paths they got there. */
	upload?(files: readonly File[]): Promise<string[]>;
	/** The block's menu, under the ⋯ of its tools; without one (a guest's page), 换一张图 and 删除图片 are among the tools. */
	menu?(pos: number, anchor: HTMLElement): void;
};

/** What is done with a picture, as its block's menu has it (block-menu.ts). */
export type FigureAction = { key: string; label: string; icon: Drawing; run(): void };

class FigureView implements NodeView {
	readonly dom: HTMLElement;
	private node: ProseNode;
	private readonly view: EditorView;
	private readonly getPos: () => number | undefined;
	private readonly host: FigureHost;
	private readonly image: HTMLImageElement;
	private readonly frame: HTMLElement;
	private readonly label: HTMLElement;
	private readonly caption: HTMLInputElement;
	private readonly badge: HTMLElement;
	/** Its picture asked for (it came near the screen): from then on, as it changes. */
	private loaded = false;
	private pendingSrc?: string;
	/** Where its number comes from (`figureNumbers`). */
	private decorations: readonly Decoration[] = [];

	constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[], host: FigureHost) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.host = host;
		this.dom = document.createElement('figure');
		this.dom.className = 'article-figure pm-figure';
		this.dom.contentEditable = 'false';

		const frame = document.createElement('div');
		frame.className = 'pm-figure-frame';
		this.frame = frame;
		this.image = document.createElement('img');
		this.image.addEventListener('load', () => this.loadedPreview());
		this.image.draggable = false;
		this.image.decoding = 'async';
		// Its width dragged at either edge, as Notion's (the edge away from where it sits, when it sits to a side).
		const handles = (['left', 'right'] as const).map((side) => {
			const handle = document.createElement('span');
			handle.className = `pm-figure-handle is-${side}`;
			handle.dataset.side = side;
			handle.title = t('拖动调整宽度');
			handle.addEventListener('pointerdown', this.resize);
			return handle;
		});
		this.badge = document.createElement('span');
		this.badge.className = 'pm-figure-badge';
		frame.append(this.image, ...handles, this.badge, this.tools());

		const caption = document.createElement('figcaption');
		this.label = document.createElement('span');
		this.label.className = 'figure-label';
		this.caption = document.createElement('input');
		this.caption.className = 'pm-figure-caption';
		this.caption.placeholder = t('添加图注');
		this.caption.setAttribute('aria-label', t('图注'));
		this.caption.addEventListener('input', this.onCaption);
		this.caption.addEventListener('keydown', this.onCaptionKey);
		caption.append(this.label, this.caption);

		this.dom.append(frame, caption);
		this.syncAccess();
		this.draw(decorations);
		// Its picture fetched as it comes near the screen, not before: a long article's, another device's over a phone.
		loadWhenNear(view.dom, this.image, () => {
			this.loaded = true;
			this.draw();
		});
		figureViews.set(this.dom, this);
	}

	/** Its tools, over its top right when pointed at (as Notion's): where it sits, its caption, larger, a file of it, the rest in ⋯. */
	private tools(): HTMLElement {
		const bar = document.createElement('div');
		bar.className = 'pm-figure-tools';
		bar.setAttribute('role', 'toolbar');
		bar.setAttribute('aria-label', t('图片'));
		const button = (name: keyof typeof TOOLS, label: string, act: () => void) => {
			const made = document.createElement('button');
			made.type = 'button';
			made.className = 'pm-figure-tool';
			made.dataset.figureTool = name;
			made.title = label;
			made.setAttribute('aria-label', label);
			made.innerHTML = markup(TOOLS[name], { size: 16 });
			// Pressed, not taken by the editor (its selection, its focus): the tool's.
			made.addEventListener('mousedown', (event) => event.preventDefault());
			made.addEventListener('click', (event) => {
				event.preventDefault();
				event.stopPropagation();
				act();
			});
			return made;
		};
		const line = () => Object.assign(document.createElement('span'), { className: 'pm-figure-tools-line' });
		const menu = this.host.menu;
		const more = button('more', t('更多'), () => {
			const pos = this.getPos();
			if (pos !== undefined) menu?.(pos, more);
		});
		more.setAttribute('aria-haspopup', 'menu');
		bar.append(
			button('left', t('靠左'), () => this.align('left')),
			button('center', t('居中'), () => this.align(null)),
			button('right', t('靠右'), () => this.align('right')),
			line(),
			button('caption', t('写图注'), () => this.focusCaption()),
			button('large', t('看大图'), () => this.large()),
			button('download', t('下载图片'), () => this.download()),
			...(menu ? [more] : [...(this.host.upload ? [button('replace', t('换一张图'), () => this.replace())] : []), line(), button('remove', t('删除图片'), () => this.remove())]),
		);
		return bar;
	}

	syncAccess(): void {
		const readonly = !this.view.editable;
		this.caption.readOnly = readonly;
		for (const element of this.frame.querySelectorAll<HTMLElement>('.pm-figure-handle, .pm-figure-tool:not([data-figure-tool="large"], [data-figure-tool="download"]), .pm-figure-tools-line')) {
			if (element instanceof HTMLButtonElement) element.disabled = readonly;
			if (readonly) element.style.display = 'none';
			else element.style.removeProperty('display');
		}
	}

	/** What its block's menu offers of its own: what its tools do in words, and its width let go. */
	actions(): FigureAction[] {
		return [
			...(this.host.upload ? [{ key: 'figure-replace', label: t('换一张图'), icon: actions.arrowRightLeft, run: () => this.replace() }] : []),
			{ key: 'figure-caption', label: t('写图注'), icon: icons.caption, run: () => this.focusCaption() },
			{ key: 'figure-large', label: t('看大图'), icon: actions.maximize2, run: () => this.large() },
			{ key: 'figure-download', label: t('下载图片'), icon: actions.download, run: () => this.download() },
			...(figureWidth(this.node.attrs.attributes as string)
				? [{ key: 'figure-width', label: t('恢复原来的宽度'), icon: actions.moveHorizontal, run: () => this.setAttrs({ attributes: withWidth(this.node.attrs.attributes, null) }) }]
				: []),
		];
	}

	large(): void {
		if (this.image.naturalWidth) showLarge(this.image.src, this.node.attrs.alt as string);
	}

	/** Its file saved, under its own name: read first, for a link to another site's would open it instead. */
	private download(): void {
		const address = this.image.currentSrc || this.image.src;
		if (!address) return;
		const name = decodeURIComponent((this.node.attrs.src as string).split(/[?#]/u)[0]!.split('/').pop() || 'image');
		const save = (href: string) => Object.assign(document.createElement('a'), { href, download: name, target: '_blank', rel: 'noreferrer' }).click();
		void fetch(address)
			.then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
			.then(
				(blob) => {
					const href = URL.createObjectURL(blob);
					save(href);
					window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
				},
				() => save(address),
			);
	}

	private align(side: 'left' | 'right' | null): void {
		const attributes = withAlign(this.node.attrs.attributes as string, side);
		if (attributes !== this.node.attrs.attributes) this.setAttrs({ attributes });
	}

	/** Another picture chosen: put in the page's folder, shown here instead (its width, place and caption kept). */
	private replace(): void {
		const upload = this.host.upload;
		if (!upload) return;
		const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
		input.addEventListener('change', () => {
			const file = input.files?.[0];
			if (!file) return;
			upload([file]).then(
				([path]) => path && this.setAttrs({ src: `./${path}` }),
				() => {},
			);
		});
		input.click();
	}

	private remove(): void {
		const pos = this.getPos();
		if (pos === undefined) return;
		this.view.dispatch(this.view.state.tr.delete(pos, pos + this.node.nodeSize).scrollIntoView());
		this.view.focus();
	}

	/** Into the caption, from the keyboard: the caret at its end. */
	focusCaption(): void {
		this.caption.focus();
		const end = this.caption.value.length;
		this.caption.setSelectionRange(end, end);
	}

	/**
	 * Just put in: springs to its size from a tilted card (motion: −4° and 0.82 to upright and whole); its empty caption
	 * shown to be written meanwhile (`is-arriving`, editor-touches.css). `focus`, its caption takes the caret, all of it
	 * selected.
	 */
	arrive(focus: boolean): void {
		this.dom.classList.add('is-arriving');
		window.setTimeout(() => this.dom.classList.remove('is-arriving'), 300);
		const frame = this.dom.querySelector<HTMLElement>('.pm-figure-frame');
		if (frame) animate(frame, { rotate: [-4, 0], scale: [0.82, 1] }, SPRING);
		if (!focus) return;
		this.caption.focus();
		this.caption.select();
	}

	update(node: ProseNode, decorations: readonly Decoration[]): boolean {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.draw(decorations);
		return true;
	}

	selectNode(): void {
		this.dom.classList.add('is-selected');
	}

	deselectNode(): void {
		this.dom.classList.remove('is-selected');
	}

	/** Typing in the caption and dragging the edge are the figure's own. */
	stopEvent(event: Event): boolean {
		const target = event.target as Element | null;
		return Boolean(target?.closest('.pm-figure-caption, .pm-figure-handle, .pm-figure-tools'));
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.pendingSrc = undefined;
		window.removeEventListener('pointermove', this.onResizeMove);
		window.removeEventListener('pointerup', this.onResizeEnd);
	}

	private draw(decorations: readonly Decoration[] = this.decorations): void {
		this.decorations = decorations;
		const { src, alt, attributes } = this.node.attrs as { src: string; alt: string; attributes: string };
		// Its path as written, there before it is loaded (what goes back to a picture in its note finds it by).
		this.image.dataset.path = src;
		// Its room kept, as large as the picture (when its size is known), till it is loaded.
		const size = (this.host.pictureSizes ? this.host.pictureSizes() ?? {} : pictureSizes)[src];
		if (size) [this.image.width, this.image.height] = size;
		else for (const name of ['width', 'height']) this.image.removeAttribute(name);
		// As wide as the picture is, when no width is written (its frame is as wide as what it holds, nothing yet).
		if (size) this.dom.style.setProperty('--figure-natural', `${size[0]}px`);
		else this.dom.style.removeProperty('--figure-natural');
		// The file it was made from, under it till it is loaded from the article's folder.
		const preview = previews.get(src);
		if (preview && !(this.image.complete && this.image.naturalWidth)) this.frame.style.backgroundImage = `url("${preview}")`;
		if (this.loaded) {
			if (this.pendingSrc !== src) {
				const url = this.host.fileUrl(src);
				if (typeof url === 'string') {
					if (this.image.getAttribute('src') !== url) this.image.src = url;
				} else {
					// A guest requests the shared raster, never its local path. A newer
					// image (or a destroyed view) supersedes the outstanding request.
					this.pendingSrc = src;
					this.image.removeAttribute('src');
					void url.then(value => {
						if (this.pendingSrc === src) this.image.src = value;
					}, () => {
						if (this.pendingSrc === src) this.pendingSrc = undefined;
					});
				}
			}
			// Not before: a picture without one shows its words in its place.
			this.image.alt = alt;
		}
		const width = figureWidth(attributes);
		if (width) this.dom.style.setProperty('--figure-width', width);
		else this.dom.style.removeProperty('--figure-width');
		const side = figureAlign(attributes);
		if (side) this.dom.dataset.align = side;
		else delete this.dom.dataset.align;
		for (const tool of this.dom.querySelectorAll<HTMLElement>('[data-figure-tool="left"], [data-figure-tool="center"], [data-figure-tool="right"]')) tool.setAttribute('aria-pressed', String((tool.dataset.figureTool === 'center' ? null : tool.dataset.figureTool) === side));
		const caption = figureCaption(alt, src);
		// The caption field holds what the blog shows: a file name is not a caption.
		if (document.activeElement !== this.caption && this.caption.value !== caption) this.caption.value = caption;
		const number = decorations.map((decoration) => (decoration.spec as { figureNumber?: number }).figureNumber).find(Boolean);
		this.label.textContent = number ? figureLabel(number) : '';
		this.label.hidden = !number;
	}

	/** Loaded from the article's folder: the file it was made from no longer needed. */
	private loadedPreview(): void {
		if (!this.frame.style.backgroundImage) return;
		this.frame.style.removeProperty('background-image');
		const src = this.node.attrs.src as string;
		const preview = previews.get(src);
		if (!preview) return;
		previews.delete(src);
		URL.revokeObjectURL(preview);
	}

	private setAttrs(attrs: Record<string, unknown>): void {
		const pos = this.getPos();
		if (pos === undefined) return;
		this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...attrs }));
	}

	private onCaption = (): void => {
		this.setAttrs({ alt: this.caption.value });
	};

	/**
	 * Enter, Esc or ↓: on to the text after the figure. ↑: the figure
	 * itself, selected (another ↑ goes above it), as the arrows go through a
	 * figure: the picture, then its caption.
	 */
	private onCaptionKey = (event: KeyboardEvent): void => {
		if (event.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			const pos = this.getPos();
			if (pos === undefined) return;
			this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)).scrollIntoView());
			this.view.focus();
			return;
		}
		if (event.key !== 'Enter' && event.key !== 'Escape' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		const pos = this.getPos();
		if (pos === undefined) return;
		const after = pos + this.node.nodeSize;
		const { state } = this.view;
		this.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(Math.min(after, state.doc.content.size)), 1)).scrollIntoView());
		this.view.focus();
	};

	private dragged: number | null = null;
	/** The edge dragged. */
	private side: 'left' | 'right' = 'right';

	private resize = (event: PointerEvent): void => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		this.side = (event.currentTarget as HTMLElement).dataset.side === 'left' ? 'left' : 'right';
		this.dom.classList.add('is-resizing');
		window.addEventListener('pointermove', this.onResizeMove);
		window.addEventListener('pointerup', this.onResizeEnd);
		this.onResizeMove(event);
	};

	/**
	 * Centred, its width is twice the distance from the centre to the pointer (either edge); to a side, the distance
	 * from that side.
	 */
	private onResizeMove = (event: PointerEvent): void => {
		const column = this.dom.getBoundingClientRect();
		if (!column.width) return;
		const side = figureAlign(this.node.attrs.attributes as string);
		const across = side === 'left' ? event.clientX - column.left : side === 'right' ? column.right - event.clientX : 2 * Math.abs(event.clientX - (column.left + column.width / 2));
		const percent = Math.round((across / column.width) * 100 / SNAP) * SNAP;
		this.dragged = Math.max(NARROWEST, Math.min(100, percent));
		this.dom.style.setProperty('--figure-width', `${this.dragged}%`);
		this.badge.textContent = `${this.dragged}%`;
	};

	private onResizeEnd = (): void => {
		window.removeEventListener('pointermove', this.onResizeMove);
		window.removeEventListener('pointerup', this.onResizeEnd);
		this.dom.classList.remove('is-resizing');
		const dragged = this.dragged;
		this.dragged = null;
		if (dragged === null) return;
		const attributes = withWidth(this.node.attrs.attributes, dragged >= 100 ? null : `${dragged}%`);
		if (attributes === this.node.attrs.attributes) this.draw();
		else this.setAttrs({ attributes });
	};
}

function figureView(host: FigureHost): MilkdownPlugin {
	return (ctx: Ctx) => async () => {
		await ctx.wait(SchemaReady);
		const entry: [string, NodeViewConstructor] = [
			FIGURE_TYPE,
			(node, view, getPos, decorations) => new FigureView(node, view, getPos, decorations, host),
		];
		ctx.update(nodeViewCtx, (views) => [...views.filter(([id]) => id !== FIGURE_TYPE), entry]);
		return () => {
			ctx.update(nodeViewCtx, (views) => views.filter(([id]) => id !== FIGURE_TYPE));
		};
	};
}

/**
 * The arrows through a figure (as SiYuan takes captions in): ↓ on it
 * selected goes into its caption; ↑ from the line under it, into its caption
 * too, then (from the caption) onto the picture.
 */
const figureArrows = $prose(
	() =>
		new Plugin({
			props: {
				handleKeyDown(view, event) {
					if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return false;
					const { selection } = view.state;
					// Space on it, as Notion's: large.
					if (event.key === ' ' && selection instanceof NodeSelection && selection.node.type.name === FIGURE_TYPE) {
						event.preventDefault();
						if (!event.repeat) figureViews.get(view.nodeDOM(selection.from) as Node)?.large();
						return true;
					}
					let at: number | null = null;
					if (event.key === 'ArrowDown' && selection instanceof NodeSelection && selection.node.type.name === FIGURE_TYPE) at = selection.from;
					else if (event.key === 'ArrowUp' && selection instanceof TextSelection && selection.empty && selection.$from.depth > 0 && view.endOfTextblock('up')) {
						const before = view.state.doc.resolve(selection.$from.before());
						if (before.nodeBefore?.type.name === FIGURE_TYPE) at = before.pos - before.nodeBefore.nodeSize;
					}
					if (at == null) return false;
					const figure = figureViews.get(view.nodeDOM(at) as Node);
					if (!figure) return false;
					figure.focusCaption();
					return true;
				},
			},
		}),
);

/** What the figure at `pos` offers in its block's menu. */
export function figureActions(view: EditorView, pos: number): FigureAction[] {
	return figureViews.get(view.nodeDOM(pos) as Node)?.actions() ?? [];
}

/** Changing an invitation's role leaves the existing node views mounted. */
export function syncFigureAccess(view: EditorView): void {
	for (const element of view.dom.querySelectorAll('.pm-figure')) figureViews.get(element)?.syncAccess();
}

/** The figure block, its Markdown, its numbers and its view; `host.fileUrl` loads the article's pictures. */
export function figurePlugins(host: FigureHost): MilkdownPlugin[] {
	return [figureRemark, ...figureSchema, figureNumbers, figureView(host), figureArrows].flat();
}
