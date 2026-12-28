import { t } from '@blog/i18n/index.mjs';
import { element } from '@blog/ui/dom.ts';
import { getCachedMermaidPicture, mermaidCacheKey, mermaidThemeKey, mermaidVariables, readTokens, requestMermaidPicture, type MermaidPicture, type MermaidRenderHandle } from '@blog/ui/mermaid-render.ts';

import { diagramTitle, sourceLine } from './mermaid.mjs';

/**
 * A diagram in an article: its picture (@blog/ui/mermaid-render.ts, as an AI's answer draws it), in the page's colours
 * and drawn again in the other theme's; larger in a window of its own. The last picture that could be drawn stays
 * while another is, and while the code has a mistake in it, which is said under it. The editor (diagram-blocks.ts), a
 * shared page and the blog (page.ts) each put it where they show it.
 */

/** How long the code is left alone before it is drawn again, and before a mistake in it is told, over the picture there is. */
const PAUSE = 180;
const TOLD = 700;

// @blog/icons: actions.maximize2 (tools/icon-copies.mjs).
const EXPAND_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path fill="none" stroke-linecap="butt" stroke-linejoin="miter" d="M13.5 4.75h5.75v5.75M19.25 4.75l-6 6M10.5 19.25H4.75V13.5M4.75 19.25l6-6"/></svg>';

export type Diagram = {
	element: HTMLElement;
	/** Draws `code` (at once when it is the first), and again when the colours are others. */
	show(code: string): void;
	/** Not looked at now (only its code is shown): nothing more is drawn until `show`. */
	rest(): void;
	/** Another diagram from here on: nothing kept of this one. */
	reset(): void;
	/** Shows it large. */
	enlarge(): void;
};

export type DiagramOptions = {
	/** Whose colours it takes while it is in no page itself; itself otherwise. */
	at?: Element;
	/** Told each time it was drawn, or could not be (`picture`: whether there is one to look at, an older one too). */
	settled?(outcome: { drawn: boolean; picture: boolean }): void;
	/** A click on the picture, when it is not to show it large: true if it was taken. */
	pressed?(): boolean;
};

const redraws = new WeakMap<Element, () => void>();
let watching = false;

/** Draws the diagrams in the page again when it goes light or dark. */
function followTheme(): void {
	if (watching) return;
	watching = true;
	new MutationObserver(() => {
		for (const figure of document.querySelectorAll('.note-mermaid')) redraws.get(figure)?.();
	}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

/** What is wrong, in the author's words: where, when Mermaid says it. */
function mistake(code: string, { error, line }: { error: string; line?: number }): string {
	if (line) {
		const found = sourceLine(code, line);
		return t('第 {line} 行读不懂：{text}', { line: found.line, text: found.text.length > 80 ? `${found.text.slice(0, 80)}…` : found.text });
	}
	if (/^No diagram type detected/u.test(error)) return t('认不出是哪种图：开头要写图的种类，比如 flowchart LR');
	return t('这张图画不出来：{reason}', { reason: error.split('\n')[0] || t('读不懂') });
}

export function createDiagram({ at, settled, pressed }: DiagramOptions = {}): Diagram {
	const figure = element('figure', 'note-mermaid');
	const image = element('img', 'note-mermaid-picture');
	image.draggable = false;
	const wait = element('div', 'note-mermaid-wait', t('正在画图…'));
	const note = element('div', 'note-mermaid-mistake');
	note.setAttribute('role', 'status');
	const expand = element('button', 'note-mermaid-expand');
	expand.type = 'button';
	expand.title = t('放大看');
	expand.setAttribute('aria-label', t('放大看'));
	expand.innerHTML = EXPAND_ICON;
	figure.append(wait, note);
	figure.dataset.state = 'waiting';

	let code = '';
	let picture: MermaidPicture | null = null;
	let drawn = '';
	let drawing: MermaidRenderHandle | null = null;
	let timer = 0;
	/** The drawing asked for last: what comes of an earlier one is not shown. */
	let turn = 0;

	const stop = () => {
		window.clearTimeout(timer);
		turn += 1;
		drawing?.cancel();
		drawing = null;
	};
	const tell = (words: string) => {
		note.textContent = words;
		figure.dataset.state = words ? (picture ? 'stale' : 'failed') : 'drawn';
		settled?.({ drawn: !words, picture: Boolean(picture) });
	};
	const put = (next: MermaidPicture, key: string) => {
		picture = next;
		drawn = key;
		image.src = next.url;
		image.width = Math.ceil(next.width);
		image.alt = diagramTitle(code) || t('Mermaid 图');
		if (!image.isConnected || image.parentElement !== figure) figure.prepend(image, expand);
		wait.remove();
		tell('');
	};
	const draw = (edited: boolean) => {
		stop();
		const mine = turn;
		const variables = mermaidVariables(readTokens(at ?? figure));
		const themeKey = mermaidThemeKey(variables);
		const key = mermaidCacheKey(code, themeKey);
		if (picture && drawn === key) {
			if (note.textContent) tell('');
			return;
		}
		const wanted = code;
		drawing = requestMermaidPicture({ code, themeKey, variables });
		void drawing.promise.then(async (result) => {
			if (mine !== turn) return;
			if ('error' in result) {
				const words = mistake(wanted, result);
				// Half a line typed is not a mistake yet.
				if (picture && edited && !note.textContent) timer = window.setTimeout(() => tell(words), TOLD);
				else tell(words);
				return;
			}
			// Ready before it takes the other's place: no empty moment between them.
			const next = new Image();
			next.src = result.url;
			await next.decode().catch(() => {});
			if (mine === turn) put(result, key);
		});
	};

	const enlarge = () => {
		if (picture) openLarge(picture, image.alt);
	};
	expand.addEventListener('mousedown', (event) => event.preventDefault());
	expand.addEventListener('click', enlarge);
	image.addEventListener('click', () => {
		if (!pressed?.()) enlarge();
	});
	image.addEventListener('dblclick', enlarge);

	followTheme();
	redraws.set(figure, () => {
		if (code && figure.dataset.resting === undefined) draw(false);
	});

	return {
		element: figure,
		show(next) {
			delete figure.dataset.resting;
			const changed = next !== code;
			const first = !code;
			code = next;
			if (!changed || first) return draw(false);
			stop();
			// Typed back to what was drawn a moment ago (an undo): there at once.
			const themeKey = mermaidThemeKey(mermaidVariables(readTokens(at ?? figure)));
			const known = getCachedMermaidPicture(next, themeKey);
			if (known) put(known, mermaidCacheKey(next, themeKey));
			else timer = window.setTimeout(() => draw(true), PAUSE);
		},
		rest() {
			figure.dataset.resting = '';
			stop();
		},
		reset() {
			stop();
			code = '';
			picture = null;
			drawn = '';
			note.textContent = '';
			figure.replaceChildren(wait, note);
			figure.dataset.state = 'waiting';
		},
		enlarge,
	};
}

/**
 * A diagram over everything: fitted to the window (a small one made up to twice as large), and, when that leaves it
 * smaller than it is, as large as it is at a click, scrolled about. Esc, × or a click beside it closes it.
 */
function openLarge(picture: MermaidPicture, title: string): void {
	const before = document.activeElement;
	const dialog = element('dialog', 'note-mermaid-dialog');
	dialog.setAttribute('aria-label', title);
	const bar = element('div', 'note-mermaid-dialog-bar');
	const actual = element('button', 'note-mermaid-dialog-size', t('原大'));
	actual.type = 'button';
	const close = element('button', 'note-mermaid-dialog-close', '×');
	close.type = 'button';
	close.title = t('关闭');
	close.setAttribute('aria-label', t('关闭'));
	bar.append(element('span', '', title), actual, close);
	const room = element('div', 'note-mermaid-dialog-room');
	room.tabIndex = 0;
	const image = element('img');
	image.alt = title;
	image.draggable = false;
	room.append(image);
	dialog.append(bar, room);

	let whole = true;
	const fit = () => {
		const { naturalWidth: width, naturalHeight: height } = image;
		if (!width || !height) return;
		const style = getComputedStyle(room);
		const across = room.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		const down = room.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
		const scale = Math.min(across / width, down / height, 2);
		const smaller = scale < 0.98;
		if (!smaller) whole = true;
		actual.hidden = !smaller;
		actual.setAttribute('aria-pressed', String(!whole));
		room.classList.toggle('is-smaller', smaller && whole);
		room.classList.toggle('is-actual', !whole);
		image.style.width = `${Math.floor(width * (whole ? scale : 1))}px`;
	};
	const turn = (event?: MouseEvent) => {
		if (actual.hidden) return;
		// What was clicked stays under the pointer.
		const box = image.getBoundingClientRect();
		const point = event ? [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height] : [0.5, 0];
		whole = !whole;
		fit();
		room.scrollTo(point[0]! * image.offsetWidth - room.clientWidth / 2, point[1]! * image.offsetHeight - room.clientHeight / 2);
	};
	actual.addEventListener('click', () => turn());
	image.addEventListener('click', turn);
	image.addEventListener('load', fit);
	close.addEventListener('click', () => dialog.close());
	dialog.addEventListener('click', (event) => {
		if (event.target === dialog || event.target === room) dialog.close();
	});
	// The page under it does not hear its keys.
	dialog.addEventListener('keydown', (event) => event.stopPropagation());
	const sized = new ResizeObserver(fit);
	sized.observe(room);
	dialog.addEventListener('close', () => {
		sized.disconnect();
		dialog.remove();
		if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
	});
	document.body.append(dialog);
	image.src = picture.url;
	dialog.showModal();
	room.focus({ preventScroll: true });
}
