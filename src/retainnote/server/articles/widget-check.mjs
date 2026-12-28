import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseArticle } from '@blog/markdown/syntax.mjs';
import { t } from '@blog/i18n/index.mjs';
import { resolveInside } from '../../../articles/bundle-paths.mjs';
import { launchHeadless } from '../system/headless-browser.mjs';
// The widget's own page and bridge, as the editor and the blog run it (the widget plugin's too).
import { publicArticlePath, WIDGET_LANGUAGE, WIDGET_MESSAGE, WIDGET_SANDBOX, widgetDocument, widgetFile, widgetOptions } from '@blog/markdown/widgets/widgets.mjs';

/**
 * An article's widgets run for an AI, which cannot see them: each in a headless browser, as the article shows it
 * (its page, its bridge, the files it reads from the article), and what came of it told: what went wrong (with the
 * line), how tall it drew, what it says, whether its canvases were drawn on, and a picture of it to look at.
 */

/** How wide a widget is drawn: about the article's column. */
const WIDTH = 720;
/** How long a widget is given to draw after it loads (scripts from the web, a first frame). */
const SETTLE = 1500;
/** How long a widget is waited for at most. */
const LOAD_WAIT = 15_000;
/** How long a step is given to draw after it is done (an animation's first frames), unless it says how long to wait. */
const STEP_SETTLE = 400;
/** How long what a step acts on is looked for. */
const STEP_WAIT = 3000;
/** The most steps a run takes, and the longest a step may wait. */
const STEPS_MAX = 30;
const WAIT_MAX = 10_000;
/** What a step does: one of these. */
const STEP_KINDS = ['click', 'set', 'check', 'uncheck', 'press', 'wait'];

/** The article's colors (light), as the page gives a widget its tokens. */
const COLORS = { ink: 'rgb(55, 53, 47)', muted: 'rgb(120, 119, 116)', line: 'rgb(225, 224, 221)', soft: 'rgb(247, 246, 243)', surface: '#fff', danger: 'rgb(196, 50, 28)' };

class WidgetCheckError extends Error {
	constructor(message) {
		super(message);
		this.statusCode = 400;
	}
}

/** The widgets of an article's Markdown, in order, wherever they are (in columns, in lists): line, options, source. */
export function widgetsIn(source) {
	const found = [];
	const visit = (node) => {
		if (node.type === 'code' && (node.lang ?? '').toLowerCase() === WIDGET_LANGUAGE) {
			found.push({ line: node.position?.start.line ?? 0, ...widgetOptions(node.meta), source: node.value ?? '' });
		}
		for (const child of node.children ?? []) visit(child);
	};
	visit(parseArticle(source));
	return found;
}

/**
 * The steps asked, checked before anything runs: each one thing to do (STEP_KINDS), what it acts on a selector of the
 * widget's page (CSS, or Playwright's `text=下一步`, `>> nth=2`). Wrong: an error saying which and why.
 * @returns {Array<Record<string, any>>}
 */
export function stepsOf(steps) {
	if (!Array.isArray(steps)) throw new WidgetCheckError(t('steps 要是一个列表'));
	if (steps.length > STEPS_MAX) throw new WidgetCheckError(t('一次最多 {count} 步', { count: STEPS_MAX }));
	return steps.map((step, index) => {
		const kinds = step && typeof step === 'object' ? STEP_KINDS.filter((kind) => kind in step) : [];
		if (kinds.length !== 1) throw new WidgetCheckError(t('第 {index} 步要有且只有 {kinds} 中的一个', { index: index + 1, kinds: STEP_KINDS.join('、') }));
		const [kind] = kinds;
		const target = step[kind];
		if (kind === 'wait') {
			if (!Number.isFinite(target) || target < 0 || target > WAIT_MAX) throw new WidgetCheckError(t('第 {index} 步：wait 是 0 到 {max} 毫秒', { index: index + 1, max: WAIT_MAX }));
			return { kind, ms: target };
		}
		if (kind === 'press') {
			if (typeof target !== 'string' || !target.trim()) throw new WidgetCheckError(t('第 {index} 步：press 要一个键，比如 ArrowRight', { index: index + 1 }));
			if (step.on !== undefined && (typeof step.on !== 'string' || !step.on.trim())) throw new WidgetCheckError(t('第 {index} 步：on 要一个选择器', { index: index + 1 }));
			return { kind, key: target, ...(step.on ? { on: step.on } : {}) };
		}
		if (typeof target !== 'string' || !target.trim()) throw new WidgetCheckError(t('第 {index} 步：{kind} 要一个选择器', { index: index + 1, kind }));
		if (kind === 'set') {
			if (!['string', 'number', 'boolean'].includes(typeof step.value)) throw new WidgetCheckError(t('第 {index} 步：set 还要 value（设成什么）', { index: index + 1 }));
			return { kind, on: target, value: String(step.value) };
		}
		return { kind, on: target };
	});
}

/** A step as said back with what came of it. */
function stepSaid(step) {
	if (step.kind === 'wait') return `wait ${step.ms}`;
	if (step.kind === 'press') return `press ${step.key}${step.on ? ` on ${step.on}` : ''}`;
	if (step.kind === 'set') return `set ${step.on} = ${step.value}`;
	return `${step.kind} ${step.on}`;
}

/** A step done in the widget's frame, as the author would: clicked, a value set (a slider, a field, a choice), ticked, a key, a wait. */
async function doStep(page, frame, step) {
	if (step.kind === 'wait') return page.waitForTimeout(step.ms);
	if (step.kind === 'press') return step.on ? frame.locator(step.on).first().press(step.key, { timeout: STEP_WAIT }) : page.keyboard.press(step.key);
	const target = frame.locator(step.on).first();
	if (step.kind === 'click') return target.click({ timeout: STEP_WAIT });
	if (step.kind === 'check' || step.kind === 'uncheck') return target.setChecked(step.kind === 'check', { timeout: STEP_WAIT });
	// A value set as typing or dragging would leave it: the widget told (input, then change), a range or a select as well as a field.
	await target.waitFor({ state: 'attached', timeout: STEP_WAIT });
	return target.evaluate((element, value) => {
		element.value = value;
		element.dispatchEvent(new Event('input', { bubbles: true }));
		element.dispatchEvent(new Event('change', { bubbles: true }));
	}, step.value);
}

/** A browser to run them in: Playwright's Chromium (or the nearest in its cache), else the Chrome of this machine. */
function launchBrowser() {
	return launchHeadless((why) => new WidgetCheckError(why === 'playwright'
		? t('检查交互模块要用 Playwright：在 RetainNote 的文件夹里运行 npm install')
		: t('找不到能用的浏览器：装 Chrome，或者在 RetainNote 的文件夹里运行 npx playwright install chromium')));
}

/**
 * Where the page around a widget is served from (to the browser only, by a route: nothing is asked of the network).
 * A page of an address, as the editor's is, not about:blank: Chrome stopped dead (has_site_) on a sandboxed srcdoc
 * frame in a page set with setContent.
 */
const HOST_URL = 'http://widget-check.invalid/';

/**
 * The page around a widget in the browser: its frame, and the page's half of the bridge (its files, its height, its
 * errors). The frame as large as the fence says, as the article has it: `width=` of the column; `height=` till the
 * widget says how tall it is; `fixed-height=` that tall whatever it says (so 100vh in it is what it is in the article).
 */
function hostPage(document, { height, fixedHeight, width }) {
	return `<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; background: #fff; } iframe { display: block; width: ${Math.round(WIDTH * (width || 100) / 100)}px; height: ${fixedHeight || height}px; border: 0; }</style></head><body>
<iframe sandbox="${WIDGET_SANDBOX}" id="widget"></iframe>
<script>
const KIND = ${JSON.stringify(WIDGET_MESSAGE)};
const frame = document.getElementById('widget');
window.__errors = [];
window.__widths = [];
window.__tall = 0;
addEventListener('message', async (event) => {
	const data = event.data;
	if (event.source !== frame.contentWindow || !data || data.kind !== KIND) return;
	if (data.type === 'height' && Number.isFinite(data.height)) {
		window.__tall = Math.ceil(data.height);
		if (!${Boolean(fixedHeight)}) frame.style.height = Math.max(24, Math.min(4000, Math.ceil(data.height))) + 'px';
		if (Number.isFinite(data.width)) window.__widths.push(data.width);
	}
	else if (data.type === 'error') window.__errors.push({ message: String(data.message ?? ''), line: data.line ?? null, missing: data.missing ?? null });
	else if (data.type === 'file') {
		const answer = await window.__readFile(String(data.path ?? ''));
		frame.contentWindow.postMessage({ kind: KIND, type: 'file', id: data.id, ...answer }, '*');
	}
});
// Once the frame is laid out: Chrome runs a sandboxed frame in a process of its own, where a script at the document's
// start could otherwise read a window of 0 × 0.
requestAnimationFrame(() => requestAnimationFrame(() => {
	frame.srcdoc = ${JSON.stringify(document).replace(/</gu, '\\u003c')};
	window.__begun = true;
}));
</script></body></html>`;
}

/** What a widget shows, read inside its frame: its words, its canvases (drawn on or blank), its drawings and pictures. */
function shownInFrame() {
	const canvases = [...document.querySelectorAll('canvas')];
	const blank = canvases.filter((canvas) => {
		if (!canvas.width || !canvas.height) return true;
		try {
			const context = canvas.getContext('2d');
			if (!context) return false;
			const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
			for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) return false;
			return true;
		} catch {
			// WebGL, or one drawn from elsewhere: not known.
			return false;
		}
	}).length;
	return {
		text: (document.body?.innerText ?? '').replace(/\s+/gu, ' ').trim().slice(0, 400),
		canvases: canvases.length,
		blankCanvases: blank,
		svgs: document.querySelectorAll('svg').length,
		pictures: document.querySelectorAll('img').length,
		controls: document.querySelectorAll('input, button, select, textarea').length,
	};
}

/**
 * Runs an article's widgets (or the `only`th, from 1) in a headless browser: for each, what went wrong, how it drew,
 * and its picture, kept in `shots` (the article's private ai/shots/). Given `steps` (of the one widget asked), they
 * are done after it loads, one by one, as the author would (click, set, check…): after each, what it shows, what went
 * wrong since, and a picture; a step that cannot be done ends them, saying why.
 * @param {string} folder the article's folder
 * @param {string} source its Markdown
 */
export async function checkWidgets(folder, source, { only = null, steps = null, shots = join(folder, 'ai', 'shots'), launch = launchBrowser, settle = SETTLE, stepSettle = STEP_SETTLE } = {}) {
	const widgets = widgetsIn(source);
	if (!widgets.length) return { widgets: [], note: t('这一页里没有交互模块') };
	if (only !== null && (only < 1 || only > widgets.length)) throw new WidgetCheckError(t('这篇只有 {count} 个交互模块', { count: widgets.length }));
	const toDo = steps === null || steps === undefined ? null : stepsOf(steps);
	if (toDo && only === null && widgets.length > 1) throw new WidgetCheckError(t('按步骤运行要说是第几个交互模块（widget）'));
	const chosen = widgets.map((widget, index) => ({ ...widget, index: index + 1 })).filter((widget) => only === null || widget.index === only);
	const readPublished = async (written) => {
		const path = publicArticlePath(written);
		if (!path) return { error: t('{path} 不在页面的 img/ 或 assets/ 里', { path: written }) };
		try {
			return { text: await readFile(resolveInside(folder, ...path.split('/')), 'utf8') };
		} catch {
			return { error: t('找不到 ./{path}', { path }) };
		}
	};
	const browser = await launch();
	try {
		await mkdir(shots, { recursive: true });
		const results = [];
		for (const widget of chosen) {
			const file = widgetFile(widget.source);
			const told = { widget: widget.index, line: widget.line, ...(widget.title ? { title: widget.title } : {}), ...(file ? { file } : {}) };
			let html = widget.source;
			if (file) {
				const read = await readPublished(file);
				if (read.error) {
					results.push({ ...told, errors: [{ message: read.error, line: null }] });
					continue;
				}
				html = read.text;
			}
			const page = await browser.newPage({ viewport: { width: WIDTH + 40, height: 900 } });
			const logged = [];
			page.on('console', (message) => {
				if (message.type() === 'error') logged.push(message.text().slice(0, 300));
			});
			await page.exposeFunction('__readFile', readPublished);
			try {
				const host = hostPage(widgetDocument(html, COLORS, { canAsk: false }), widget);
				await page.route(HOST_URL, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: host }));
				await page.goto(HOST_URL, { waitUntil: 'load', timeout: LOAD_WAIT });
				await page.waitForFunction(() => window.__begun, null, { timeout: LOAD_WAIT });
				const frame = page.frameLocator('#widget');
				await frame.locator('body').waitFor({ state: 'attached', timeout: LOAD_WAIT });
				await page.waitForTimeout(settle);
				const shown = await frame.locator('html').evaluate(shownInFrame);
				const errors = (await page.evaluate(() => window.__errors)).map(({ message, line, missing }) => ({ message: missing ? t('没加载到 {src}', { src: missing }) : message, line }));
				const box = await page.locator('#widget').boundingBox();
				const picture = join(shots, `widget-${widget.index}.png`);
				await page.locator('#widget').screenshot({ path: picture });
				// The page's own errors (a script not loaded) the bridge told already; the rest of the console's.
				const more = logged.filter((text) => !errors.some((error) => text.includes(error.message)));
				const result = { ...told, errors, ...(more.length ? { console: more.slice(0, 10) } : {}), height: Math.round(box?.height ?? 0), shows: shown, picture };
				if (widget.fixedHeight) {
					result.fixedHeight = widget.fixedHeight;
					// Taller than its fixed height: the reader has to scroll in it, and the picture does not show the rest.
					const tall = await page.evaluate(() => window.__tall);
					if (tall > widget.fixedHeight) result.scrolls = tall - widget.fixedHeight;
				}
				if (toDo) result.steps = await runSteps(page, frame, toDo, { widget: widget.index, shots, stepSettle, seen: errors.length });
				// At the narrowest it will actually be shown (the AI panel): how much wider than 320px it draws.
				// Absent from the result when nothing overflows there.
				await page.evaluate(() => { document.getElementById('widget').style.width = '320px'; });
				await page.waitForTimeout(600);
				const narrow = await page.evaluate(() => window.__widths?.at(-1) ?? null);
				if (typeof narrow === 'number' && Number.isFinite(narrow) && narrow > 320) result.overflow320 = Math.ceil(narrow) - 320;
				results.push(result);
			} catch (error) {
				results.push({ ...told, errors: [{ message: t('没能运行完：{error}', { error: error instanceof Error ? error.message.split('\n')[0] : String(error) }), line: null }] });
			} finally {
				await page.close().catch(() => {});
			}
		}
		return { widgets: results };
	} finally {
		await browser.close().catch(() => {});
	}
}

/** The steps done in the widget loaded: what came of each (its picture `widget-N-step-K.png`). */
async function runSteps(page, frame, toDo, { widget, shots, stepSettle, seen }) {
	const done = [];
	let errorsSeen = seen;
	const consoleErrors = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
	});
	for (const [index, step] of toDo.entries()) {
		const said = { step: index + 1, did: stepSaid(step) };
		try {
			await doStep(page, frame, step);
		} catch (error) {
			done.push({ ...said, failed: t('没做成：{error}', { error: error instanceof Error ? error.message.split('\n')[0] : String(error) }) });
			break;
		}
		if (step.kind !== 'wait') await page.waitForTimeout(stepSettle);
		const all = await page.evaluate(() => window.__errors);
		const errors = all.slice(errorsSeen).map(({ message, line, missing }) => ({ message: missing ? t('没加载到 {src}', { src: missing }) : message, line }));
		errorsSeen = all.length;
		const more = consoleErrors.splice(0).filter((text) => !errors.some((error) => text.includes(error.message)));
		const shows = await frame.locator('html').evaluate(shownInFrame);
		const box = await page.locator('#widget').boundingBox();
		const picture = join(shots, `widget-${widget}-step-${index + 1}.png`);
		await page.locator('#widget').screenshot({ path: picture });
		done.push({ ...said, ...(errors.length ? { errors } : {}), ...(more.length ? { console: more.slice(0, 10) } : {}), height: Math.round(box?.height ?? 0), shows, picture });
	}
	return done;
}
