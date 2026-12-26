import { mkdirSync } from 'node:fs';

import { expect, test, type Locator, type Page, type Request } from '@playwright/test';

import { openRetainNote, resetFixture, slug } from './retainnote.ts';

// The article open, above the AI's input: only shown (dashed, a click attaches it) or attached (solid, a paperclip;
// sent with what is said next, × leaves it out). The same in the side and in a window of its own (显示方式 › 新窗口).
// The AI is a stand-in (fake-agents/fake-acp.mjs).

const TITLE = 'RetainNote 测试夹具';
/** Where the looks are kept to be looked at (E2E_SHOTS), when asked. */
const SHOTS = process.env.E2E_SHOTS ?? '';

/** The paperclip toggle of the article's chip: aria-pressed says whether it goes. */
const toggle = (scope: Locator) => scope.getByRole('button', { name: `附上「${TITLE}」`, exact: true });
const chip = (scope: Locator) => scope.locator('.ai-context .ai-article-chip');

async function shot(page: Page, scope: Locator, name: string): Promise<void> {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	// The pointer off it: its look at rest, not hovered.
	await page.mouse.move(0, 0);
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
		await scope.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
	}
	await page.emulateMedia({ colorScheme: 'light' });
}

/** What is said, and the request that told the AI it (its context: the article attached, if one was). */
async function say(page: Page, scope: Locator, text: string): Promise<{ article?: string }> {
	const replies = scope.locator('.ai-message');
	const before = await replies.count();
	const told = page.waitForRequest((request: Request) => request.method() === 'POST' && request.url().endsWith('/prompt'));
	const input = scope.locator('.ai-input .ProseMirror');
	await input.fill(text);
	await input.press('Enter');
	const body = JSON.parse((await told).postData() ?? '{}') as { context?: { article?: string } };
	// All three replies have identical text. Wait for this turn to finish before sending the next.
	await expect(replies).toHaveCount(before + 1);
	await expect(replies.last()).toHaveText('结论是这样的。');
	await expect(scope.locator('.ai-send')).not.toHaveAttribute('aria-label', '停下');
	return body.context ?? {};
}

async function expectAttached(scope: Locator, attached: boolean): Promise<void> {
	await expect(toggle(scope)).toHaveAttribute('aria-pressed', String(attached));
	await expect(chip(scope)).toHaveAttribute('data-attached', String(attached));
	// Seen, not only told: no line round it while it is only shown, a line once it goes.
	const line = expect(chip(scope));
	await (attached ? line.not : line).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
	await expect(chip(scope).locator('.ai-chip-label')).toHaveText(TITLE);
}

test.beforeEach(() => resetFixture());

test('in the side: the article open is only shown until its chip is clicked; attached, it goes with what is said next, then it is only shown again; × leaves it out', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const side = page.locator('#side-ai');
	await expect(side.locator('.ai-effort')).toBeVisible();

	// Only shown: not sent with what is said.
	await expectAttached(side, false);
	await expect(toggle(side)).toHaveAttribute('title', /还没附上/u);
	await shot(page, side.locator('.ai-composer'), 'side-unattached');
	expect((await say(page, side, '接着说 没附上')).article).toBeUndefined();
	await expect(side.locator('.ai-user-context')).toHaveCount(0);

	// Clicked: attached (the input given the keys), sent with what is said next, and only shown again after it.
	await toggle(side).click();
	await expectAttached(side, true);
	await expect(chip(side).locator('.ai-page-chip')).toHaveAttribute('title', `${TITLE}：发出时会带上这篇`);
	await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('#side-ai .ai-input')))).toBe(true);
	await shot(page, side.locator('.ai-composer'), 'side-attached');
	expect((await say(page, side, '接着说 附上了')).article).toBe(slug);
	await expect(side.locator('.ai-user-context').last()).toContainText(TITLE);
	await expectAttached(side, false);

	// Attached and then × (不带上): only shown again, not sent.
	await toggle(side).click();
	await expectAttached(side, true);
	await side.getByRole('button', { name: `不带上${TITLE}`, exact: true }).click();
	await expectAttached(side, false);
	expect((await say(page, side, '接着说 又不带了')).article).toBeUndefined();
	await expect(side.locator('.ai-user-context .ai-page-chip')).toHaveCount(1);
	await expect(side.locator('.ai-user-context')).toHaveCount(1);

	// The paperclip, attached, is the same toggle: clicked, it leaves the article out.
	await toggle(side).click();
	await expectAttached(side, true);
	await toggle(side).click();
	await expectAttached(side, false);
});

test('in a window of its own: the article open in the RetainNote attached by its chip there, sent with what is said there', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const popup = page.waitForEvent('popup');
	await page.locator('#side-ai').getByRole('button', { name: '显示方式' }).click();
	await page.getByRole('menuitem', { name: /^新窗口/u }).click();
	const own = await popup;
	const there = own.locator('.ai-pane');
	await expect(there.locator('.ai-input .ProseMirror')).toBeVisible();

	await expectAttached(there, false);
	await shot(own, there.locator('.ai-composer'), 'window-unattached');
	await toggle(there).click();
	await expectAttached(there, true);
	await shot(own, there.locator('.ai-composer'), 'window-attached');
	expect((await say(own, there, '接着说 窗口里附上')).article).toBe(slug);
	await expect(there.locator('.ai-user-context').last()).toContainText(TITLE);
	await expectAttached(there, false);

	// × there too: left out, not sent.
	await toggle(there).click();
	await there.getByRole('button', { name: `不带上${TITLE}`, exact: true }).click();
	await expectAttached(there, false);
	expect((await say(own, there, '接着说 窗口里不带')).article).toBeUndefined();
	await expect(there.locator('.ai-user-context')).toHaveCount(1);
});
