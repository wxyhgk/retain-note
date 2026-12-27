import { join } from 'node:path';
import { expect, test, type Locator, type Page, type Request } from '@playwright/test';

import { openRetainNote, resetFixture, slug } from './retainnote.ts';

// The article open, its chip not clicked (only shown): the AI is still told which page it is (its title and file, not
// its words), and can ask (the control /pages/open). The AI is a stand-in (fake-agents/fake-acp.mjs): told 「上下文…」,
// it says back what it was told.

const TITLE = 'RetainNote 测试夹具';
const file = join(slug, 'index.md');
const OPEN_LINE = `作者正开着的页面：《${TITLE}》，文件 ${file}（没附上正文；作者说「当前」「这篇」「这个」时多半指它，需要时去读）`;

/** What is said, the context the request told, and what the AI says it was told. */
async function say(page: Page, scope: Locator, text: string): Promise<{ context: { article?: string; open?: string }; told: string }> {
	const request = page.waitForRequest((asked: Request) => asked.method() === 'POST' && asked.url().endsWith('/prompt'));
	const before = await scope.locator('.ai-message').count();
	const input = scope.locator('.ai-input .ProseMirror');
	await input.fill(text);
	await input.press('Enter');
	const body = JSON.parse((await request).postData() ?? '{}') as { context?: { article?: string; open?: string } };
	await expect(scope.locator('.ai-message')).toHaveCount(before + 1);
	await expect(scope.locator('.ai-message').last()).toContainText('收到的是');
	// Its turn over.
	await expect(scope.locator('.ai-send')).not.toHaveAttribute('aria-label', '停下');
	// And all of it shown: an answer come at once is let out over about a second, a step each 24 ms (paced-text.ts).
	let told = '';
	await expect.poll(async () => {
		const before = told;
		told = (await scope.locator('.ai-message').last().textContent()) ?? '';
		return told === before;
	}, { intervals: [500] }).toBe(true);
	return { context: body.context ?? {}, told };
}

test.beforeEach(() => resetFixture());

test('the page open but not attached: the AI is told which it is (not its words), once; attached, its words as before', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const side = page.locator('#side-ai');
	await expect(side.locator('.ai-effort')).toBeVisible();
	await expect(side.locator('.ai-context .ai-article-chip')).toHaveAttribute('data-attached', 'false');

	// Not attached: sent as `open`, told as a line of its own; the author's message shows nothing attached.
	const first = await say(page, side, '上下文 看看当前的两个结构');
	expect(first.context).toEqual({ open: slug });
	expect(first.told).toContain(OPEN_LINE);
	expect(first.told).not.toContain('当前打开的文章');
	await expect(side.locator('.ai-user-context')).toHaveCount(0);

	// Said again on the same page: the agent keeps its session, not told again.
	const again = await say(page, side, '上下文 当前的啊');
	expect(again.context).toEqual({ open: slug });
	expect(again.told).not.toContain('作者正开着的页面');

	// Attached (its chip clicked): its words' line as before, not the open one too.
	await side.getByRole('button', { name: `附上「${TITLE}」`, exact: true }).click();
	const attached = await say(page, side, '上下文 附上了');
	expect(attached.context).toEqual({ article: slug, open: slug });
	expect(attached.told).toContain(`当前打开的文章：《${TITLE}》`);
	expect(attached.told).not.toContain('作者正开着的页面');
});

test('an AI asks which page is open: the control /pages/open, as the page last said', async ({ page }) => {
	await openRetainNote(page);
	const read = () => page.evaluate(async () => {
		const response = await fetch('/api/retainnote/control-tree/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: '/pages/open' }) });
		return response.json();
	});
	await expect.poll(async () => (await read()).slug).toBe(slug);
	const open = await read();
	expect(open).toMatchObject({ open: true, slug, title: TITLE, path: file, selection: null });
});
