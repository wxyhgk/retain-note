import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, nodeViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeView, type NodeViewConstructor } from '@milkdown/prose/view';
import { $nodeSchema, $prose, $remark } from '@milkdown/utils';

import { figureAlign, figureAlt, figureCaption, figureLabel, figureOriginal, figureWidth, standaloneImage, withAlign, withAlt, withOriginal, withWidth, type CropBox } from '@blog/markdown/figures/figures.mjs';
import '@blog/markdown/figures/figures.css';
import { t } from '@blog/i18n/index.mjs';
import { decoded } from '@blog/answer-text/references.ts';
import { loadWhenNear } from '@blog/editor-kit/near-screen.ts';
import { animate } from 'motion';
import { showToast } from '../common/toast.ts';
import { linkPath } from '../files/article-files.ts';
import { DUR, EASE_OUT, OUT, SPRING } from '../ui/motion-tokens';
import * as actions from '@blog/icons/actions.ts';
import * as icons from '@blog/icons/blocks.ts';
import { markup, type Drawing } from '@blog/icons/draw.ts';
import { isWhole } from './crop-box.ts';
import { cropStage, cutPicture, isAnimated, type CropStage } from './figure-crop.ts';

/**
 * Pictures as the blog shows them (`src/figures/`): an image alone in its
 * paragraph is a figure, with its width (`{width=60%}`, dragged at its edge)
 * and its caption (the alt text, typed under it), numbered 图 1, 图 2…. Words
 * of its own for who cannot see it (替代文字) are `{alt="…"}`; one cropped is a
 * new picture beside the old, which it names (`{original="…" crop=…}`).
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
	crop: actions.crop,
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
		// The window's own (⌘R, ⌘W) as ever; what else is typed is not for the page behind.
		if (event.metaKey || event.ctrlKey) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.key === 'Escape' || (event.key === ' ' && !event.repeat)) close();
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

/** What a canvas can cut and stay what it is: not SVG (drawn, not dots), not GIF (it may move). */
const CUTTABLE = /\.(?:png|jpe?g|webp|avif|bmp)$/iu;
/** Of the page's own folder: not the web's, whose dots a page may not read. */
const isOwn = (src: string): boolean => !/^(?:[a-z][\w+.-]*:|\/|#)/iu.test(src);

const pathOf = (src: string): string => src.split(/[?#]/u)[0]!;
const fileName = (src: string): string => decoded(pathOf(src)).split('/').pop() || 'image';
const stemOf = (src: string): string => fileName(src).replace(/\.[^.]+$/u, '');

/** A picture's words with another file in its place: kept, unless they only named the file it was (they would become a caption). */
function wordsFor(alt: string, was: string, src: string): string {
	return !figureCaption(alt, was) && figureCaption(alt, src) ? stemOf(src) : alt;
}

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
	/** Being cropped: its stage, and the picture (`src`) it was when it began; and one being got ready. */
	private cropping: (CropStage & { src: string; close(): void }) | null = null;
	private cropAsked = 0;
	private altField: HTMLElement | null = null;
	private gone = false;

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
		this.image.addEventListener('load', () => {
			this.loadedPreview();
			this.syncCrop();
		});
		this.image.addEventListener('error', () => this.syncCrop());
		this.image.addEventListener('dblclick', () => this.large());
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
			...(this.host.upload ? [button('crop', t('裁剪'), () => void this.crop())] : []),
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
		if (readonly) {
			this.cropping?.close();
			this.closeAlt();
		}
		this.syncCrop();
	}

	private canCrop(): boolean {
		const src = this.node.attrs.src as string;
		return this.view.editable && Boolean(this.host.upload) && isOwn(src) && CUTTABLE.test(pathOf(src)) && this.image.naturalWidth > 1;
	}

	/** 裁剪 there only for a picture that can be: loaded, of the page's own, of dots. */
	private syncCrop(): void {
		const tool = this.frame.querySelector<HTMLElement>('[data-figure-tool="crop"]');
		if (tool) tool.hidden = !this.canCrop();
	}

	/** What its block's menu offers of its own: what its tools do in words, and its width let go. */
	actions(): FigureAction[] {
		return [
			...(this.host.upload ? [{ key: 'figure-replace', label: t('换一张图'), icon: actions.arrowRightLeft, run: () => this.replace() }] : []),
			...(this.canCrop() ? [{ key: 'figure-crop', label: t('裁剪'), icon: actions.crop, run: () => void this.crop() }] : []),
			...(this.view.editable && figureOriginal(this.node.attrs.attributes as string) ? [{ key: 'figure-uncrop', label: t('恢复原图'), icon: actions.rotateCcw, run: () => this.uncrop() }] : []),
			...(this.view.editable ? [{ key: 'figure-alt', label: t('替代文字'), icon: icons.altText, run: () => this.editAlt() }] : []),
			{ key: 'figure-caption', label: t('写图注'), icon: icons.caption, run: () => this.focusCaption() },
			{ key: 'figure-large', label: t('看大图'), icon: actions.maximize2, run: () => this.large() },
			{ key: 'figure-download', label: t('下载图片'), icon: actions.download, run: () => this.download() },
			...(figureWidth(this.node.attrs.attributes as string)
				? [{ key: 'figure-width', label: t('恢复原来的宽度'), icon: actions.moveHorizontal, run: () => this.setAttrs({ attributes: withWidth(this.node.attrs.attributes, null) }) }]
				: []),
		];
	}

	large(): void {
		if (this.image.naturalWidth) showLarge(this.image.src, this.words());
	}

	/** What it says to who cannot see it: its own words, or its caption. */
	private words(): string {
		return figureAlt(this.node.attrs.attributes as string) ?? (this.node.attrs.alt as string);
	}

	/** Its file saved, under its own name: read first, for a link to another site's would open it instead. */
	private download(): void {
		const address = this.image.currentSrc || this.image.src;
		if (!address) return;
		const name = fileName(this.node.attrs.src as string);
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
				([path]) => {
					if (!path || this.gone) return;
					const src = linkPath(path);
					// Not the one that was cropped any more.
					this.setAttrs({ src, alt: wordsFor(this.node.attrs.alt as string, this.node.attrs.src as string, src), attributes: withOriginal(this.node.attrs.attributes as string, null) });
				},
				(error: unknown) => showToast(error instanceof Error ? error.message : t('上传失败'), true),
			);
		});
		input.click();
	}

	/** The picture at `src` read whole, to be cut; its dots the page's own to read (a copy of the file, not the address). */
	private async readPicture(src: string): Promise<{ picture: HTMLImageElement; blob: Blob; url: string }> {
		const response = await fetch(await this.host.fileUrl(src));
		if (!response.ok) throw new Error(String(response.status));
		const blob = await response.blob();
		const url = URL.createObjectURL(blob);
		try {
			const picture = Object.assign(new Image(), { src: url });
			await picture.decode();
			return { picture, blob, url };
		} catch (error) {
			URL.revokeObjectURL(url);
			throw error;
		}
	}

	/**
	 * 裁剪: the whole picture in its place, the part kept chosen on it (figure-crop.ts). One cropped before starts from what
	 * it was cut from, with the part it is; that file gone, from the picture as it is.
	 */
	private async crop(): Promise<void> {
		if (this.cropping || !this.canCrop()) return;
		this.closeAlt();
		const asked = ++this.cropAsked;
		const { src, attributes } = this.node.attrs as { src: string; attributes: string };
		const was = figureOriginal(attributes);
		let from = was?.src ?? src;
		let read: Awaited<ReturnType<FigureView['readPicture']>>;
		try {
			read = await this.readPicture(from).catch((error) => {
				if (from === src) throw error;
				from = src;
				return this.readPicture(src);
			});
		} catch {
			showToast(t('没能读出这张图片'), true);
			return;
		}
		const { picture, blob, url } = read;
		const moves = await isAnimated(blob);
		if (moves) showToast(t('会动的图片不能裁剪'));
		if (moves || this.gone || asked !== this.cropAsked || this.node.attrs.src !== src || !this.view.editable) {
			URL.revokeObjectURL(url);
			return;
		}
		const start = from === src ? null : was!.crop;
		const size = { width: picture.naturalWidth, height: picture.naturalHeight };
		// As large as it is shown, what was cut round it; not too small to work on, nor taller than is seen at once.
		const column = this.dom.clientWidth;
		const shown = (this.frame.clientWidth * size.width) / (start?.width ?? size.width);
		const most = Math.min(column, (window.innerHeight * 0.65 * size.width) / size.height);
		this.dom.style.setProperty('--crop-width', `${Math.max(Math.min(column, 120), Math.min(most, Math.max(shown, Math.min(320, column))))}px`);

		const close = () => {
			this.cropping = null;
			stage.stage.remove();
			stage.bar.remove();
			this.dom.classList.remove('is-cropping');
			this.dom.style.removeProperty('--crop-width');
			URL.revokeObjectURL(url);
		};
		const stage = cropStage(picture, start, {
			cancel: () => {
				close();
				this.select();
			},
			done: (box) => {
				const same = start ? (['x', 'y', 'width', 'height'] as const).every((each) => start[each] === box[each]) : isWhole(box, size);
				if (same || (from !== src && isWhole(box, size))) {
					close();
					if (!same) this.uncrop();
					this.select();
					return;
				}
				stage.busy(true);
				this.putCropped(picture, box, blob.type, from).then(
					() => {
						// Undone, moved or let go of meanwhile: closed already.
						if (this.cropping !== stage) return;
						close();
						this.select();
					},
					(error: unknown) => {
						stage.busy(false);
						showToast(t('没能保存裁剪后的图片：{error}', { error: error instanceof Error ? error.message : t('未知错误') }), true);
					},
				);
			},
		}) as CropStage & { src: string; close(): void };
		Object.assign(stage, { src, close });
		this.cropping = stage;
		// Chosen as a picture, not washed over as a block the menu was opened for.
		this.select();
		this.dom.classList.add('is-cropping');
		this.frame.append(stage.stage);
		this.frame.after(stage.bar);
		stage.focus();
		this.dom.scrollIntoView({ block: 'nearest' });
	}

	/** The part cut put in the page's folder as a picture of its own, and shown here instead: one step of ⌘Z. */
	private async putCropped(picture: HTMLImageElement, box: CropBox, type: string, from: string): Promise<void> {
		const file = await cutPicture(picture, box, type, `${stemOf(from)}-crop`);
		if (this.gone || !this.cropping) return;
		const [path] = await this.host.upload!([file]);
		if (!path || this.gone || !this.cropping) return;
		const src = linkPath(path);
		rememberPictureSize(src, [box.width, box.height], URL.createObjectURL(file));
		const { alt, src: was, attributes } = this.node.attrs as { alt: string; src: string; attributes: string };
		this.cropping.src = src;
		this.setAttrs({ src, alt: wordsFor(alt, was, src), attributes: withOriginal(attributes, { src: from, crop: box }) });
	}

	/** The picture it was cut from, whole again. The one cut stays in the folder, for ⌘Z. */
	private uncrop(): void {
		const { alt, src, attributes } = this.node.attrs as { alt: string; src: string; attributes: string };
		const original = figureOriginal(attributes);
		if (original) this.setAttrs({ src: original.src, alt: wordsFor(alt, src, original.src), attributes: withOriginal(attributes, null) });
	}

	/** 替代文字: a small field over the picture; ↩ (or leaving it) keeps what is written, Esc does not. */
	private editAlt(): void {
		if (this.altField || !this.view.editable) return;
		this.cropping?.close();
		const field = document.createElement('div');
		field.className = 'pm-figure-alt';
		const input = document.createElement('input');
		const before = figureAlt(this.node.attrs.attributes as string) ?? '';
		input.value = before;
		input.placeholder = figureCaption(this.node.attrs.alt, this.node.attrs.src) ? t('说说图里是什么，不写就用图注') : t('说说图里是什么，给看不见图的人');
		input.setAttribute('aria-label', t('替代文字'));
		input.enterKeyHint = 'done';
		const finish = (keep: boolean, back: boolean) => {
			if (this.altField !== field) return;
			const written = input.value;
			this.closeAlt();
			if (keep && written.trim() !== before) this.setAttrs({ attributes: withAlt(this.node.attrs.attributes, written) });
			if (back) this.select();
		};
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Tab') return event.stopPropagation();
			if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
			event.preventDefault();
			event.stopPropagation();
			finish(event.key === 'Enter', true);
		});
		input.addEventListener('blur', () => finish(true, false));
		field.append(input);
		this.select();
		this.altField = field;
		this.dom.append(field);
		this.dom.classList.add('is-describing');
		input.focus();
		input.select();
	}

	private closeAlt(): void {
		const field = this.altField;
		this.altField = null;
		field?.remove();
		this.dom.classList.remove('is-describing');
	}

	/** The picture selected as a whole, the keys the editor's again. */
	private select(): void {
		const pos = this.getPos();
		if (pos === undefined) return;
		this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)));
		this.view.focus();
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
		// Another picture here now (⌘Z, another hand): what was being cut is not it.
		if (this.cropping && this.cropping.src !== node.attrs.src) this.cropping.close();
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
		return Boolean(target?.closest('.pm-figure-caption, .pm-figure-handle, .pm-figure-tools, .pm-figure-crop, .pm-figure-crop-bar, .pm-figure-alt'));
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.gone = true;
		this.pendingSrc = undefined;
		this.cropping?.close();
		this.closeAlt();
		this.stopResize();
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
			this.image.alt = this.words();
		}
		const width = figureWidth(attributes);
		if (width) this.dom.style.setProperty('--figure-width', width);
		else this.dom.style.removeProperty('--figure-width');
		const side = figureAlign(attributes);
		if (side) this.dom.dataset.align = side;
		else delete this.dom.dataset.align;
		for (const tool of this.dom.querySelectorAll<HTMLElement>('[data-figure-tool="left"], [data-figure-tool="center"], [data-figure-tool="right"]')) tool.setAttribute('aria-pressed', String((tool.dataset.figureTool === 'center' ? null : tool.dataset.figureTool) === side));
		this.syncCrop();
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
		const { selection } = this.view.state;
		const tr = this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...attrs });
		// Selected, it stays so (a node changed is another to the selection).
		if (selection instanceof NodeSelection && selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
		this.view.dispatch(tr);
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
	/** The edge dragged: by which pointer, and where that pressed. */
	private grip: { id: number; x: number } | null = null;

	private resize = (event: PointerEvent): void => {
		if (event.button !== 0 || this.grip) return;
		event.preventDefault();
		event.stopPropagation();
		this.grip = { id: event.pointerId, x: event.clientX };
		window.addEventListener('pointermove', this.onResizeMove);
		window.addEventListener('pointerup', this.onResizeEnd);
		window.addEventListener('pointercancel', this.onResizeCancel);
		window.addEventListener('keydown', this.onResizeKey, true);
	};

	private stopResize(): number | null {
		window.removeEventListener('pointermove', this.onResizeMove);
		window.removeEventListener('pointerup', this.onResizeEnd);
		window.removeEventListener('pointercancel', this.onResizeCancel);
		window.removeEventListener('keydown', this.onResizeKey, true);
		this.dom.classList.remove('is-resizing');
		const dragged = this.dragged;
		this.dragged = null;
		this.grip = null;
		return dragged;
	}

	/**
	 * Centred, its width is twice the distance from the centre to the pointer (either edge); to a side, the distance
	 * from that side. Only pressed, not moved, it stays as wide as it is.
	 */
	private onResizeMove = (event: PointerEvent): void => {
		const column = this.dom.getBoundingClientRect();
		if (!this.grip || event.pointerId !== this.grip.id || !column.width) return;
		if (this.dragged === null && Math.abs(event.clientX - this.grip.x) < 3) return;
		this.dom.classList.add('is-resizing');
		const side = figureAlign(this.node.attrs.attributes as string);
		const across = side === 'left' ? event.clientX - column.left : side === 'right' ? column.right - event.clientX : 2 * Math.abs(event.clientX - (column.left + column.width / 2));
		const percent = Math.round((across / column.width) * 100 / SNAP) * SNAP;
		this.dragged = Math.max(NARROWEST, Math.min(100, percent));
		this.dom.style.setProperty('--figure-width', `${this.dragged}%`);
		this.badge.textContent = `${this.dragged}%`;
	};

	private onResizeEnd = (event: PointerEvent): void => {
		if (event.pointerId !== this.grip?.id) return;
		const dragged = this.stopResize();
		if (dragged === null) return;
		// As wide as the column: without a width when it is so by itself, a small picture with one.
		const byItself = dragged >= 100 && this.image.naturalWidth >= this.dom.clientWidth;
		const attributes = withWidth(this.node.attrs.attributes, byItself ? null : `${dragged}%`);
		if (attributes === this.node.attrs.attributes) this.draw();
		else this.setAttrs({ attributes });
	};

	/** The finger taken by the page's scrolling, or Esc: as it was. */
	private onResizeCancel = (): void => {
		this.stopResize();
		this.draw();
	};

	private onResizeKey = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		this.onResizeCancel();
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
