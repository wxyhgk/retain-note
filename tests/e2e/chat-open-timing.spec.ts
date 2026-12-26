import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { richConversation } from './long-chat.ts';
import { openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

/**
 * Measures, not checks: run by hand, PERF_OUT=file (skipped otherwise), with E2E_WORKERS=1, in Chromium and WebKit
 * (`--browser webkit`). A conversation opened, in AI 问答 (its list at the left) and in the side panel (对话记录): each
 * step from the click on, timed in the page (ms after the click): the list of all conversations asked for and back, its
 * stream opened and all of it come (`all`), the conversation area first with nothing in it (neither the one before,
 * nor a skeleton, nor this one), and its last answer first on the screen. Among about 90 others, as the author has.
 */

const out = process.env.PERF_OUT ?? '';
const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const round = Date.now();
let made: string[] = [];

/** A model menu as a real conversation keeps it: what makes an entry of the list a few KB. */
const MODELS = { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'm0', options: Array.from({ length: 40 }, (_, at) => ({ value: `m${at}`, name: `Model number ${at}`, description: 'A model of the service, with its description as the service gives it.' })) };

/** A short conversation of before (two turns), one of many in the list. */
function seedShort(n: number): void {
	const id = `chat-19990303-${String(n).padStart(6, '0')}-${round}`;
	const at = new Date(Date.now() - (n + 10) * 60_000).toISOString();
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '短对话 ${n}'\ndraft: true\n---\n`);
	const items = [0, 1].flatMap((turn) => [
		{ kind: 'user', id: `u${turn}`, text: `短对话 ${n} 的第 ${turn} 个问题`, context: { article: null, selection: null, mentions: [] } },
		{ kind: 'message', id: `m${turn}`, text: `短对话 ${n} 的第 ${turn} 个回答。`.repeat(20) },
	]);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'pi', name: 'pi' }, acpSessionId: null, cwd: '/tmp', slug: null, title: `短对话 ${n}`, named: true, created: at, updated: at, service: null, configOptions: [MODELS], items }));
	made.push(id);
}

function seedLong(n: number, title: string, turns: number): string {
	const id = `chat-19990304-${String(n).padStart(6, '0')}-${round}`;
	richConversation(id, title, turns);
	made.push(id);
	return id;
}

test.beforeEach(() => {
	resetFixture();
	made = [];
});
test.afterEach(() => {
	if (!existsSync(chats())) return;
	for (const id of readdirSync(chats())) if (made.includes(id)) rmSync(join(chats(), id), { recursive: true, force: true });
});

type Timeline = { click: number; marks: Array<{ name: string; t: number; bytes?: number }>; blankFrom: number | null; blankFor: number; lastShown: number | null };

/** Watches the page from before it loads: the list of conversations asked for, the streams of conversations, the clicks. */
async function instrument(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as { __open: { marks: Array<{ name: string; t: number; bytes?: number }> } };
		w.__open = { marks: [] };
		const mark = (name: string, bytes?: number) => w.__open.marks.push({ name, t: performance.now(), ...(bytes ? { bytes } : {}) });
		const original = window.fetch;
		window.fetch = async (input, init) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			const listing = /\/api\/retainnote\/conversations(\?|$)/u.test(url) && (!init?.method || init.method === 'GET');
			const single = /\/api\/retainnote\/conversations\/chat-[^/]+$/u.test(url) && (!init?.method || init.method === 'GET');
			if (listing) mark('list asked');
			if (single) mark('one asked');
			const response = await original(input, init);
			if (listing || single) void response.clone().text().then((text) => mark(listing ? 'list back' : 'one back', text.length));
			return response;
		};
		const Original = window.EventSource;
		window.EventSource = class extends Original {
			constructor(url: string | URL, options?: EventSourceInit) {
				super(url, options);
				if (!/\/conversations\/[^/]+\/events/u.test(String(url))) return;
				mark('stream opened');
				this.addEventListener('message', (event) => {
					if ((event as MessageEvent<string>).data.startsWith('{"type":"all"')) mark('all come', (event as MessageEvent<string>).data.length);
				});
			}
		} as typeof EventSource;
		document.addEventListener('pointerdown', () => mark('click'), true);
	});
}

/** From now: each frame (and each change of the page), whether `root`'s conversation is blank, and when `last` is first on the screen. */
async function watch(page: Page, root: string, last: string): Promise<void> {
	await page.evaluate(
		({ root, last, debug }) => {
			const w = window as unknown as { __open: { marks: unknown[]; watch?: { blankFrom: number | null; blankFor: number; since: number | null; lastShown: number | null; on: boolean } } };
			w.__open.marks = [];
			const seen = { blankFrom: null as number | null, blankFor: 0, since: null as number | null, lastShown: null as number | null, on: true };
			w.__open.watch = seen;
			const box = () => document.querySelector<HTMLElement>(root);
			const look = () => {
				const area = box();
				if (!area) return;
				const now = performance.now();
				// Rows count once their list is shown (react-virtuoso hides it till they are at their place): the one held too.
				const shown = (node: Element) => (node.closest<HTMLElement>('[data-testid="virtuoso-item-list"]')?.style.visibility ?? '') !== 'hidden';
				const content = [...area.querySelectorAll('.ai-transcript [data-index]')].find(shown) ?? area.querySelector('.ai-welcome, .ai-skeleton');
				if (debug) {
					const rows = [...area.querySelectorAll<HTMLElement>('.ai-transcript [data-index]')].map((node) => node.dataset.index);
					const list = area.querySelector<HTMLElement>('[data-testid="virtuoso-item-list"]');
					const state = `${rows.length}:${rows[0] ?? ''}-${rows.at(-1) ?? ''}${list ? ` ${list.style.visibility || 'visible'}` : ''}${area.querySelector('.ai-skeleton') ? ' skeleton' : ''}`;
					if (state !== (seen as { state?: string }).state) (w.__open.marks as Array<{ name: string; t: number }>).push({ name: `[${state}]`, t: now });
					(seen as { state?: string }).state = state;
				}
				if (!content) {
					seen.blankFrom ??= now;
					seen.since ??= now;
				} else if (seen.since !== null) {
					seen.blankFor += now - seen.since;
					seen.since = null;
					(w.__open.marks as Array<{ name: string; t: number }>).push({ name: content.matches('.ai-skeleton') ? 'skeleton' : content.closest('.is-held') ? 'held' : 'rows', t: now });
				}
				if (seen.lastShown === null) {
					const messages = [...area.querySelectorAll('.ai-message')].filter((node) => shown(node) && !node.closest('.is-held'));
					const answer = messages.findLast((node) => node.textContent?.includes(last));
					if (answer) {
						const at = answer.getBoundingClientRect();
						const view = area.getBoundingClientRect();
						if (at.height > 0 && at.bottom > view.top && at.top < view.bottom) seen.lastShown = now;
					}
				}
			};
			const observer = new MutationObserver(look);
			observer.observe(document.body, { childList: true, subtree: true, characterData: true });
			let prior = performance.now();
			const frame = (at: number) => {
				if (at - prior > 50) (w.__open.marks as Array<{ name: string; t: number; bytes?: number }>).push({ name: `long frame ${Math.round(at - prior)}`, t: at });
				prior = at;
				look();
				if (seen.lastShown === null && seen.on) requestAnimationFrame(frame);
				else observer.disconnect();
			};
			requestAnimationFrame(frame);
		},
		{ root, last, debug: Boolean(process.env.DEBUG_OPEN) },
	);
}

async function timeline(page: Page, root: string, last: string): Promise<Timeline> {
	await expect.poll(() => page.evaluate(() => (window as unknown as { __open: { watch: { lastShown: number | null } } }).__open.watch.lastShown), { timeout: 30_000 }).not.toBeNull();
	// Things after the last answer is shown (a list asked for again) are not part of opening it.
	await page.waitForTimeout(300);
	const raw = await page.evaluate(() => {
		const w = window as unknown as { __open: { marks: Array<{ name: string; t: number; bytes?: number }>; watch: { blankFrom: number | null; blankFor: number; since: number | null; lastShown: number | null; on: boolean } } };
		w.__open.watch.on = false;
		return { marks: w.__open.marks, watch: w.__open.watch };
	});
	void root;
	void last;
	const click = raw.marks.find((entry) => entry.name === 'click')?.t ?? 0;
	const since = (t: number | null) => (t === null ? null : Math.round(t - click));
	return {
		click: 0,
		marks: raw.marks.filter((entry) => entry.name !== 'click' && entry.t <= (raw.watch.lastShown ?? Infinity)).map((entry) => ({ ...entry, t: since(entry.t)! })),
		blankFrom: since(raw.watch.blankFrom),
		blankFor: Math.round(raw.watch.blankFor),
		lastShown: since(raw.watch.lastShown),
	};
}

function note(what: string, line: Timeline): void {
	const marks = line.marks.map((entry) => `${entry.name} ${entry.t}${entry.bytes ? ` (${Math.round(entry.bytes / 1024)} KB)` : ''}`).join(', ');
	appendFileSync(out, `${process.env.E2E_BROWSER ?? 'chromium'}\t${what}\tshown ${line.lastShown} ms\tblank ${line.blankFor} ms${line.blankFrom !== null ? ` (from ${line.blankFrom})` : ''}\t${marks}\n`);
}

test.skip(!out, 'PERF_OUT=file to measure');
test.setTimeout(180_000);

const TURNS = { long: 40, mid: 8 };

test('AI 问答: a conversation opened from the list at the left, timed', async ({ page }) => {
	for (let n = 0; n < 90; n += 1) seedShort(n);
	const long = seedLong(1, '长对话甲', TURNS.long);
	const mid = seedLong(2, '中对话乙', TURNS.mid);
	await instrument(page);
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	const row = (id: string) => page.locator(`#chat-list .chat-row[data-chat="${id}"]`);
	await expect(row(long)).toBeVisible();
	await expect.poll(() => new URL(page.url()).searchParams.get('chat')).toMatch(/^chat-/u);
	const view = '#chat-view';
	const open = async (id: string, last: string, what: string) => {
		await watch(page, view, last);
		await row(id).click();
		note(what, await timeline(page, view, last));
	};
	await open(mid, `第 ${TURNS.mid - 1} 个回答`, '整页 首次 中对话(8轮)');
	await open(long, `第 ${TURNS.long - 1} 个回答`, '整页 首次 长对话(40轮)');
	await open(mid, `第 ${TURNS.mid - 1} 个回答`, '整页 再次 中对话');
	await open(long, `第 ${TURNS.long - 1} 个回答`, '整页 再次 长对话');
	// Hovered a while before the click (the list fetches it ahead, if it does).
	const short = made[3]!;
	await row(short).hover();
	await page.waitForTimeout(400);
	await open(short, '短对话 3 的第 1 个回答', '整页 首次 短对话(悬停后点)');
});

test('the side panel: a conversation opened from 对话记录, timed', async ({ page }) => {
	for (let n = 100; n < 190; n += 1) seedShort(n);
	seedLong(3, '长对话丙', TURNS.long);
	seedLong(4, '中对话丁', TURNS.mid);
	await instrument(page);
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const pane = page.locator('#side-ai');
	await expect(pane.locator('.ai-welcome')).toBeVisible();
	const open = async (title: string, last: string, what: string) => {
		await pane.getByRole('button', { name: '对话记录' }).click();
		const item = page.getByRole('menuitem', { name: title }).first();
		await expect(item).toBeVisible();
		await watch(page, '#side-ai', last);
		await item.click();
		note(what, await timeline(page, '#side-ai', last));
	};
	await open('中对话丁', `第 ${TURNS.mid - 1} 个回答`, '侧栏 首次 中对话(8轮)');
	await open('长对话丙', `第 ${TURNS.long - 1} 个回答`, '侧栏 首次 长对话(40轮)');
	await open('中对话丁', `第 ${TURNS.mid - 1} 个回答`, '侧栏 再次 中对话');
	await open('长对话丙', `第 ${TURNS.long - 1} 个回答`, '侧栏 再次 长对话');
});
