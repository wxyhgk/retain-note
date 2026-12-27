import { STAGE_LEAVE } from '@blog/markdown/widgets/fence-size.mjs';
import { t } from '@blog/i18n/index.mjs';
import { WIDGET_ASK, WIDGET_START, WIDGET_STATE, type WidgetAsk, type WidgetStart, type WidgetTold } from '@blog/kernel/widget-events.ts';
import { WIDGET_MESSAGE, WIDGET_SANDBOX, publicArticlePath, staticWidgetShadow, widgetDocument, widgetIsStatic, widgetLinkAction, widgetOptions } from '@blog/markdown/widgets/widgets.mjs';

/**
 * The page's side of the widgets (widgets.mjs): each frame says how tall it
 * is and is told the theme, now and whenever it changes; a frame that asks
 * for a file of the article (`note.file()`) is sent its text. The blog and
 * the RetainNote both use it; the RetainNote also makes its frames here, and tells
 * it when the article's files change, so the widgets that use them start over.
 *
 * What a widget asks of the AI (`note.ask`) and tells it (`note.tell`) is an
 * event on its figure, for what it is in to take (@blog/kernel/widget-events.ts).
 */

const FRAMES = 'iframe.note-widget-frame';
/** A widget with nothing that runs (widgetIsStatic): drawn in the page, in a shadow root of this. */
const STATIC_VIEW = 'note-widget-static';
/** What shows a widget: its frame, or its shadow root's host. */
const VIEWS = `${FRAMES}, .${STATIC_VIEW}`;

/** How long a widget waits between two things it asks. */
const ASK_GAP = 2000;
/** How much a widget may tell of itself (its JSON). */
const STATE_LENGTH = 20_000;

/** By view: the figure it speaks for (the view's own, or, made larger, the one it was made from). */
const speaksFor = new WeakMap<HTMLElement, HTMLElement>();
/** By frame: when it last asked. */
const lastAsked = new WeakMap<HTMLIFrameElement, number>();
/** By view: when it last had a link opened. */
const lastOpened = new WeakMap<HTMLElement, number>();
/** Frames given a page here, till it says it is ready: the one before leaving is not the widget leaving its page. */
const renewing = new WeakSet<HTMLIFrameElement>();
/** By frame: what its page calls itself (BRIDGE's `self`): told as it leaves, when the frame no longer is its source. */
const selves = new WeakMap<HTMLIFrameElement, string>();
/** By frame: when it left its page, lately (shown again each time; not for good). */
const leaves = new WeakMap<HTMLIFrameElement, number[]>();
/** How many times in LEAVE_SPAN a widget is shown again for leaving its page, before it is stopped. */
const LEAVES = 5;
const LEAVE_SPAN = 10_000;

const theme = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/**
 * The page's colors now (global.css's tokens, light or dark, as a plugin may have set them), for a frame, which cannot
 * read them; and the font of the text where the frame `at` is (--font).
 */
function colors(at?: Element): Record<string, string> {
	const style = getComputedStyle(document.documentElement);
	const token = (name: string) => style.getPropertyValue(name).trim();
	const font = at?.isConnected ? getComputedStyle(at).fontFamily : '';
	// The grays are kept as "r, g, b" (rgb(var(--gray))).
	return { ink: `rgb(${token('--gray-dark')})`, muted: `rgb(${token('--gray')})`, line: `rgb(${token('--gray-light')})`, soft: token('--surface-soft'), surface: token('--surface'), danger: token('--danger'), ...(font && { font }) };
}

type Face = { family: string; data: ArrayBuffer; descriptors: FontFaceDescriptors };

/** The page's font files, by address: fetched once. */
const fontFiles = new Map<string, Promise<ArrayBuffer | null>>();

/** Whether a face's `unicode-range` (none: all) has the Latin letters (`a`). */
function hasLatin(range: string): boolean {
	if (!range.trim()) return true;
	return range.split(',').some((part) => {
		const [from, to] = part.trim().replace(/^u\+/iu, '').split('-');
		if (!from) return false;
		const low = Number.parseInt(from.replace(/\?/gu, '0'), 16);
		const high = Number.parseInt((to ?? from).replace(/\?/gu, 'f'), 16);
		return low <= 0x61 && 0x61 <= high;
	});
}

/**
 * The page's own font files for the families of `stack` (its @font-face, the Latin ones: other letters come from the
 * fonts after it, as in the page), for a frame, which has no origin to fetch them with.
 */
async function pageFaces(stack: string): Promise<Face[]> {
	const families = new Set(stack.split(',').map((name) => name.trim().replace(/^["']|["']$/gu, '').toLowerCase()));
	const found: Array<Promise<Face | null>> = [];
	const walk = (rules: CSSRuleList, base: string) => {
		for (const rule of rules) {
			if (rule instanceof CSSFontFaceRule) {
				const family = rule.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/gu, '');
				const range = rule.style.getPropertyValue('unicode-range');
				const written = /url\(\s*(["']?)([^"')]+)\1\s*\)/u.exec(rule.style.getPropertyValue('src'))?.[2];
				if (!families.has(family.toLowerCase()) || !hasLatin(range) || !written) continue;
				const url = new URL(written, base).href;
				if (!fontFiles.has(url)) fontFiles.set(url, fetch(url).then((response) => (response.ok ? response.arrayBuffer() : null), () => null));
				const descriptors: FontFaceDescriptors = { style: rule.style.getPropertyValue('font-style') || 'normal', weight: rule.style.getPropertyValue('font-weight') || 'normal', ...(range && { unicodeRange: range }) };
				found.push(fontFiles.get(url)!.then((data) => (data ? { family, data, descriptors } : null)));
			} else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules, base);
		}
	};
	for (const sheet of document.styleSheets) {
		try {
			walk(sheet.cssRules, sheet.href ?? document.baseURI);
		} catch {
			// Another site's stylesheet: not read.
		}
	}
	return (await Promise.all(found)).filter((face): face is Face => face !== null);
}

/** Sends a frame the page's font files for its text's font (BRIDGE adds them). */
async function tellFonts(frame: HTMLIFrameElement): Promise<void> {
	const stack = colors(frame).font;
	if (!stack) return;
	const faces = await pageFaces(stack);
	if (faces.length) post(frame, { type: 'fonts', faces });
}

/**
 * Where a published file of the article (`assets/opt.log`) is fetched from, for the widget `at` (its frame: an article
 * beside the one open has files of its own); null until an article is shown.
 */
let fileUrl: ((path: string, at?: Element) => string) | null = null;

/** The files each frame has read, to start it over when one changes. */
const reads = new WeakMap<HTMLIFrameElement, Set<string>>();

/** Sets where the article's files are fetched from, for `note.file()` and widgets that are files. */
export function setWidgetFiles(url: ((path: string, at?: Element) => string) | null): void {
	fileUrl = url;
}

/** Gives a frame its page (again, as it was: `frame.srcdoc`). */
function show(frame: HTMLIFrameElement, page: string): void {
	renewing.add(frame);
	frame.srcdoc = page;
}

/**
 * A widget left its page all the same (BRIDGE keeps its links and forms from it; `location.href = …` it cannot): an
 * address of the page around, read against it, would show the RetainNote in the frame. Shown again as it was; one
 * that keeps leaving, stopped.
 */
function leftPage(frame: HTMLIFrameElement): void {
	if (renewing.has(frame)) return;
	const now = Date.now();
	const lately = [...(leaves.get(frame) ?? []).filter((at) => now - at < LEAVE_SPAN), now];
	leaves.set(frame, lately);
	if (lately.length > LEAVES) show(frame, widgetDocument(`<p style="color: var(--muted)">${t('这个交互模块一直在离开自己的页面，已经停下')}</p>`, colors()));
	else show(frame, frame.srcdoc);
}

/** A link in a widget to a web page or a mail (widgetLinkAction): opened as the page opens one, not in the frame; one a second. */
function openLink(view: HTMLElement, url: unknown): void {
	const action = widgetLinkAction(typeof url === 'string' ? url : '');
	const now = Date.now();
	if (action.type !== 'open' || now - (lastOpened.get(view) ?? 0) < 1000) return;
	lastOpened.set(view, now);
	// A new tab; in the app, the system's browser (its window.open, as a link of an answer).
	window.open(action.url, '_blank', 'noopener,noreferrer');
}

function post(frame: HTMLIFrameElement, message: Record<string, unknown>): void {
	// The frame has no origin of its own: '*' is the only way to reach it.
	frame.contentWindow?.postMessage({ kind: WIDGET_MESSAGE, ...message }, '*');
}

function tellTheme(frame: HTMLIFrameElement): void {
	post(frame, { type: 'theme', theme: theme(), colors: colors(frame), fills: 'fills' in frame.dataset });
}

/**
 * A widget drawn in the page (widgetIsStatic: nothing in it runs), in a shadow root: its words the article's, its look
 * the widget's (staticWidgetShadow). Its links never take the page anywhere (widgetLinkAction: a place in it scrolled
 * to, a web page opened outside, `#` and the page's addresses nothing); its forms are sent nowhere.
 */
function staticView(title: string): HTMLElement {
	const view = document.createElement('div');
	view.className = STATIC_VIEW;
	view.setAttribute('role', 'group');
	view.setAttribute('aria-label', title);
	view.title = title;
	view.attachShadow({ mode: 'open' });
	guardStatic(view);
	return view;
}

const guarded = new WeakSet<ShadowRoot>();
const XLINK = 'http://www.w3.org/1999/xlink';

/** Keeps a widget drawn in the page (its shadow root: the RetainNote's, or the blog's, written in its page) from leaving it. */
function guardStatic(view: HTMLElement): void {
	const root = view.shadowRoot;
	if (!root || guarded.has(root)) return;
	guarded.add(root);
	const follow = (event: MouseEvent) => {
		const link = event.composedPath().find((node): node is Element => node instanceof Element && (node.localName === 'a' || node.localName === 'area') && (node.hasAttribute('href') || node.hasAttributeNS(XLINK, 'href')));
		if (!link || event.defaultPrevented) return;
		const action = widgetLinkAction(link.getAttribute('href') ?? link.getAttributeNS(XLINK, 'href'), { base: document.baseURI, download: link.hasAttribute('download') });
		// A file it makes, to download, as written; a script never (there is none: widgetIsStatic).
		if (action.type === 'pass' && link.hasAttribute('download')) return;
		// The middle button: a web page opened in a tab, as the browser does; nothing else.
		if (event.type === 'auxclick') {
			if (action.type !== 'open') event.preventDefault();
			return;
		}
		event.preventDefault();
		if (action.type === 'fragment' && action.id) (root.getElementById(action.id) ?? root.querySelector(`[name="${CSS.escape(action.id)}"]`))?.scrollIntoView();
		else if (action.type === 'open') openLink(view, action.url);
	};
	root.addEventListener('click', (event) => follow(event as MouseEvent));
	root.addEventListener('auxclick', (event) => follow(event as MouseEvent));
	root.addEventListener('submit', (event) => event.preventDefault());
}

/** Draws a widget with nothing that runs in its view (staticView). */
function drawStatic(view: HTMLElement, text: string): void {
	view.shadowRoot!.innerHTML = staticWidgetShadow(text);
	view.dataset.theme = theme();
	view.style.minHeight = '';
	// Nothing in it runs: what went wrong before (in a frame, the file as it was) is not so now.
	figureOf(view)?.querySelector(':scope > .note-widget-error')?.remove();
}

/** A frame for a widget's page, `height` tall till it says how tall it is. */
function frameView(title: string, height = 0): HTMLIFrameElement {
	const frame = document.createElement('iframe');
	frame.className = 'note-widget-frame';
	frame.setAttribute('sandbox', WIDGET_SANDBOX);
	frame.title = title;
	if (height) frame.style.height = `${height}px`;
	return frame;
}

/**
 * Shows a widget's page (`text`) in `view`: in the page when nothing in it runs (widgetIsStatic), else in a frame; a
 * view of the other kind put in its place first (a file of the article, changed). The view showing it.
 */
function present(view: HTMLElement, text: string, given: WidgetStart): HTMLElement {
	const still = widgetIsStatic(text);
	let shown = view;
	if (still !== view.classList.contains(STATIC_VIEW)) {
		shown = still ? staticView(view.title) : frameView(view.title, view.offsetHeight);
		Object.assign(shown.dataset, view.dataset);
		const figure = speaksFor.get(view);
		if (figure) speaksFor.set(shown, figure);
		view.replaceWith(shown);
	}
	if (shown !== view && shown.dataset.fixed) fixHeight(shown);
	if (still) drawStatic(shown, text);
	else show(shown as HTMLIFrameElement, widgetDocument(text, colors(shown), { ...given, theme: theme() }));
	return shown;
}

/** The text of a published file of the article. */
async function fetchText(path: string, at?: Element): Promise<string> {
	if (!fileUrl) throw new Error(t('还没有打开页面'));
	const response = await fetch(fileUrl(path, at), { cache: 'no-store' });
	if (!response.ok) throw new Error(t('找不到 ./{path}', { path }));
	return response.text();
}

async function answerFile(frame: HTMLIFrameElement, id: unknown, written: unknown): Promise<void> {
	const path = publicArticlePath(String(written ?? ''));
	if (!path) {
		post(frame, { type: 'file', id, error: t('{path} 不在页面的 img/ 或 assets/ 里', { path: String(written) }) });
		return;
	}
	const read = reads.get(frame) ?? new Set<string>();
	read.add(path);
	reads.set(frame, read);
	try {
		post(frame, { type: 'file', id, text: await fetchText(path, frame) });
	} catch (error) {
		post(frame, { type: 'file', id, error: error instanceof Error ? error.message : String(error) });
	}
}

/** Whether what goes wrong in a widget is said under it (the RetainNote's, for the author; not the blog's readers). */
let showingErrors = false;

/** Says what goes wrong in widgets under them, or not. */
export function showWidgetErrors(shown: boolean): void {
	showingErrors = shown;
}

/** What went wrong in a widget, said under it: the first, and how many more. */
function sayError(frame: HTMLIFrameElement, message: unknown, line: unknown): void {
	const figure = figureOf(frame);
	if (!showingErrors || !figure) return;
	let said = figure.querySelector<HTMLElement>(':scope > .note-widget-error');
	if (!said) {
		said = document.createElement('p');
		said.className = 'note-widget-error';
		said.setAttribute('role', 'status');
		figure.append(said);
	}
	const count = Number(said.dataset.count ?? 0) + 1;
	said.dataset.count = String(count);
	const text = String(message ?? '').slice(0, 300) || t('不知道什么错');
	if (count === 1) said.dataset.first = typeof line === 'number' ? t('第 {line} 行：{text}', { line, text }) : text;
	said.textContent = t('交互模块出错了：{first}', { first: said.dataset.first ?? text }) + (count > 1 ? t('（还有 {more} 处）', { more: count - 1 }) : '');
}


/** What a frame says it needs (its natural size, from its height messages): the page scales a wider one down to fit. */
const widgetSizes = new WeakMap<HTMLIFrameElement, { width: number; height: number }>();
/** Frames scaled down whole: their page proved wider than the room at the room's own width (its content cannot
 *  reflow into the room). Frames not in here stay fluid at the room's width, so a canvas widget redraws at the
 *  size it is shown at (sharp), instead of being drawn wide and shrunk whole by a transform (blurred). */
const widgetScaled = new WeakSet<HTMLIFrameElement>();
/** What was last applied to a frame: the same again is not applied (the fit itself changes the figure's size). */
const widgetApplied = new WeakMap<HTMLIFrameElement, { room: number; width: number; height: number; scaled: boolean }>();
const widgetFitted = new WeakSet<HTMLElement>();
const widgetRoom = new ResizeObserver((entries) => {
	for (const entry of entries) {
		const frame = entry.target.querySelector<HTMLIFrameElement>(':scope > iframe.note-widget-frame');
		if (frame) fitWidget(frame);
	}
});

/** A frame at the room's width, fluid (its CSS width is 100%: what is in it reflows and redraws at the size it
 *  is shown at). One whose page proved wider than the room there is scaled down whole instead of cropped (the
 *  layout box stays natural; its margin gives back the difference, so what follows sits right under the scaled
 *  picture). A filling frame (shown large) is left. */
function fitWidget(frame: HTMLIFrameElement): void {
	const figure = figureOf(frame);
	if ('fills' in frame.dataset) {
		widgetScaled.delete(frame);
		frame.style.width = '';
		// Dragged to a height of its own; shown large, as tall as its window.
		frame.style.height = frame.dataset.fixed ? `${frame.dataset.fixed}px` : '';
		frame.style.transform = '';
		frame.style.transformOrigin = '';
		frame.style.marginBottom = '';
		return;
	}
	const size = widgetSizes.get(frame);
	if (!size) return;
	const room = figure?.clientWidth ?? frame.parentElement?.clientWidth ?? 0;
	if (!room) return;
	// Scaled whole only while the room is narrower than the page proved to need; with room to spare, fluid again.
	if (widgetScaled.has(frame) && room >= size.width) widgetScaled.delete(frame);
	const scaled = widgetScaled.has(frame);
	const applied = widgetApplied.get(frame);
	if (applied && applied.room === room && applied.width === (scaled ? size.width : 0) && applied.height === size.height && applied.scaled === scaled) return;
	widgetApplied.set(frame, { room, width: scaled ? size.width : 0, height: size.height, scaled });
	if (!scaled) {
		frame.style.width = '';
		frame.style.height = `${size.height}px`;
		frame.style.transform = '';
		frame.style.transformOrigin = '';
		frame.style.marginBottom = '';
	} else {
		const scale = Math.min(1, room / size.width);
		frame.style.width = `${size.width}px`;
		frame.style.height = `${size.height}px`;
		frame.style.transform = scale < 1 ? `scale(${scale})` : '';
		frame.style.transformOrigin = 'top left';
		frame.style.marginBottom = scale < 1 ? `${Math.round(size.height * scale - size.height)}px` : '';
	}
	if (figure && !widgetFitted.has(figure)) {
		widgetFitted.add(figure);
		widgetRoom.observe(figure);
	}
}

let connected = false;

/** Listens to the page's widgets: once is enough, wherever they are or come later. */
export function connectWidgets(): void {
	if (connected) return;
	connected = true;
	window.addEventListener('message', (event) => {
		const data = event.data as { kind?: unknown; type?: unknown; height?: unknown; width?: unknown; id?: unknown; path?: unknown; text?: unknown; message?: unknown; line?: unknown; missing?: unknown; url?: unknown; self?: unknown } | null;
		if (!data || data.kind !== WIDGET_MESSAGE) return;
		const frames = [...document.querySelectorAll<HTMLIFrameElement>(FRAMES)];
		// Leaving for a page of another process (the RetainNote's), it is no longer the source of what it said: known by its name.
		const frame = frames.find((candidate) => candidate.contentWindow === event.source) ?? (data.type === 'leaving' && typeof data.self === 'string' ? frames.find((candidate) => selves.get(candidate) === data.self) : undefined);
		if (!frame) return;
		if (data.type === 'ready') {
			renewing.delete(frame);
			if (typeof data.self === 'string') selves.set(frame, data.self);
			// Started (again): what went wrong before is not known of this one.
			figureOf(frame)?.querySelector(':scope > .note-widget-error')?.remove();
			tellTheme(frame);
			void tellFonts(frame);
		} else if (data.type === 'error') sayError(frame, typeof data.missing === 'string' ? t('没加载到 {src}', { src: data.missing }) : data.message, data.line);
		else if (data.type === 'height' && typeof data.height === 'number' && Number.isFinite(data.height)) {
			// Made larger, it fills its room. Fluid at the room's width unless its page proves wider than the
			// room there (its content cannot reflow into it): then it is scaled down whole instead of cropped.
			if (!('fills' in frame.dataset)) {
				const width = typeof data.width === 'number' && Number.isFinite(data.width) ? Math.ceil(data.width) : 0;
				if (width > 0) {
					const height = Math.max(24, Math.min(4000, Math.ceil(data.height)));
					const known = widgetSizes.get(frame);
					if (widgetScaled.has(frame)) {
						// The natural width is settled by the first say-so: at the width the page then gives it the
						// widget reflows wider, and taking each new width in would shrink it a step at a time, forever.
						widgetSizes.set(frame, { width: known?.width || width, height });
					} else {
						// At fluid width the frame's viewport is the room, so a wider say-so is content overflowing
						// the room (a few px of rounding/scrollbar is not). That width, as first seen, is its natural one.
						const room = figureOf(frame)?.clientWidth ?? 0;
						if (room && width > room + 6) widgetScaled.add(frame);
						widgetSizes.set(frame, { width, height });
					}
					fitWidget(frame);
				} else frame.style.height = `${Math.max(24, Math.min(4000, Math.ceil(data.height)))}px`;
			}
		} else if (data.type === 'file') void answerFile(frame, data.id, data.path);
		else if (data.type === 'ask') post(frame, { type: 'asked', id: data.id, said: asked(frame, data.text) });
		else if (data.type === 'open') openLink(frame, data.url);
		else if (data.type === 'leaving') leftPage(frame);
		else if (data.type === 'escape') {
			const large = frame.closest<HTMLDialogElement>('dialog.note-widget-dialog');
			if (large) large.close();
			else figureOf(frame)?.dispatchEvent(new CustomEvent(STAGE_LEAVE));
		}
		else if (data.type === 'state' && typeof data.text === 'string' && data.text.length <= STATE_LENGTH) {
			let state: unknown;
			try {
				state = JSON.parse(data.text);
			} catch {
				return;
			}
			figureOf(frame)?.dispatchEvent(new CustomEvent<WidgetTold>(WIDGET_STATE, { bubbles: true, detail: { state, title: frame.title } }));
		}
	});
	const tellAll = () => {
		document.querySelectorAll<HTMLIFrameElement>(FRAMES).forEach(tellTheme);
		// Drawn in the page (the blog's written in it, with their shadow roots): light or dark as it is (`html[data-theme]` in their styles).
		for (const view of document.querySelectorAll<HTMLElement>(`.${STATIC_VIEW}`)) {
			guardStatic(view);
			view.dataset.theme = theme();
		}
	};
	new MutationObserver(tellAll).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	// Frames that loaded before this ran said they were ready to no one: tell them now, and any frame as it loads.
	tellAll();
	document.addEventListener(
		'load',
		(event) => {
			if (event.target instanceof HTMLIFrameElement && event.target.matches(FRAMES)) tellTheme(event.target);
		},
		true,
	);
}

function figureOf(view: HTMLElement): HTMLElement | null {
	return speaksFor.get(view) ?? view.parentElement;
}

/** What a widget asks, said if what it is in takes it: not more than once in ASK_GAP. */
function asked(frame: HTMLIFrameElement, text: unknown): boolean {
	const said = typeof text === 'string' ? text.trim().slice(0, 4000) : '';
	const now = Date.now();
	if (!said || now - (lastAsked.get(frame) ?? 0) < ASK_GAP) return false;
	lastAsked.set(frame, now);
	const figure = figureOf(frame);
	return Boolean(figure && !figure.dispatchEvent(new CustomEvent<WidgetAsk>(WIDGET_ASK, { bubbles: true, cancelable: true, detail: { text: said, title: frame.title } })));
}

/** What a widget starting is given by what it is in (WIDGET_START): none, out of the page. */
function startOf(figure: HTMLElement, title: string): WidgetStart {
	const detail: WidgetStart = { title, canAsk: false };
	if (figure.isConnected) figure.dispatchEvent(new CustomEvent<WidgetStart>(WIDGET_START, { bubbles: true, detail }));
	return detail;
}

/** Shows a widget that is a file of the article, as it is now, in `view` (or one of the other kind in its place: present). */
async function loadFile(view: HTMLElement, path: string, given: WidgetStart = { title: '', canAsk: false }): Promise<void> {
	let text: string;
	try {
		text = await fetchText(path, view);
	} catch (error) {
		text = `<p style="color: var(--muted)">${(error instanceof Error ? error.message : String(error)).replace(/[<&]/gu, '')}</p>`;
	}
	present(view, text, given);
}

/** By widget (its figure): what starts it, made `later`. */
const starts = new WeakMap<Element, () => void>();
/** By widget (its figure): what starts it again, as it is now (what it told of itself). */
const restarts = new WeakMap<Element, () => void>();

/**
 * The article's files changed (`assets/opt.log`, …): the widgets that are
 * one of them, or read one, start over with them as they are now.
 */
export function widgetFilesChanged(paths: string[]): void {
	const changed = new Set(paths);
	for (const view of document.querySelectorAll<HTMLElement>(VIEWS)) {
		// Not started yet (not near the screen): it reads them as they are when it starts.
		if (view.parentElement && starts.has(view.parentElement)) continue;
		const file = view.dataset.widgetFile;
		if (file && changed.has(file)) {
			if (view instanceof HTMLIFrameElement) reads.delete(view);
			void loadFile(view, file);
			continue;
		}
		if (!(view instanceof HTMLIFrameElement)) continue;
		const frame = view;
		if ([...(reads.get(frame) ?? [])].some((path) => changed.has(path))) {
			reads.delete(frame);
			// Setting it again, even as it was, loads the page again.
			show(frame, frame.srcdoc);
		}
	}
}

/** Starts a widget made `later` (its page loaded, its files read); one started already, nothing. */
export function startWidget(figure: Element): void {
	const start = starts.get(figure);
	starts.delete(figure);
	start?.();
}

/**
 * Gives a widget the size its edges were dragged to, without starting it over: `height` as tall as that whatever it
 * holds (null: as tall as what it holds), `width` in percent of the text's (null: all of it).
 */
export function sizeWidget(figure: HTMLElement, { height, width }: { height: number | null; width: number | null }, view = figure.querySelector<HTMLElement>(`:scope > :is(${VIEWS})`)): void {
	figure.style.width = width ? `${width}%` : '';
	if (!view || (view.dataset.fixed ?? '') === String(height ?? '')) return;
	if (height) view.dataset.fixed = String(height);
	else delete view.dataset.fixed;
	fixHeight(view);
	if (!(view instanceof HTMLIFrameElement)) return;
	if (!height) widgetApplied.delete(view);
	// Told whether it scrolls; it says how tall it is again.
	if (view.srcdoc) tellTheme(view);
}

/** A view as tall as it was dragged to (`data-fixed`), or as what it holds. */
function fixHeight(view: HTMLElement): void {
	const { fixed } = view.dataset;
	if (view instanceof HTMLIFrameElement) {
		if (fixed) {
			view.dataset.fills = '';
			fitWidget(view);
		} else delete view.dataset.fills;
	} else {
		view.style.height = fixed ? `${fixed}px` : '';
		view.style.overflow = fixed ? 'auto' : '';
	}
}

/**
 * A widget drawn as the blog draws it, from its source (or the file of the
 * article it is) and its fence's `title=`/`height=`. `later`: its room only, till `startWidget` (as it comes near the
 * screen: what it fetches, not before).
 */
export function createWidget(widget: { source: string } | { file: string }, meta = '', { later = false, expand = false } = {}): HTMLElement {
	const { title, height, fixedHeight, width } = widgetOptions(meta);
	const figure = document.createElement('figure');
	figure.className = 'note-widget';
	const name = title || t('交互模块');
	// In the page if nothing in it runs (a file of the article: known once read), else in a frame; its room till then.
	let view: HTMLElement = 'source' in widget && widgetIsStatic(widget.source) ? staticView(name) : frameView(name, height);
	if (view.classList.contains(STATIC_VIEW)) view.style.minHeight = `${height}px`;
	if ('file' in widget) view.dataset.widgetFile = widget.file;
	sizeWidget(figure, { height: fixedHeight || null, width: width || null }, view);
	figure.append(view);
	const start = () => {
		view = figure.querySelector<HTMLElement>(`:scope > :is(${VIEWS})`) ?? view;
		const given = startOf(figure, name);
		if (given.expand || expand) addExpand(figure, widget, name);
		if ('file' in widget) void loadFile(view, widget.file, given);
		else view = present(view, widget.source, given);
	};
	restarts.set(figure, start);
	if (later) starts.set(figure, start);
	else start();
	if (title) {
		const caption = document.createElement('figcaption');
		caption.textContent = title;
		figure.append(caption);
	}
	connectWidgets();
	return figure;
}

const EXPAND_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path fill="none" stroke-linecap="butt" stroke-linejoin="miter" d="M13.5 4.75h5.75v5.75M19.25 4.75l-6 6M10.5 19.25H4.75V13.5M4.75 19.25l6-6"/></svg>';

/** A button over a widget that shows it large (where it is narrow: the AI panel), once. */
function addExpand(figure: HTMLElement, widget: { source: string } | { file: string }, title: string): void {
	if (figure.querySelector(':scope > .note-widget-expand')) return;
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'note-widget-expand';
	button.title = t('放大');
	button.setAttribute('aria-label', t('放大'));
	button.innerHTML = EXPAND_ICON;
	button.addEventListener('click', () => expandWidget(figure, widget, title));
	figure.append(button);
}

/**
 * A widget shown large, over everything (as ChatGPT's full screen): the same widget, started as it is now (what it
 * told of itself), speaking for the one it was made from; closed, that one starts again as the large one left it.
 */
export function expandWidget(figure: HTMLElement, widget: { source: string } | { file: string }, title: string): HTMLDialogElement {
	const dialog = document.createElement('dialog');
	dialog.className = 'note-widget-dialog';
	const bar = document.createElement('div');
	bar.className = 'note-widget-dialog-bar';
	const name = document.createElement('span');
	name.textContent = title || t('交互模块');
	const close = document.createElement('button');
	close.type = 'button';
	close.className = 'note-widget-dialog-close';
	close.textContent = '×';
	close.title = t('关闭');
	close.setAttribute('aria-label', t('关闭'));
	close.addEventListener('click', () => dialog.close());
	bar.append(name, close);
	const view = frameView(title || t('交互模块'));
	view.dataset.fills = '';
	speaksFor.set(view, figure);
	dialog.append(bar, view);
	document.body.append(dialog);
	const given = startOf(figure, view.title);
	if ('file' in widget) void loadFile(view, widget.file, given);
	else present(view, widget.source, given);
	dialog.addEventListener('close', () => {
		dialog.remove();
		restarts.get(figure)?.();
	});
	dialog.addEventListener('click', (event) => {
		if (event.target === dialog) dialog.close();
	});
	connectWidgets();
	dialog.showModal();
	return dialog;
}
