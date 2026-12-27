import { $fencedBlock } from '@milkdown/kit/preset/commonmark';
import { NodeSelection, TextSelection } from '@milkdown/prose/state';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView, NodeView } from '@milkdown/prose/view';
import { $view } from '@milkdown/utils';

import { t } from '@blog/i18n/index.mjs';
import { stageBlock, stageViews, type Stage, type StageSize } from '@blog/editor-kit/blocks/block-stage.ts';
import { shownWidth } from '@blog/markdown/widgets/fence-size.mjs';
import { blockButton } from '@blog/ui/dom.ts';
import { EMBED_LANGUAGE, embedFigure, DEFAULT_HEIGHT, embedHeight, embedProblem, embedTarget, parseEmbed, writeEmbed, type Embed } from './embed.mjs';

/**
 * A ```embed fence in the editor (embed.mjs), as the video block (../video/video-block.ts) is one: empty, it asks for a
 * link; then the page in a sandboxed frame, or the audio or video file in the browser's player, a caption under it.
 * Drawn again only when what it shows changes (a frame drawn again loads its page again).
 */

export const EMBED_TYPE = 'embed_block';

export const embedSchema = $fencedBlock(EMBED_TYPE, (language) => language.trim().toLowerCase() === EMBED_LANGUAGE, () => ({
	atom: true,
	isolating: true,
}));

/** What the block needs from the plugin: a word to the writer. */
export type EmbedHost = { toast(message: string, error?: boolean): void };

let host: EmbedHost | null = null;
export function setEmbedHost(next: EmbedHost | null): void {
	host = next;
}

/** Blocks just put in, whose link field takes the caret once drawn. */
const opening = new WeakSet<ProseNode>();

/** A new, empty embed where the caret's (empty) block is; its link field takes the caret. */
export function insertEmbed(view: EditorView): void {
	const { state } = view;
	const type = state.schema.nodes[EMBED_TYPE];
	if (!type) return;
	const { $from } = state.selection;
	const block = type.create({ language: EMBED_LANGUAGE });
	opening.add(block);
	const tr = state.tr.replaceWith($from.before(), $from.after(), block);
	view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, $from.before())).scrollIntoView());
}

/** An address as a block (pasted alone on its line, or a line that is a link turned into one). */
export function embedMarkdown(url: string): string {
	return `\`\`\`${EMBED_LANGUAGE}\n${url}\n\`\`\``;
}

type Hast = { type: 'element'; tagName: string; properties: Record<string, unknown>; children: (Hast | { type: 'text'; value: string })[] };

const ATTRIBUTE_NAMES: Record<string, string> = { allowFullScreen: 'allowfullscreen', playsInline: 'playsinline', referrerPolicy: 'referrerpolicy' };

function toDom(node: Hast): HTMLElement {
	const element = document.createElement(node.tagName);
	for (const [key, value] of Object.entries(node.properties)) {
		if (key === 'className') element.className = (value as string[]).join(' ');
		else if (key.startsWith('data')) element.dataset[key[4]!.toLowerCase() + key.slice(5)] = String(value);
		else if (value === true) element.setAttribute(ATTRIBUTE_NAMES[key] ?? key, '');
		else element.setAttribute(ATTRIBUTE_NAMES[key] ?? key, String(value));
	}
	for (const child of node.children) element.append(child.type === 'text' ? document.createTextNode(child.value) : toDom(child));
	return element;
}

/** The address of the page the RetainNote is: never in a frame that may run as its site (embed.mjs refuses its hosts too). */
function ownSite(src: string): boolean {
	try {
		return new URL(src).origin === window.location.origin;
	} catch {
		return true;
	}
}

export const embedView = $view(embedSchema.schema.node, () => (initial: ProseNode, view: EditorView, getPos: () => number | undefined): NodeView => {
	let node = initial;
	let embed = parseEmbed(node.textContent);
	let editing = !embed.url;
	let caption: HTMLInputElement | null = null;
	let stage: Stage | null = null;
	/** What the block shows (its address and height), to tell what a change of the document changes. */
	let drawn: Embed | null = null;
	const dom = document.createElement('div');
	dom.className = 'embed-block';
	dom.contentEditable = 'false';

	/** Writes the fence anew, the block selected (not while its caption is typed). */
	const write = (next: Embed, select = true) => {
		const pos = getPos();
		if (pos == null) return;
		const current = view.state.doc.nodeAt(pos);
		if (!current) return;
		const text = writeEmbed(next);
		if (text === current.textContent) return;
		const block = current.type.create(current.attrs, text ? view.state.schema.text(text) : null);
		const tr = view.state.tr.replaceWith(pos, pos + current.nodeSize, block);
		view.dispatch(select ? tr.setSelection(NodeSelection.create(tr.doc, pos)) : tr);
	};

	const useLink = (text: string) => {
		const url = text.trim();
		if (!url) return;
		const target = embedTarget(url);
		if (!target || ownSite(target.src)) {
			host?.toast(embedProblem({ url, height: '', width: '', caption: '' }) || t('不嵌入 RetainNote 自己的页面'), true);
			return;
		}
		editing = false;
		embed = { ...embed, url, ...(url !== embed.url ? { height: '' } : {}) };
		write(embed);
		paint();
	};

	const form = () => {
		const element = document.createElement('form');
		element.className = 'embed-block-form';
		element.noValidate = true;
		const input = document.createElement('input');
		input.type = 'url';
		input.placeholder = t('粘贴链接：网页（Figma、CodePen……）、音频或视频文件，回车');
		input.value = embed.url;
		input.setAttribute('aria-label', t('嵌入的链接'));
		element.append(input, blockButton(t('嵌入'), () => useLink(input.value)));
		const cancel = () => {
			editing = false;
			paint();
			view.focus();
		};
		if (embed.url) element.append(blockButton(t('取消'), cancel));
		element.addEventListener('submit', (event) => {
			event.preventDefault();
			useLink(input.value);
		});
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Escape' && embed.url) cancel();
		});
		if (opening.has(node)) {
			opening.delete(node);
			requestAnimationFrame(() => input.focus());
		}
		return element;
	};

	const select = () => {
		const pos = getPos();
		if (pos == null) return;
		view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).setMeta('addToHistory', false));
		view.focus();
	};

	const sizeOf = (from: Embed): StageSize => ({ height: embedHeight(from.height) || null, width: shownWidth(from.width) || null });
	/** The frame given a size, its page kept as it is (loaded again by nothing here). */
	const show = ({ height, width }: StageSize) => {
		const figure = dom.querySelector<HTMLElement>('.note-embed');
		const frame = figure?.querySelector<HTMLElement>('.note-embed-frame');
		if (!figure || !frame) return;
		figure.style.width = width ? `${width}%` : '';
		const target = embedTarget(embed.url);
		if (target?.kind !== 'iframe') return;
		frame.style.height = height ? `${height}px` : target.ratio ? '' : `${DEFAULT_HEIGHT}px`;
		frame.style.aspectRatio = !height && target.ratio ? '16 / 9' : '';
	};

	const paint = () => {
		stage?.destroy();
		stage = null;
		dom.replaceChildren();
		caption = null;
		drawn = null;
		if (editing) {
			dom.append(form());
			return;
		}
		const target = embedTarget(embed.url);
		const safe = Boolean(target && !ownSite(target.src));
		const figure = toDom(embedFigure(safe ? embed : { ...embed, url: '' }) as Hast);
		if (!safe && embed.url) figure.querySelector('.note-embed-missing')!.textContent = embedProblem(embed) || t('不嵌入 RetainNote 自己的页面');
		const frame = figure.querySelector<HTMLElement>('.note-embed-frame')!;
		// Its controls (and the page in its frame) are its own: a press there is no block selection.
		frame.dataset.ownsPointer = '';
		figure.querySelector('figcaption')?.remove();
		drawn = embed;
		// The caption, typed under it as under a picture.
		caption = document.createElement('input');
		caption.className = 'embed-block-caption';
		caption.placeholder = t('添加说明');
		caption.value = embed.caption;
		caption.setAttribute('aria-label', t('嵌入的说明'));
		caption.addEventListener('input', () => {
			embed = { ...embed, caption: caption!.value };
			write(embed, false);
		});
		// ↩ or Esc: on to the text after it, as from a picture's caption.
		caption.addEventListener('keydown', (event) => {
			if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
			event.preventDefault();
			const pos = getPos();
			if (pos == null) return;
			const after = Math.min(pos + node.nodeSize, view.state.doc.content.size);
			view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(after), 1)).scrollIntoView());
			view.focus();
		});
		figure.append(caption);
		dom.append(figure);

		const actions = document.createElement('div');
		actions.className = 'embed-block-actions';
		if (safe && target?.kind === 'iframe') actions.append(blockButton(t('全屏'), () => void frame.requestFullscreen?.().catch(() => host?.toast(t('现在不能全屏'), true))));
		if (safe) actions.append(blockButton(t('打开'), () => window.open(embed.url, '_blank', 'noopener,noreferrer')));
		actions.append(
			blockButton(t('改链接'), () => {
				editing = true;
				opening.add(node);
				paint();
			}),
		);
		figure.append(actions);
		// A page is worked in once let in (a player is played at once, as a picture's own controls); dragged to its size.
		if (safe && target?.kind === 'iframe') {
			stage = stageBlock(figure, {
				stage: () => frame,
				live: () => !target.ratio,
				select,
				size: {
					least: 120,
					most: 2000,
					show,
					read: () => sizeOf(embed),
					write: ({ height, width }) => {
						embed = { ...embed, height: height ? String(height) : '', width: width ? `${width}%` : '' };
						write(embed, false);
					},
				},
			});
		}
	};

	paint();
	return {
		dom,
		update: (updated) => {
			if (updated.type !== initial.type) return false;
			if (updated === node) return true;
			const wasOpening = opening.has(node);
			node = updated;
			if (wasOpening) opening.add(node);
			const next = parseEmbed(node.textContent);
			const same = drawn && next.url === drawn.url;
			embed = next;
			if (!embed.url) editing = true;
			// Only its size changed: the frame keeps its page, made larger or smaller.
			if (same && !editing && (next.height !== drawn!.height || next.width !== drawn!.width)) {
				show(sizeOf(next));
				drawn = { ...drawn!, height: next.height, width: next.width };
			}
			// Its caption being typed, or nothing it shows changed: kept as it is.
			if (same && !editing && (!caption || caption.value === embed.caption || caption === document.activeElement)) {
				if (caption && caption !== document.activeElement) caption.value = embed.caption;
				return true;
			}
			paint();
			return true;
		},
		selectNode: () => dom.classList.add('ProseMirror-selectednode'),
		deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
		destroy: () => stage?.destroy(),
		ignoreMutation: () => true,
		stopEvent: (event) => {
			const target = event.target;
			if (!(target instanceof Element)) return false;
			if (event.type === 'dragstart') return false;
			return Boolean(target.closest('button, input, form, video, audio, iframe, .block-stage'));
		},
	};
});

export const embedBlockPlugins = [...embedSchema, embedView, stageViews()];
