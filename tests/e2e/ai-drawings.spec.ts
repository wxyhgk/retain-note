import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture, slug } from './retainnote.ts';

// What an answer draws as pictures (ai/drawings/): its bare links ending where the Chinese around them begins, an
// ```svg as its picture (an <img>: nothing in it runs; in the dark, one in dark ink on a light sheet), a ```mermaid as
// its diagram (a quiet place while it is written, in the RetainNote's light or dark colours, drawn again when they
// change), its source a click away, one Mermaid cannot read shown as its source with the reason. As written here
// (Streamdown) and as the server drew it (ServerAnswer.tsx).

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

/** The answer fake-acp.mjs gives to 画示意图 (its DRAWINGS), without its pause. */
const DRAWINGS = [
	'见https://example.com/a。然后看https://example.com/b和https://example.org/c。',
	'',
	'```svg',
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><title>两个圆</title><circle cx="40" cy="40" r="28" fill="none" stroke="#222" stroke-width="4"/><path d="M80 40 H140" stroke="#111" stroke-width="4"/></svg>',
	'```',
	'',
	'流程：',
	'',
	'```mermaid',
	'graph LR',
	'  A[输入] --> B{收敛?}',
	'  B -- 是 --> C[输出]',
	'  B -- 否 --> A',
	'```',
	'',
	'```mermaid',
	'graph LR',
	'  A[没关上 --> -->',
	'```',
	'',
	'画完了。',
].join('\n');

/** The RetainNote turned light or dark, as another window choosing it tells it (common/theme.ts). */
async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
	await page.evaluate((chosen) => {
		localStorage.setItem('theme', chosen);
		window.dispatchEvent(new StorageEvent('storage', { key: 'theme' }));
	}, theme);
	await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** Whether a picture has been decoded (an SVG an <img> could not read has no width). */
const decoded = (picture: Locator) => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0);

/** The links, pictures and diagrams of the answer, as both drawings should show them. */
async function looksDrawn(page: Page, answer: Locator): Promise<void> {
	// Links: three, each ending where the Chinese begins.
	const links = answer.locator('a[href^="https://example."]');
	await expect(links).toHaveCount(3);
	await expect(links.nth(0)).toHaveAttribute('href', 'https://example.com/a');
	await expect(links.nth(0)).toHaveText('https://example.com/a');
	await expect(links.nth(1)).toHaveAttribute('href', 'https://example.com/b');
	await expect(links.nth(2)).toHaveAttribute('href', 'https://example.org/c');
	await expect(answer.locator('p').first()).toHaveText('见https://example.com/a。然后看https://example.com/b和https://example.org/c。');

	// The SVG: a picture, read from a data: address.
	const svg = answer.locator('figure.ai-drawing[data-language="svg"]');
	const svgPicture = svg.locator('img.ai-drawing-picture');
	await expect(svgPicture).toHaveAttribute('alt', '两个圆');
	await expect(svgPicture).toHaveAttribute('src', /^data:image\/svg\+xml/u);
	await expect.poll(() => decoded(svgPicture)).toBe(true);
	await expect(answer.locator('svg[viewBox="0 0 160 80"]')).toHaveCount(0);

	// The diagram: drawn by Mermaid (loaded now), as a picture.
	const diagram = answer.locator('figure.ai-drawing[data-language="mermaid"] img.ai-drawing-picture');
	await diagram.scrollIntoViewIfNeeded();
	await expect(diagram).toHaveAttribute('src', /^data:image\/svg\+xml/u, { timeout: 20_000 });
	await expect.poll(() => decoded(diagram)).toBe(true);
	expect((await diagram.boundingBox())!.width).toBeGreaterThan(60);
	const drawnSvg = decodeURIComponent((await diagram.getAttribute('src'))!.replace(/^data:image\/svg\+xml;charset=utf-8,/u, ''));
	expect(drawnSvg).toContain('输入');
	expect(drawnSvg).not.toContain('<script');

	// One Mermaid cannot read: why, and its source.
	const failed = answer.locator('.ai-drawing-source[data-language="mermaid"]');
	await expect(failed.locator('.ai-drawing-error')).toContainText('这张图画不出来');
	await expect(failed.locator('pre')).toContainText('A[没关上');
	// Mermaid left nothing of its own in the page.
	await expect(page.locator('body > [id^="dretainnote-mermaid-"], body > #retainnote-mermaid-1')).toHaveCount(0);
}

test.beforeEach(() => resetFixture());

test('an answer drawn as written: links end at Chinese, an SVG and a Mermaid diagram as pictures, their source, light and dark', async ({ page }) => {
	// Mermaid is not loaded as the RetainNote starts, only for a diagram (the package asked for; not our mermaid-render.ts, nor plugins/mermaid).
	let mermaidAsked = false;
	page.on('request', (request) => {
		if (/mermaid/u.test(request.url().split('/node_modules/')[1] ?? '')) mermaidAsked = true;
	});
	await openRetainNote(page);
	expect(mermaidAsked).toBe(false);
	await setTheme(page, 'light');
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await input(page).fill('画示意图 慢');
	await input(page).press('Enter');
	const answer = pane(page).locator('.ai-answer').last();

	// While the diagram is written: its place, quiet, its source a click away.
	const pending = answer.locator('.ai-drawing-pending[data-language="mermaid"]');
	await expect(pending).toContainText('正在写图…');
	await expect(answer.locator('figure.ai-drawing[data-language="svg"] img')).toBeVisible();
	await pending.getByRole('button', { name: '看源码' }).click();
	await expect(answer.locator('.ai-drawing-source[data-language="mermaid"] pre').first()).toContainText('A[输入]');

	await expect(answer).toContainText('画完了。', { timeout: 20_000 });
	await looksDrawn(page, answer);
	expect(mermaidAsked).toBe(true);
	await page.screenshot({ path: test.info().outputPath('light.png') });

	// Its source and back.
	const svg = answer.locator('figure.ai-drawing[data-language="svg"]');
	await expect(svg).not.toHaveAttribute('data-paper', '');
	await svg.hover();
	await svg.getByRole('button', { name: '看源码' }).click();
	const source = answer.locator('.ai-drawing-source[data-language="svg"]');
	await expect(source.locator('pre')).toContainText('<circle cx="40"');
	await expect(source.locator('.ai-copy')).toHaveAttribute('data-copy', /^<svg xmlns/u);
	await source.getByRole('button', { name: '看图' }).click();
	await expect(svg.locator('img')).toBeVisible();

	// Dark: the dark drawing on a light sheet (turned off and on by its button); the diagram drawn in the dark's colours.
	const diagram = answer.locator('figure.ai-drawing[data-language="mermaid"] img');
	const light = await diagram.getAttribute('src');
	await setTheme(page, 'dark');
	await expect(svg).toHaveAttribute('data-paper', '');
	await expect(diagram).not.toHaveAttribute('src', light!);
	await expect.poll(() => decoded(diagram)).toBe(true);
	const dark = decodeURIComponent((await diagram.getAttribute('src'))!);
	// Written in the dark's ink (design.css --look-text).
	expect(dark).toContain('#d8d8d3');
	await page.mouse.move(0, 0);
	await page.screenshot({ path: test.info().outputPath('dark.png') });
	await svg.hover();
	await svg.getByRole('button', { name: '浅色底' }).click();
	await expect(svg).not.toHaveAttribute('data-paper', '');
	await setTheme(page, 'light');
	await expect(diagram).toHaveAttribute('src', light!);
});

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const made: string[] = [];
test.afterAll(() => {
	for (const id of made) rmSync(join(chats(), id), { recursive: true, force: true });
});

test('an answer as the server drew it: the same links, pictures and diagrams, in the dark', async ({ page }) => {
	const id = `chat-19990606-000001-${Date.now()}`;
	const at = Date.parse('2026-11-20T04:00:00.000Z');
	const items = [
		{ kind: 'user', id: 'u0', text: '画示意图', context: { article: null, selection: null, mentions: [] }, turn: { startedAt: at, endedAt: at + 1000, ended: 'done', agent: { id: 'claude', name: 'Claude' }, model: { value: 'small', name: 'Small' } } },
		{ kind: 'message', id: 'm0', text: DRAWINGS },
	];
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), "---\ntitle: '示意图'\ndraft: true\n---\n");
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: process.env.RETAINNOTE_BLOG_DIR, slug: null, title: '示意图', named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items }));
	made.push(id);

	await page.goto(`/retainnote?${new URLSearchParams({ article: slug, chat: id })}`);
	const answer = page.locator('#chat-view .ai-answer[data-item="m0"]');
	await expect(answer.locator('.ai-message[data-rn-answer]')).toHaveCount(1, { timeout: 20_000 });
	// The appearance is the server's (common/appearance.ts): turned dark here, as another window would.
	await setTheme(page, 'dark');
	await looksDrawn(page, answer);
	await expect(answer.locator('figure.ai-drawing[data-language="svg"]')).toHaveAttribute('data-paper', '');
	// Still the server's drawing: nothing drew it anew.
	await expect(answer.locator('.ai-message[data-rn-answer]')).toHaveCount(1);
	await page.mouse.move(0, 0);
	await page.screenshot({ path: test.info().outputPath('server-dark.png') });
});
