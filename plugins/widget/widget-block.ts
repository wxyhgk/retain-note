import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView } from '@milkdown/prose/view';

import { t } from '@blog/i18n/index.mjs';
import { loadWhenNear } from '@blog/editor-kit/near-screen.ts';
import { blockAround, selectAround, stageBlock } from '@blog/editor-kit/blocks/block-stage.ts';
import { withFenceOption } from '@blog/markdown/widgets/fence-size.mjs';
import { createWidget, sizeWidget, startWidget } from './widget-host.ts';
import { WIDGET_LANGUAGE, publicArticlePath, widgetFile, widgetOptions } from '@blog/markdown/widgets/widgets.mjs';

/**
 * ```widget blocks in the editor (widgets.mjs): their HTML is edited as
 * HTML, and their preview is the frame the blog shows, redrawn as they change.
 */

const html = languages.find((language) => language.name === 'HTML');

/** The widget fence's language for the code editor: HTML's. */
export const widgetLanguageDescription = LanguageDescription.of({
	name: WIDGET_LANGUAGE,
	load: () => (html ? html.load() : Promise.reject(new Error('no HTML language'))),
});

/**
 * Widgets waiting to be drawn, by their key. Crepe passes a preview through
 * DOMPurify, which keeps no frame, so the preview is a placeholder naming
 * its widget, and observeWidgets draws the frame in its place. The latest
 * few are kept: the same preview is put in again when the block is redrawn.
 */
const waiting = new Map<string, { widget: { source: string } | { file: string }; meta: string }>();
const KEPT = 64;

/** A short name for a widget's source and options (FNV-1a). */
function keyOf(text: string): string {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
	return (hash >>> 0).toString(36);
}

/** The preview of a ```widget block (a placeholder observeWidgets draws); null for the other languages. */
export function widgetPreview(language: string, content: string, meta: string): HTMLElement | null {
	if (language.toLowerCase() !== WIDGET_LANGUAGE) return null;
	const key = keyOf(`${meta}\n${content}`);
	const named = widgetFile(content);
	const file = named ? publicArticlePath(named) : null;
	const widget = file
		? { file }
		: named
			? { source: `<p style="color: var(--muted)">${t('./{path} 不在页面的 img/ 或 assets/ 里，发布后读不到', { path: named.replace(/[<&]/gu, '') })}</p>` }
			: { source: content };
	waiting.delete(key);
	waiting.set(key, { widget, meta });
	if (waiting.size > KEPT) waiting.delete(waiting.keys().next().value as string);
	const placeholder = document.createElement('figure');
	placeholder.className = 'note-widget';
	placeholder.dataset.widget = key;
	placeholder.style.minHeight = `${widgetOptions(meta).height}px`;
	return placeholder;
}

/** Widgets whose size was just dragged (their fence as it now is): shown as they are, not started over. */
const sizedHere = new Set<string>();

/** Whether a ```widget block was changed only by its edges being dragged: its preview is kept. */
export function widgetKept(language: string, content: string, meta: string): boolean {
	return language.toLowerCase() === WIDGET_LANGUAGE && sizedHere.delete(`${meta}\n${content}`);
}

/** In the article: worked in once let in, and dragged to its size (its fence's `fixed-height=` and `width=`). */
function stageWidget(figure: HTMLElement): void {
	stageBlock(figure, {
		stage: () => figure.querySelector<HTMLElement>(':scope > :is(iframe.note-widget-frame, .note-widget-static)'),
		// One with nothing that runs is words and pictures of the article: read and copied where it is.
		live: () => Boolean(figure.querySelector(':scope > iframe.note-widget-frame')),
		select: () => selectAround(figure),
		size: {
			least: 80,
			most: 2000,
			show: (size) => sizeWidget(figure, size),
			read: () => {
				const { fixedHeight, width } = widgetOptions(String(blockAround(figure)?.node.attrs.meta ?? ''));
				return { height: fixedHeight || null, width: width || null };
			},
			write: ({ height, width }) => {
				const at = blockAround(figure);
				if (!at?.view.editable) return;
				const was = String(at.node.attrs.meta ?? '');
				const meta = withFenceOption(withFenceOption(was, 'fixed-height', height ? String(height) : ''), 'width', width ? `${width}%` : '');
				if (meta === was) return;
				sizedHere.add(`${meta}\n${at.node.textContent}`);
				at.view.dispatch(at.view.state.tr.setNodeAttribute(at.pos, 'meta', meta));
			},
		},
	});
}

/** Draws the widgets whose placeholders appear under `root`. */
export function observeWidgets(root: HTMLElement): () => void {
	const draw = () => {
		for (const placeholder of root.querySelectorAll<HTMLElement>('figure.note-widget[data-widget]')) {
			const widget = waiting.get(placeholder.dataset.widget ?? '');
			if (!widget) continue;
			// Started as it comes near the screen (its page, the files it reads, fetched then), in the article it is in.
			const article = placeholder.closest<HTMLElement>('.ProseMirror');
			const figure = createWidget(widget.widget, widget.meta, { later: true, expand: Boolean(article) });
			placeholder.replaceWith(figure);
			if (article) stageWidget(figure);
			if (article) loadWhenNear(article, figure, () => startWidget(figure));
			else startWidget(figure);
		}
	};
	const observer = new MutationObserver(draw);
	observer.observe(root, { childList: true, subtree: true });
	return () => observer.disconnect();
}

/** What a new widget starts as: a small one to change, in the notes' black and white. */
export const WIDGET_STARTER = {
	meta: 'title="Morse 势能" height=300', // i18n-ignore: written into the article
	source: /* i18n-ignore: written into the article */ `<label>阱深 Dₑ <input id="depth" type="range" min="1" max="10" value="5"></label>
<canvas id="plot" style="display:block;width:100%;height:auto;aspect-ratio:8/3"></canvas>
<script>
const depth = document.querySelector('#depth');
const canvas = document.querySelector('#plot');
function draw() {
  const width = canvas.clientWidth || 640;
  const height = Math.round(width * 0.375);
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, width, height);
  g.strokeStyle = note.color('ink');
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= width; x += 1) {
    const r = 0.6 + (x / width) * 4;
    const v = depth.value * (1 - Math.exp(-1.2 * (r - 1.5))) ** 2;
    const y = height - 12 - (v / 12) * (height - 24);
    x ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
}
depth.addEventListener('input', draw);
note.onTheme(draw);
let lastWidth = 0;
new ResizeObserver(() => {
  const width = canvas.clientWidth;
  if (width === lastWidth) return;
  lastWidth = width;
  draw();
}).observe(canvas);
draw();
</script>`,
};

/** A page of the article (`assets/plot.html`) shown in it: the block's Markdown. */
export const widgetMarkdown = (path: string): string => `\`\`\`${WIDGET_LANGUAGE}\n@file ./${path}\n\`\`\``;

/** The .html file of the article a line is a link to and nothing else (its card); null for any other line. */
export function htmlLine(node: ProseNode): string | null {
	const only = node.childCount === 1 ? node.firstChild : null;
	const href = only?.marks.find((mark) => mark.type.name === 'link')?.attrs.href;
	if (typeof href !== 'string' || !/\.html?$/iu.test(href) || /^[a-z][\w+.-]*:|^\//iu.test(href)) return null;
	let path = href;
	try {
		path = decodeURIComponent(href);
	} catch {
		// Written with a % of its own.
	}
	return publicArticlePath(path);
}

/** Shows the page a line is a link to in the line's place (转换成 → 交互模块). */
export function showHtmlLine(view: EditorView, pos: number, path: string): void {
	const { state } = view;
	const line = state.doc.nodeAt(pos);
	const type = state.schema.nodes.code_block;
	if (!line || !type) return;
	view.dispatch(state.tr.replaceWith(pos, pos + line.nodeSize, type.create({ language: WIDGET_LANGUAGE }, state.schema.text(`@file ./${path}`))));
	view.focus();
}

/** Puts the link to a widget's file back in its place (转换成 → 文件). */
export function backToFile(view: EditorView, pos: number, path: string): void {
	const { state } = view;
	const block = state.doc.nodeAt(pos);
	const { paragraph } = state.schema.nodes;
	const link = state.schema.marks.link;
	if (!block || !paragraph || !link) return;
	const text = state.schema.text(path.split('/').pop() ?? path, [link.create({ href: `./${encodeURI(path)}` })]);
	view.dispatch(state.tr.replaceWith(pos, pos + block.nodeSize, paragraph.create(null, text)));
	view.focus();
}

/** Puts a new widget where the caret's (empty) block is. */
export function insertWidget(view: EditorView): void {
	const { state } = view;
	const type = state.schema.nodes.code_block;
	if (!type) return;
	const { $from } = state.selection;
	const block = type.create({ language: WIDGET_LANGUAGE, meta: WIDGET_STARTER.meta }, state.schema.text(WIDGET_STARTER.source));
	view.dispatch(state.tr.replaceWith($from.before(), $from.after(), block).scrollIntoView());
	view.focus();
}
