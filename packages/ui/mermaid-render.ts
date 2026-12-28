import type { MermaidConfig } from 'mermaid';

/**
 * Mermaid diagrams drawn as pictures, in an AI's answer (MermaidBlock in src/retainnote/ai/drawings/Drawings.tsx) and
 * in the articles, in the editor, a shared page and on the blog (plugins/mermaid): Mermaid loaded the first time one is drawn (never as the RetainNote starts: it is large), at its strict security level (labels sanitized, no
 * click handlers), its colours the RetainNote's own (light or dark, the ground it is drawn on), one diagram at a time
 * (its configuration is global), each drawn once for its words and colours (a bounded cache: a conversation opened
 * again shows them at once). The picture is an `<img>` of the SVG, so nothing in it runs.
 */

// From Kettu: src/renderer/src/features/session/markdown/mermaid-render.ts (adapted: RetainNote's tokens, mermaid
// itself instead of @streamdown/mermaid, a plain colour parser instead of Kettu's css-color resolver).

export type MermaidPicture = {
	url: string;
	width: number;
	/** The SVG on its ground (for a saved file, a viewer not on the answer's ground). */
	xml: string;
};

/** `line`: where Mermaid stopped, counted in the text as it read it (plugins/mermaid/mermaid.mjs: `sourceLine`). */
export type MermaidRenderResult = MermaidPicture | { error: string; line?: number };

/** Mermaid's ids for what it draws: the temporary `d${id}` holder it puts in the page, removed after. */
export const MERMAID_RENDER_ID_PREFIX = 'retainnote-mermaid-';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Changes when the configuration below does, so no cached picture of another is shown. */
const RENDER_CONFIG_VERSION = 'v2|strict|base|htmlLabels:false|padding:14';
const IDLE_TIMEOUT_MS = 120;
const CACHE_LIMITS = { maxEntries: 64, maxBytes: 8 * 1024 * 1024 };

/** The page's system faces, not Inter: Mermaid measures its labels in the page, the picture draws them in an `<img>`, which has only the system's. */
export const DIAGRAM_FONT = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Segoe UI', sans-serif";

/** A colour as `[r, g, b, a]`: `#rgb`, `#rrggbb`, `rgb()`/`rgba()`, or design.css's bare `55, 53, 47`; null for others. */
export function parseColor(value: string): [number, number, number, number] | null {
	const raw = value.trim().toLowerCase();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/u.exec(raw);
	if (hex) {
		const digits = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c) : [0, 2, 4].map((at) => hex[1]!.slice(at, at + 2));
		const [r = 0, g = 0, b = 0] = digits.map((pair) => parseInt(pair, 16));
		return [r, g, b, 1];
	}
	const inner = /^rgba?\((.*)\)$/u.exec(raw)?.[1] ?? (/^\d/u.test(raw) ? raw : null);
	if (inner === null) return null;
	const parts = inner.split(/[\s,/]+/u).filter(Boolean).map(Number);
	if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return null;
	const alpha = parts[3] === undefined || !Number.isFinite(parts[3]) ? 1 : parts[3];
	return [parts[0]!, parts[1]!, parts[2]!, alpha];
}

const hexOf = ([r, g, b]: number[]) => `#${[r, g, b].map((part) => Math.round(Math.min(255, Math.max(0, part!))).toString(16).padStart(2, '0')).join('')}`;

/** `color` laid over `ground` (both opaque after), `#rrggbb`; `weight`: how much of `color` (its own alpha by default). */
export function mixColor(color: string, ground: string, weight?: number): string | null {
	const top = parseColor(color);
	const under = parseColor(ground);
	if (!top || !under) return null;
	const amount = weight ?? top[3];
	return hexOf([0, 1, 2].map((at) => top[at]! * amount + under[at]! * (1 - amount)));
}

/** What the diagram's colours are made of, as design.css names them (read off the page: `readTokens`). */
export type DiagramTokens = { ground: string; raised: string; ink: string; quiet: string; dark: boolean };

/**
 * Mermaid's `base` theme's variables from the RetainNote's colours, each `#rrggbb` (Mermaid works out its shades with
 * `khroma`, which reads no `var()`, `color-mix()` or bare triplets): its boxes a little off the ground, edged and
 * written in the text's ink, its lines quieter.
 */
export function mermaidVariables(tokens: DiagramTokens): Record<string, string> {
	const ground = mixColor(tokens.ground, '#ffffff') ?? (tokens.dark ? '#191919' : '#ffffff');
	const on = (color: string, weight?: number) => mixColor(color, ground, weight) ?? ground;
	const ink = on(tokens.ink);
	const quiet = on(tokens.quiet);
	const node = on(tokens.ink, tokens.dark ? 0.07 : 0.045);
	const cluster = on(tokens.ink, tokens.dark ? 0.035 : 0.02);
	const edge = on(tokens.ink, tokens.dark ? 0.32 : 0.26);
	const note = on(tokens.raised);
	return {
		background: ground,
		mainBkg: node,
		primaryColor: node,
		secondaryColor: on(tokens.ink, tokens.dark ? 0.11 : 0.075),
		tertiaryColor: cluster,
		primaryBorderColor: edge,
		secondaryBorderColor: edge,
		tertiaryBorderColor: edge,
		nodeBorder: edge,
		clusterBkg: cluster,
		clusterBorder: edge,
		primaryTextColor: ink,
		secondaryTextColor: ink,
		tertiaryTextColor: ink,
		textColor: ink,
		titleColor: ink,
		nodeTextColor: ink,
		edgeLabelBackground: ground,
		lineColor: quiet,
		noteBkgColor: note,
		noteTextColor: ink,
		noteBorderColor: edge,
		// Flat, as the RetainNote's cards: no shadow under the boxes.
		dropShadow: 'none',
		darkMode: tokens.dark ? 'true' : 'false',
		fontFamily: DIAGRAM_FONT,
		fontSize: '13px',
	};
}

/** The colours where `at` is (its answer's ground: the side panel's, a floating one's), from design.css. */
export function readTokens(at: Element | null): DiagramTokens {
	const style = getComputedStyle(at ?? document.documentElement);
	const token = (name: string) => style.getPropertyValue(name).trim();
	return {
		ground: token('--ai-log-bg') || token('--surface') || '#ffffff',
		raised: token('--surface-raised') || token('--surface'),
		ink: token('--gray-dark') || '55, 53, 47',
		quiet: token('--gray') || '120, 119, 116',
		dark: document.documentElement.dataset.theme === 'dark',
	};
}

/** A signature of the configuration and its colours: another theme or ground draws anew. */
export function mermaidThemeKey(variables: Record<string, string>): string {
	return `${RENDER_CONFIG_VERSION}|${Object.keys(variables).sort().map((key) => `${key}=${variables[key]}`).join('|')}`;
}

export const mermaidCacheKey = (code: string, themeKey: string): string => `${themeKey}\0${code}`;

export function buildMermaidConfig(variables: Record<string, string>): MermaidConfig {
	const { darkMode, ...colours } = variables;
	return {
		startOnLoad: false,
		// Labels sanitized, no click handlers, no HTML in labels.
		securityLevel: 'strict',
		theme: 'base',
		darkMode: darkMode === 'true',
		themeVariables: colours,
		fontFamily: DIAGRAM_FONT,
		// A diagram that does not parse is told as an error here, not drawn by Mermaid into the page.
		suppressErrorRendering: true,
		// Labels as SVG text: an `<img>` draws no HTML in a `foreignObject` as the page does.
		htmlLabels: false,
		flowchart: { htmlLabels: false, padding: 14 },
		// The line under an edge's words hidden by their ground; a sequence's boxes flat as the others.
		themeCSS: '.edgeLabel rect { opacity: 1 !important; } .actor { filter: none !important; } .node rect, .node polygon { rx: 6px; ry: 6px; } .cluster rect { rx: 8px; ry: 8px; }',
	};
}

/**
 * What Mermaid drew as a picture: an `<img>` runs none of the SVG's scripts and loads nothing it names. Mermaid sizes
 * its SVG to its holder; the picture takes the size of its view box. `xml` is the same on a page of `background`.
 */
export function pictureOf(svg: string, background: string): MermaidRenderResult {
	// A label with a line break is HTML in the SVG, its bare `<br>` an error to XML: read as HTML, written as XML.
	const root = new DOMParser().parseFromString(svg, 'text/html').body.querySelector('svg');
	if (!root) return { error: 'The output holds no SVG.' };
	const [x = 0, y = 0, width, height] = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/u).map(Number);
	if (!width || !height) return { error: 'The SVG has no usable view box.' };
	root.setAttribute('width', String(width));
	root.setAttribute('height', String(height));
	root.removeAttribute('style');
	const shown = new XMLSerializer().serializeToString(root);
	const page = root.ownerDocument.createElementNS(SVG_NS, 'rect');
	for (const [name, value] of Object.entries({ x, y, width, height, fill: background })) page.setAttribute(name, String(value));
	// The diagram's own styles may name `rect`.
	page.setAttribute('style', `fill: ${background}`);
	root.prepend(page);
	return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shown)}`, width, xml: new XMLSerializer().serializeToString(root) };
}

export type MermaidCacheLimits = { maxEntries: number; maxBytes: number };

/** About how many bytes a picture takes (UTF-16). */
export const pictureBytes = (picture: MermaidPicture): number => (picture.url.length + picture.xml.length) * 2;

/** The pictures drawn, the least lately used let go first past so many or so many bytes. */
export class MermaidPictureCache {
	readonly #entries = new Map<string, { picture: MermaidPicture; bytes: number }>();
	readonly #limits: () => MermaidCacheLimits;
	#bytes = 0;

	constructor(limits: () => MermaidCacheLimits = () => CACHE_LIMITS) {
		this.#limits = limits;
	}

	get size(): number {
		return this.#entries.size;
	}

	get bytes(): number {
		return this.#bytes;
	}

	get(key: string): MermaidPicture | undefined {
		const entry = this.#entries.get(key);
		if (!entry) return undefined;
		this.#entries.delete(key);
		this.#entries.set(key, entry);
		return entry.picture;
	}

	set(key: string, picture: MermaidPicture): boolean {
		const { maxEntries, maxBytes } = this.#limits();
		const bytes = pictureBytes(picture);
		if (maxEntries <= 0 || bytes > maxBytes) return false;
		this.delete(key);
		this.#entries.set(key, { picture, bytes });
		this.#bytes += bytes;
		while (this.#entries.size > maxEntries || this.#bytes > maxBytes) {
			const oldest = this.#entries.keys().next().value;
			if (oldest === undefined) break;
			this.delete(oldest);
		}
		return true;
	}

	delete(key: string): boolean {
		const entry = this.#entries.get(key);
		if (!entry) return false;
		this.#entries.delete(key);
		this.#bytes -= entry.bytes;
		return true;
	}

	clear(): void {
		this.#entries.clear();
		this.#bytes = 0;
	}
}

export type MermaidRenderRequest = { code: string; themeKey: string; variables: Record<string, string> };
export type MermaidRenderHandle = { promise: Promise<MermaidRenderResult>; cancel(): void };

export type MermaidRendererDeps = {
	renderSvg(id: string, code: string, variables: Record<string, string>, themeKey: string): Promise<{ svg: string }>;
	toPicture?(svg: string, background: string): MermaidRenderResult;
	schedule?(run: () => void): () => void;
	limits?(): MermaidCacheLimits;
	cleanup?(renderId: string): void;
};

type Job = {
	key: string;
	code: string;
	themeKey: string;
	variables: Record<string, string>;
	subscribers: number;
	started: boolean;
	cancelled: boolean;
	promise: Promise<MermaidRenderResult>;
	resolve(result: MermaidRenderResult): void;
};

/** What went wrong, and on which line: where the token it stopped at began (its own message says where that one ended). */
export function failure(error: unknown): { error: string; line?: number } {
	const said = error instanceof Error ? error.message : String(error);
	const from = (error as { hash?: { loc?: { first_line?: unknown } } } | null)?.hash?.loc?.first_line;
	const line = Number(from ?? /\bon line (\d+)/iu.exec(said)?.[1]);
	return line > 0 ? { error: said, line } : { error: said };
}

const CANCELLED: MermaidRenderResult = { error: 'Cancelled' };

/** After the next frame (what was opened painted first), when the page is idle, or soon after. */
function whenIdle(run: () => void): () => void {
	let cancelled = false;
	let cancelIdle: (() => void) | null = null;
	const idle = () => {
		if (cancelled) return;
		if (typeof requestIdleCallback === 'function') {
			const id = requestIdleCallback(() => !cancelled && run(), { timeout: IDLE_TIMEOUT_MS });
			cancelIdle = () => cancelIdleCallback(id);
		} else {
			const timer = setTimeout(() => !cancelled && run(), 0);
			cancelIdle = () => clearTimeout(timer);
		}
	};
	const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(idle) : null;
	const timer = frame === null ? setTimeout(idle, 0) : null;
	return () => {
		cancelled = true;
		if (frame !== null) cancelAnimationFrame(frame);
		if (timer !== null) clearTimeout(timer);
		cancelIdle?.();
	};
}

function removeLeftovers(renderId: string): void {
	if (typeof document === 'undefined') return;
	document.getElementById(`d${renderId}`)?.remove();
	document.getElementById(renderId)?.remove();
}

/**
 * Diagrams drawn one at a time (Mermaid's configuration is global), each the same diagram asked for twice drawn once,
 * one no longer wanted before it began not drawn, those drawn kept (`cache`).
 */
export function createMermaidRenderer(deps: MermaidRendererDeps) {
	const cache = new MermaidPictureCache(deps.limits);
	const toPicture = deps.toPicture ?? pictureOf;
	const schedule = deps.schedule ?? whenIdle;
	const cleanup = deps.cleanup ?? removeLeftovers;
	const inFlight = new Map<string, Job>();
	const queue: Job[] = [];
	let running = false;
	let scheduled: (() => void) | null = null;
	let lastId = 0;

	function drainSoon(): void {
		if (running || scheduled || queue.length === 0) return;
		scheduled = schedule(() => {
			scheduled = null;
			void drain();
		});
	}

	async function drain(): Promise<void> {
		if (running) return;
		const job = queue.shift();
		if (!job) return;
		if (job.cancelled) return drainSoon();
		running = true;
		job.started = true;
		const renderId = `${MERMAID_RENDER_ID_PREFIX}${++lastId}`;
		let result: MermaidRenderResult;
		try {
			const { svg } = await deps.renderSvg(renderId, job.code, job.variables, job.themeKey);
			result = toPicture(svg, job.variables.background ?? '');
			if (!('error' in result)) cache.set(job.key, result);
		} catch (error) {
			result = failure(error);
		} finally {
			cleanup(renderId);
			if (inFlight.get(job.key) === job) inFlight.delete(job.key);
			running = false;
		}
		job.resolve(result);
		drainSoon();
	}

	function request({ code, themeKey, variables }: MermaidRenderRequest): MermaidRenderHandle {
		const key = mermaidCacheKey(code, themeKey);
		const cached = cache.get(key);
		if (cached) return { promise: Promise.resolve(cached), cancel: () => {} };
		let job = inFlight.get(key);
		if (!job) {
			let resolve!: (result: MermaidRenderResult) => void;
			const promise = new Promise<MermaidRenderResult>((done) => {
				resolve = done;
			});
			job = { key, code, themeKey, variables, subscribers: 0, started: false, cancelled: false, promise, resolve };
			inFlight.set(key, job);
			queue.push(job);
			drainSoon();
		}
		job.subscribers += 1;
		const wanted = job;
		let active = true;
		return {
			promise: wanted.promise,
			cancel: () => {
				if (!active) return;
				active = false;
				wanted.subscribers -= 1;
				if (wanted.subscribers > 0 || wanted.started || wanted.cancelled) return;
				wanted.cancelled = true;
				if (inFlight.get(key) === wanted) inFlight.delete(key);
				const at = queue.indexOf(wanted);
				if (at >= 0) queue.splice(at, 1);
				if (queue.length === 0 && scheduled) {
					scheduled();
					scheduled = null;
				}
				wanted.resolve(CANCELLED);
			},
		};
	}

	return {
		getCached: (code: string, themeKey: string) => cache.get(mermaidCacheKey(code, themeKey)),
		request,
		cache,
		inFlightCount: () => inFlight.size,
		queueLength: () => queue.length,
	};
}

/** Mermaid itself, loaded the first time a diagram is drawn. */
let loaded: Promise<typeof import('mermaid').default> | null = null;
let configured: string | null = null;

const renderer = createMermaidRenderer({
	async renderSvg(id, code, variables, themeKey) {
		loaded ??= import('mermaid').then((module) => module.default).catch((error) => {
			// Not there this time (a connection gone): asked for again with the next one.
			loaded = null;
			throw error;
		});
		const mermaid = await loaded;
		if (configured !== themeKey) {
			mermaid.initialize(buildMermaidConfig(variables));
			configured = themeKey;
		}
		return mermaid.render(id, code);
	},
});

export const getCachedMermaidPicture = (code: string, themeKey: string): MermaidPicture | undefined => renderer.getCached(code, themeKey);
export const requestMermaidPicture = (request: MermaidRenderRequest): MermaidRenderHandle => renderer.request(request);
