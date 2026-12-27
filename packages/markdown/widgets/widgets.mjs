/**
 * Interactive widgets in an article: a ```widget fence holds a small HTML
 * page (markup, style, script) that runs in a sandboxed frame, on the blog
 * and in the RetainNote alike:
 *
 *     ```widget title="Morse 势能" height=320
 *     <input type="range" id="de"> <canvas id="plot"></canvas>
 *     <script> … </script>
 *     ```
 *
 * A bigger one is a file of the article, the fence naming it alone:
 *
 *     ```widget title="几何优化"
 *     @file ./assets/opt-progress.html
 *     ```
 *
 * The frame may run scripts and send forms but has no origin of its own
 * (WIDGET_SANDBOX), so a widget cannot reach the page around it. Nor does it
 * leave its page: a link to a place in it goes there, one to a web page or a
 * mail is opened by the page around (a new tab; the system's browser in the
 * app), a form is sent only to the widget's own handler (widgetLinkAction).
 * What gets past that (`location.href = …`) is told the page, which shows the
 * widget again.
 * The page tells it the theme and learns its height by messages; inside, a
 * widget has the notes' black-and-white tokens (`var(--ink)` …) and `note`:
 * `note.theme`, `note.onTheme(fn)`, `note.color('ink')`, and
 * `note.file('assets/opt.log')`, the text of a published file of the
 * article (in img/ or assets/), which the page fetches for it.
 *
 * In the RetainNote, as ChatGPT's and Claude's apps in a conversation, a widget
 * also speaks to the AI: `note.ask('…')` says something to it for the reader
 * (on a click: in a conversation it is said, in an article put in the AI's
 * input); `note.tell(value)` hands it what the widget is at now (the values
 * chosen), told it with what is said next; `note.state` is that value again
 * when the widget is drawn anew. `note.canAsk` (and `data-can-ask` on <html>)
 * says whether there is an AI to ask: on the blog there is none.
 */

import { articlePath } from '@blog/markdown/articles/article-references.mjs';
import { fenceOption, shownHeight, shownWidth } from '@blog/markdown/widgets/fence-size.mjs';
import { PUBLISHED_FOLDERS } from '@blog/markdown/articles/rules.mjs';

export const WIDGET_LANGUAGE = 'widget';

/** Messages between a widget and the page around it carry this. */
export const WIDGET_MESSAGE = 'note-widget';

/** What a widget's frame may do: run scripts, and forms (their submit event: a page of its own never sent to, see BRIDGE). */
export const WIDGET_SANDBOX = 'allow-scripts allow-forms';

/** How tall a widget is drawn before it says how tall it is (and without scripts). */
export const DEFAULT_WIDGET_HEIGHT = 240;

/**
 * `title="…"` and `height=…` from the fence (as tall as it is drawn till it says how tall it is); and the size its edges
 * were dragged to: `fixed-height=480` (that tall whatever it holds, which scrolls in it; 0: as tall as what it holds) and
 * `width=60%` of the text's (0: all of it).
 */
export function widgetOptions(meta) {
	const options = { title: '', height: DEFAULT_WIDGET_HEIGHT, fixedHeight: shownHeight(fenceOption(meta, 'fixed-height')), width: shownWidth(fenceOption(meta, 'width')) };
	for (const match of String(meta ?? '').matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))/g)) {
		const key = match[1].toLowerCase();
		const value = match[2] ?? match[3] ?? match[4];
		if (key === 'title') options.title = value;
		else if (key === 'height' && /^\d+$/.test(value)) options.height = Math.max(40, Math.min(2000, Number(value)));
	}
	return options;
}

// The frame's page, as the page around draws its text: its colors, its fonts (--font, and the font files the page has,
// sent it: widget-host.ts), its light or dark (as its frame's, widgets.css: else an iframe of the other is drawn opaque).
const STYLE = `
:root { color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { color-scheme: dark; } }
html, body { margin: 0; background: transparent; }
body {
	color: var(--ink);
	font: 15px/1.6 var(--font, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans SC', sans-serif);
	overflow-wrap: anywhere;
}
canvas, svg, img, video { max-width: 100%; }
input, button, select, textarea { font: inherit; color: inherit; accent-color: var(--ink); }
input[type='range'] { -webkit-appearance: none; appearance: none; height: 4px; border-radius: 999px; background: var(--line); }
input[type='range']::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18); cursor: pointer; }
input[type='range']::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18); cursor: pointer; }
input[type='range']::-moz-range-track { height: 4px; border-radius: 999px; background: var(--line); }
button, select {
	padding: 2px 10px; border: 1px solid var(--line); border-radius: 6px;
	background: var(--surface); cursor: pointer;
}
button:hover { background: var(--soft); }
:focus-visible { outline: 2px solid var(--muted); outline-offset: 2px; }
`;

/**
 * What a click on a link in a widget does, from its `href` as written. A widget's page is a srcdoc, which reads `#`,
 * `?x=1`, `page.html` against the address of the page around it (the RetainNote, a page of the blog), which would then
 * load in the frame: so no link takes the frame anywhere.
 *
 * - `fragment`: a place in the widget, `id` ('' for `#` and an empty href: nowhere);
 * - `open`: a web page or a mail (`url`, whole), opened by the page around, not in the frame;
 * - `pass`: left to the browser (a script; a file made in the widget, to download);
 * - `stay`: nothing (an address of the page around, or of a kind not opened).
 *
 * `base`: the address relative ones are read against (`document.baseURI`), `own` when it is the widget's own (its
 * <base href>, not the page around's); `download`: the link has `download`. Run in the frame as it is (BRIDGE): it
 * uses nothing from outside itself.
 *
 * @param {string | null | undefined} href
 * @param {{ base?: string | null; own?: boolean; download?: boolean }} [options]
 * @returns {{ type: 'fragment'; id: string } | { type: 'open'; url: string } | { type: 'pass' } | { type: 'stay' }}
 */
export function widgetLinkAction(href, { base = null, own = false, download = false } = {}) {
	// As an address is read: tabs and line breaks anywhere, spaces and controls at the ends, are not there.
	const written = String(href ?? '').replace(/[\t\n\r]/gu, '').replace(/^[\0- ]+|[\0- ]+$/gu, '');
	if (written === '' || written.startsWith('#')) {
		let id = written.slice(1);
		try {
			id = decodeURIComponent(id);
		} catch {
			// As written.
		}
		return { type: 'fragment', id };
	}
	const scheme = /^([a-z][a-z\d+.-]*):/iu.exec(written)?.[1].toLowerCase() ?? null;
	if (scheme === 'javascript' || (download && (scheme === 'blob' || scheme === 'data'))) return { type: 'pass' };
	let url = null;
	try {
		// Without a scheme, only `//host/…` is elsewhere (or anything, under the widget's own <base href>).
		if (scheme) url = new URL(written);
		else if (base && (own || written.startsWith('//'))) url = new URL(written, base);
	} catch {
		url = null;
	}
	return url && ['http:', 'https:', 'mailto:'].includes(url.protocol) ? { type: 'open', url: url.href } : { type: 'stay' };
}

// Runs in the frame: tells the page its height, takes the theme from it; what is asked of the AI, and told it.
const BRIDGE = `
(() => {
	const KIND = ${JSON.stringify(WIDGET_MESSAGE)};
	// What this page calls itself: the page around knows it by it as it leaves (no longer the frame's).
	const self = Math.random().toString(36).slice(2) + Date.now().toString(36);
	const LINES = 0;
	const root = document.documentElement;
	const listeners = [];
	const given = window.__noteGiven || {};
	delete window.__noteGiven;
	const note = {
		theme: given.theme === 'dark' || given.theme === 'light' ? given.theme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
		onTheme(listener) { listeners.push(listener); },
		color(name) { return getComputedStyle(root).getPropertyValue('--' + name).trim(); },
		canAsk: given.canAsk === true,
		state: given.state ?? null,
	};
	root.dataset.theme = note.theme;
	root.style.colorScheme = note.theme;
	if (note.canAsk) root.dataset.canAsk = '';
	window.note = note;
	// Said for the reader, on what they did (a click, a key): not by a widget on its own, nor over and over.
	let questions = 0;
	const asking = new Map();
	note.ask = (text) => new Promise((resolve) => {
		const said = String(text ?? '').trim();
		const activation = navigator.userActivation;
		if (!note.canAsk || !said || (activation && !activation.isActive)) return resolve(false);
		questions += 1;
		asking.set(questions, resolve);
		parent.postMessage({ kind: KIND, type: 'ask', id: questions, text: said }, '*');
	});
	note.tell = (value) => {
		const text = JSON.stringify(value ?? null);
		note.state = JSON.parse(text);
		parent.postMessage({ kind: KIND, type: 'state', text }, '*');
	};
	let asked = 0;
	const answers = new Map();
	const ask = (id, path) => parent.postMessage({ kind: KIND, type: 'file', id, path }, '*');
	note.file = (path) => new Promise((resolve, reject) => {
		asked += 1;
		answers.set(asked, { path: String(path), resolve, reject });
		ask(asked, String(path));
	});
	let sent = 0;
	let sentWidth = 0;
	// As tall as what it holds (the page around makes it so): no scrollbar of its own, even for a moment; one larger than
	// the page lets it be, or made to fill a room (shown large), scrolls. Measured on the body (its scroll size
	// includes what overflows the root, without the viewport floor the root's own scroll size has), and reported
	// with its natural width: the page scales a wider widget down to fit rather than cropping it.
	let fills = false;
	const tell = () => {
		const rect = root.getBoundingClientRect();
		const height = Math.ceil(Math.max(rect.height, document.body?.scrollHeight ?? 0));
		const width = Math.ceil(Math.max(rect.width, document.body?.scrollWidth ?? 0));
		root.style.overflowY = fills || height > 4000 ? '' : 'hidden';
		if (height === sent && width === sentWidth) return;
		sent = height;
		sentWidth = width;
		parent.postMessage({ kind: KIND, type: 'height', height, width }, '*');
	};
	addEventListener('message', (event) => {
		const data = event.data;
		if (event.source !== parent || !data || data.kind !== KIND) return;
		if (data.type === 'asked') {
			asking.get(data.id)?.(data.said === true);
			asking.delete(data.id);
			return;
		}
		if (data.type === 'file') {
			const answer = answers.get(data.id);
			answers.delete(data.id);
			if (answer) typeof data.text === 'string' ? answer.resolve(data.text) : answer.reject(new Error(data.error));
			return;
		}
		if (data.type === 'fonts') {
			// The page's own font files, for its text's font (--font): not fetched from here, which has no origin to.
			for (const face of data.faces ?? []) {
				try {
					document.fonts.add(new FontFace(face.family, face.data, face.descriptors));
				} catch {
					// A font it cannot read: the next in --font.
				}
			}
			return;
		}
		if (data.type !== 'theme') return;
		fills = data.fills === true;
		// The page's colors as they are now (its tokens, light or dark, as a plugin may have set them).
		for (const [name, value] of Object.entries(data.colors ?? {})) root.style.setProperty('--' + name, value);
		// The page may have come after what was said: say the height again, ask for the files again.
		sent = 0;
		sentWidth = 0;
		for (const [id, { path }] of answers) ask(id, path);
		if (data.theme !== note.theme) {
			note.theme = root.dataset.theme = root.style.colorScheme = data.theme;
			for (const listener of listeners) listener(note.theme);
		}
		tell();
	});
	// What goes wrong in it (a script's error, a promise not caught, a script or picture not loaded): told the page, the
	// line as the widget's own source counts it (the head put before it taken off).
	const failed = (message, line, missing) => {
		// A ResizeObserver loop notice is the browser's, not the widget's failure: not told.
		if (!missing && String(message ?? '').includes('ResizeObserver loop')) return;
		// A bare opaque Script error. (no file, no line: WebKit's face for a cross-origin error, the
		// ResizeObserver notice among them) says nothing actionable: not told.
		if (!missing && !line && /^script error\.?$/iu.test(String(message ?? '').trim())) return;
		parent.postMessage({ kind: KIND, type: 'error', message: String(message ?? '').slice(0, 500), line: line > LINES ? line - LINES : null, ...(missing ? { missing } : {}) }, '*');
	};
	addEventListener('error', (event) => {
		if (event.target !== window && event.target?.src) failed('', 0, String(event.target.src));
		else failed(event.error?.message ?? event.message, event.filename && !event.filename.startsWith('about:') ? 0 : event.lineno);
	}, true);
	addEventListener('unhandledrejection', (event) => failed(event.reason?.message ?? event.reason, 0));
	// Links and forms: the widget's page is not left (widgetLinkAction). The widget's own handlers first, which may do
	// what they want themselves (preventDefault, \`return false\`); what they leave, done here, last.
	const linkAction = ${widgetLinkAction};
	const XLINK = 'http://www.w3.org/1999/xlink';
	const lastly = (event, then) => {
		// Stopped short of the window by the widget: had by it, and not gone anywhere.
		for (const name of ['stopPropagation', 'stopImmediatePropagation']) {
			const own = event[name];
			event[name] = function () {
				event.preventDefault();
				return own.call(this);
			};
		}
		const last = (seen) => {
			if (seen !== event) return;
			removeEventListener(event.type, last);
			if (event.defaultPrevented) return;
			event.preventDefault();
			then();
		};
		// Added now, it comes after the widget's own (on the window too).
		addEventListener(event.type, last);
		setTimeout(() => removeEventListener(event.type, last));
	};
	addEventListener('click', (event) => {
		const link = event.composedPath().find((node) => node instanceof Element && (node.localName === 'a' || node.localName === 'area') && (node.hasAttribute('href') || node.hasAttributeNS(XLINK, 'href')));
		if (!link) return;
		const action = linkAction(link.getAttribute('href') ?? link.getAttributeNS(XLINK, 'href'), { base: document.baseURI, own: Boolean(document.querySelector('base[href]')), download: link.hasAttribute('download') });
		if (action.type === 'pass') return;
		lastly(event, () => {
			if (action.type === 'fragment') {
				const place = action.id && (document.getElementById(action.id) ?? document.getElementsByName(action.id)[0]);
				place?.scrollIntoView();
			} else if (action.type === 'open') {
				// As a page opens one: on what the reader did, not by a widget on its own.
				const activation = navigator.userActivation;
				if (!activation || activation.isActive) parent.postMessage({ kind: KIND, type: 'open', url: action.url }, '*');
			}
		});
	}, true);
	// A form is the widget's own (its submit handler, \`onsubmit\`): never sent to a page. One in a <dialog> closing it is left be.
	addEventListener('submit', (event) => {
		const method = event.submitter?.getAttribute('formmethod') ?? event.target.getAttribute?.('method');
		if (String(method).toLowerCase() !== 'dialog') lastly(event, () => {});
	}, true);
	// Sent without its event (form.submit()): nowhere, as before forms were let in.
	const send = HTMLFormElement.prototype.submit;
	HTMLFormElement.prototype.submit = function () {
		if (this.method === 'dialog') send.call(this);
	};
	// Leaving all the same (\`location.href = …\`, history): the page shows it again.
	addEventListener('pagehide', () => parent.postMessage({ kind: KIND, type: 'leaving', self }, '*'));
	// Escape not used by the widget: the page's (a widget shown large is closed by it).
	addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && !event.defaultPrevented) parent.postMessage({ kind: KIND, type: 'escape' }, '*');
	});
	new ResizeObserver(tell).observe(root);
	addEventListener('load', tell);
	parent.postMessage({ kind: KIND, type: 'ready', self }, '*');
})();
`;

/**
 * The page a widget's frame shows: its source, with the bridge and the page's colors (`colors`: --ink, --muted…, as
 * widget-host.ts reads them from the page, which the frame cannot) put in its head. `given`: whether there is an AI to
 * ask, and what the widget told of itself before (`note.canAsk`, `note.state`); the page's light or dark (`theme`), its
 * own from the start (`note.theme`, its color-scheme: as its frame's, else the frame is drawn opaque).
 */
export function widgetDocument(source, colors = {}, given = {}) {
	const tokens = Object.entries(colors).map(([name, value]) => `--${name}: ${value};`).join(' ');
	const theme = given.theme === 'dark' || given.theme === 'light' ? given.theme : undefined;
	const told = given.canAsk || given.state !== undefined || theme ? `<script>window.__noteGiven = ${JSON.stringify({ canAsk: given.canAsk === true, state: given.state ?? null, ...(theme && { theme }) }).replace(/</gu, '\\u003c')};</script>` : '';
	const made = `<meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>:root { ${tokens} }${STYLE}</style>${told}<script>${BRIDGE}</script>`;
	// How many lines the head adds before the widget's own (its errors' lines said as its source counts them).
	const head = made.replace('LINES = 0', `LINES = ${made.split('\n').length - 1}`);
	const text = String(source ?? '');
	// A whole page of its own: ours goes first in its head.
	if (/<head[\s>]/i.test(text)) return text.replace(/<head(\s[^>]*)?>/i, (tag) => tag + head);
	if (/<html[\s>]/i.test(text)) return text.replace(/<html(\s[^>]*)?>/i, (tag) => `${tag}<head>${head}</head>`);
	return `<!doctype html><html><head>${head}</head><body>${text}</body></html>`;
}

/**
 * Whether a widget is drawn in the page itself (a shadow root: staticWidgetShadow), not in a frame: one with nothing
 * that runs. Not one with a <script>, an `on…=` handler in a tag, a `javascript:` address in a tag (written plainly
 * or with entities: `j&#97;vascript&colon;`), nor what would show a page in it or change how its addresses are read (<iframe>,
 * <frame>, <object>, <embed>, <base>, <meta http-equiv>). A table, cards, a layout, <details>: in the page, its words
 * as the article's.
 *
 * @param {string | null | undefined} source
 */
export function widgetIsStatic(source) {
	const text = String(source ?? '');
	if (/<script[\s>/]/iu.test(text)) return false;
	// An attribute `on…=` in a tag.
	if (/<[a-z][^>]*?[\s/"']on[a-z]+\s*=/iu.test(text)) return false;
	// Its characters as an address reads them (`&#97;`, `&colon;`, tabs and line breaks between).
	const read = text
		.replace(/&#x([\da-f]+);?/giu, (_, code) => String.fromCodePoint(Math.min(Number.parseInt(code, 16), 0x10ffff)))
		.replace(/&#(\d+);?/gu, (_, code) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
		.replace(/&colon;/giu, ':')
		.replace(/&(?:tab|newline);/giu, '');
	// In a tag (an address); `JavaScript:` in its words is words.
	if (/<[a-z][^>]*j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/iu.test(read)) return false;
	if (/<(?:iframe|frame|frameset|object|embed|base|portal)[\s>/]/iu.test(text)) return false;
	return !/<meta\b[^>]*http-equiv/iu.test(text);
}

/** What stands for a widget's <body> in its shadow root (its <html> and :root are the shadow's host). */
export const STATIC_BODY = 'note-widget-body';

/** Where a compound selector that started at `at` ends: at a space, a combinator, a comma or a ")" of its own depth. */
function compoundEnd(selector, at) {
	let depth = 0;
	let index = at;
	while (index < selector.length) {
		const char = selector[index];
		if (char === '"' || char === "'") {
			const close = selector.indexOf(char, index + 1);
			index = close < 0 ? selector.length : close + 1;
			continue;
		}
		if (char === '(' || char === '[') depth += 1;
		else if (char === ')' || char === ']') {
			if (depth === 0) break;
			depth -= 1;
		} else if (depth === 0 && /[\s>+~,]/u.test(char)) break;
		index += 1;
	}
	return index;
}

/**
 * A selector of a widget's page as its shadow root reads it: `html` and `:root` the shadow's host (`html.dark` →
 * `:host(.dark)`, `:root::before` → `:host::before`), `body` what stands for it (`.note-widget-body`); the rest as it is.
 *
 * @param {string} selector
 */
export function scopeWidgetSelector(selector) {
	let out = '';
	let index = 0;
	// Where a compound begins: a type selector there is one.
	let begins = true;
	while (index < selector.length) {
		const char = selector[index];
		if (begins) {
			const match = /^(?:(html|body)|(:root))(?![\w-])/iu.exec(selector.slice(index));
			if (match) {
				const from = index + match[0].length;
				index = compoundEnd(selector, from);
				const rest = selector.slice(from, index);
				if (match[1]?.toLowerCase() === 'body') out += `.${STATIC_BODY}${rest}`;
				else {
					const element = rest.indexOf('::');
					const compound = element < 0 ? rest : rest.slice(0, element);
					out += (compound ? `:host(${compound})` : ':host') + (element < 0 ? '' : rest.slice(element));
				}
				begins = false;
				continue;
			}
		}
		if (char === '/' && selector[index + 1] === '*') {
			const close = selector.indexOf('*/', index + 2);
			const end = close < 0 ? selector.length : close + 2;
			out += selector.slice(index, end);
			index = end;
			continue;
		}
		if (char === '"' || char === "'" || char === '[') {
			const close = char === '[' ? compoundEnd(selector, index + 1) : selector.indexOf(char, index + 1);
			const end = close < 0 ? selector.length : close + 1;
			out += selector.slice(index, end);
			index = end;
			begins = false;
			continue;
		}
		out += char;
		index += 1;
		begins = /[\s>+~(,]/u.test(char);
	}
	return out;
}

/** Where what begins at `at` (a string, a comment, a block) ends: past its `}` (`at` just past its `{`). */
function blockEnd(css, at) {
	let depth = 1;
	let index = at;
	while (index < css.length && depth > 0) {
		const char = css[index];
		if (char === '/' && css[index + 1] === '*') {
			const close = css.indexOf('*/', index + 2);
			index = close < 0 ? css.length : close + 2;
			continue;
		}
		if (char === '"' || char === "'") {
			const close = css.indexOf(char, index + 1);
			index = close < 0 ? css.length : close + 1;
			continue;
		}
		if (char === '{') depth += 1;
		else if (char === '}') depth -= 1;
		index += 1;
	}
	return index;
}

/** At-rules holding rules (their selectors read anew); the others' blocks are kept as they are (@keyframes, @font-face…). */
const GROUP_RULES = /^@(?:media|supports|container|layer|scope|document|-moz-document|starting-style)\b/iu;

/**
 * A widget's stylesheet as its shadow root reads it: each rule's selectors (in @media, @supports… too) through
 * scopeWidgetSelector; declarations, comments and the other at-rules as they are.
 *
 * @param {string | null | undefined} css
 */
export function scopeWidgetCss(css) {
	const text = String(css ?? '');
	let out = '';
	let index = 0;
	let prelude = '';
	while (index < text.length) {
		const char = text[index];
		if (char === '/' && text[index + 1] === '*') {
			const close = text.indexOf('*/', index + 2);
			const end = close < 0 ? text.length : close + 2;
			prelude += text.slice(index, end);
			index = end;
			continue;
		}
		if (char === '"' || char === "'") {
			const close = text.indexOf(char, index + 1);
			const end = close < 0 ? text.length : close + 1;
			prelude += text.slice(index, end);
			index = end;
			continue;
		}
		if (char === ';' || char === '}') {
			// A statement (@import, @charset), or the end of a group: as it is.
			out += prelude + char;
			prelude = '';
			index += 1;
			continue;
		}
		if (char === '{') {
			const head = prelude.trim();
			if (head.startsWith('@')) {
				out += prelude + char;
				prelude = '';
				index += 1;
				if (!GROUP_RULES.test(head)) {
					const end = blockEnd(text, index);
					out += text.slice(index, end);
					index = end;
				}
				// A group's rules are read on: its `}` closes it.
				continue;
			}
			out += scopeWidgetSelector(prelude) + char;
			prelude = '';
			const end = blockEnd(text, index + 1);
			out += text.slice(index + 1, end);
			index = end;
			continue;
		}
		prelude += char;
		index += 1;
	}
	return out + prelude;
}

// A widget in the page: its words as the article's (its font and color passed down from it), the notes' tokens as in
// a frame (`var(--ink)` …), the frame's look of its controls; a background only if it sets one.
const STATIC_STYLE = `
:host {
	display: block;
	--ink: rgb(var(--gray-dark, 55, 53, 47)); --muted: rgb(var(--gray, 120, 119, 116)); --line: rgb(var(--gray-light, 225, 224, 221)); --soft: var(--surface-soft);
	white-space: normal; text-align: start; text-indent: 0; overflow-wrap: anywhere;
	color-scheme: light;
}
/* Its controls light or dark as the page's theme (widget-host.ts sets data-theme), not as the system's. */
:host([data-theme='dark']) { color-scheme: dark; }
.${STATIC_BODY} { display: flow-root; }
canvas, svg, img, video { max-width: 100%; }
a { color: inherit; text-underline-offset: 2px; }
input, button, select, textarea { font: inherit; color: inherit; accent-color: var(--ink); }
input[type='range'] { -webkit-appearance: none; appearance: none; height: 4px; border-radius: 999px; background: var(--line); }
input[type='range']::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18); cursor: pointer; }
input[type='range']::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18); cursor: pointer; }
input[type='range']::-moz-range-track { height: 4px; border-radius: 999px; background: var(--line); }
button, select {
	padding: 2px 10px; border: 1px solid var(--line); border-radius: 6px;
	background: var(--surface); cursor: pointer;
}
button:hover { background: var(--soft); }
:focus-visible { outline: 2px solid var(--muted); outline-offset: 2px; }
`;

/** An attribute's value in a tag's attributes as written (`class="a b"`, `style='…'`, `class=a`); '' if it has none. */
function attributeOf(attributes, name) {
	const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'iu').exec(attributes);
	return match ? (match[1] ?? match[2] ?? match[3]) : '';
}

/**
 * What a widget with nothing that runs (widgetIsStatic) puts in its shadow root: the shadow's own style, the
 * widget's (from its <head> and its body, each through scopeWidgetCss; its stylesheets linked), and its body in what
 * stands for <body> (its class and style kept). A whole page (<html><head>…) gives its head's styles and its body; its
 * <title>, <meta> are left out. Its addresses are read as in a frame: against the page's.
 *
 * @param {string | null | undefined} source
 */
export function staticWidgetShadow(source) {
	let text = String(source ?? '');
	let head = '';
	let bodyAttributes = '';
	if (/<(?:html|head|body)[\s>]/iu.test(text)) {
		head = /<head(?:\s[^>]*)?>([\s\S]*?)<\/head>/iu.exec(text)?.[1] ?? '';
		const body = /<body(\s[^>]*)?>([\s\S]*?)(?:<\/body>|$)/iu.exec(text);
		bodyAttributes = body?.[1] ?? '';
		text = body ? body[2] : text.replace(/<head(?:\s[^>]*)?>[\s\S]*?<\/head>/iu, '');
		text = text.replace(/<!doctype[^>]*>|<\/?html(?:\s[^>]*)?>/giu, '');
	}
	const scoped = (part) => part.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/giu, (_, open, css, close) => open + scopeWidgetCss(css) + close);
	const styles = [...head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>|<link\b[^>]*>/giu)]
		.map((match) => match[0])
		.filter((tag) => !/^<link/iu.test(tag) || /\brel\s*=\s*["']?stylesheet/iu.test(tag));
	const body = scoped(text).replace(/<meta\b[^>]*>|<title\b[^>]*>[\s\S]*?<\/title>/giu, '');
	const classes = [STATIC_BODY, attributeOf(bodyAttributes, 'class')].filter(Boolean).join(' ');
	const style = attributeOf(bodyAttributes, 'style');
	const quoted = (value) => value.replace(/&/gu, '&amp;').replace(/"/gu, '&quot;');
	return `<style>${STATIC_STYLE}</style>${scoped(styles.join(''))}<div class="${quoted(classes)}"${style ? ` style="${quoted(style)}"` : ''}>${body}</div>`;
}

/**
 * Scripts a widget loads from elsewhere without naming a version: they can
 * change, or go, under it. `…/plotly.js@2.35.2/…`, `…/3.1.0/…`, `?v=2` are versions.
 */
export function unpinnedScripts(source) {
	const urls = [];
	for (const match of String(source ?? '').matchAll(/<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
		const url = match[1] ?? match[2] ?? match[3];
		if (!/^(?:https?:)?\/\//i.test(url)) continue;
		if (/@v?\d+(?:\.\d+)*(?:[/?#]|$)|\/v?\d+\.\d+(?:\.\d+)*\/|[?&]v(?:er(?:sion)?)?=/i.test(url)) continue;
		urls.push(url);
	}
	return urls;
}

/** `assets/opt.log` for `./assets/opt.log` or `assets/opt.log`, when it is published with the article; null otherwise. */
export function publicArticlePath(written) {
	const path = articlePath(String(written ?? ''));
	const [root, ...rest] = path?.split('/') ?? [];
	return path && PUBLISHED_FOLDERS.includes(root) && rest.length ? path : null;
}

/** The file a widget is, when its fence holds only `@file ./assets/….html`; null for a widget written in place. */
export function widgetFile(source) {
	const match = /^\s*@file[ \t]+(\S+)\s*$/u.exec(String(source ?? ''));
	return match ? articlePath(match[1]) : null;
}

/** The files a widget's script reads by name: `note.file('assets/opt.log')`. */
export function widgetReads(source) {
	return [...String(source ?? '').matchAll(/note\.file\(\s*(['"`])([^'"`]+)\1\s*\)/gu)].map((match) => match[2]);
}
