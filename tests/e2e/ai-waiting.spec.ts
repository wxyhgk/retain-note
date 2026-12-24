import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * The AI panel while something waits on the author: a card above the input (leave asked, a question) takes what is
 * typed in the input first; a question is not answered with nothing; what is queued waits once the author stops it.
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const placeholder = (page: Page) => pane(page).locator('.ai-input-placeholder');
const dock = (page: Page) => pane(page).locator('.ai-dock');
const status = (page: Page) => pane(page).locator('.ai-status');
const send = (page: Page) => pane(page).locator('.ai-send');

async function openAi(page: Page): Promise<void> {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

test.beforeEach(() => resetFixture());
test.setTimeout(120_000);

test('panel outbox survives a stop and reload, waits for confirmation and sends once', async ({ page }) => {
	await openAi(page);
	await tell(page, '慢');
	await expect(send(page)).toHaveAttribute('aria-label', '停下');
	await input(page).fill('你好，重开后再发');
	await input(page).press('ControlOrMeta+Enter');
	await expect(pane(page).locator('.ai-queued-text')).toHaveText('你好，重开后再发');
	await send(page).click();
	await expect(send(page)).toHaveAttribute('aria-label', '发送');
	await page.reload();
	await page.locator('#side-tab-ai').click();
	const queued = pane(page).locator('.ai-queue-held');
	await expect(queued).toBeVisible();
	const posted = pane(page).locator('.ai-user', { hasText: '你好，重开后再发' });
	await expect(posted).toHaveCount(0);
	await queued.getByRole('button', { name: '发出' }).click();
	await expect(posted).toHaveCount(1);
	await expect(pane(page).locator('.ai-message').last()).toHaveText('你好。');
	await expect(queued).toHaveCount(0);
});

test('overflow recovery after partial output still requires confirmation after compacting', async ({ page }) => {
	await openAi(page);
	await tell(page, '测试超出上下文');
	const recover = pane(page).locator('.ai-overflow-recovery');
	await expect(recover).toBeVisible();
	await recover.getByRole('button', { name: '压缩' }).click();
	await expect(pane(page).locator('.ai-compaction')).toContainText('上下文已压缩');
	await recover.getByRole('button', { name: '取回原问题' }).click();
	await expect(input(page)).toHaveText('测试超出上下文');
	await expect(pane(page).locator('.ai-user', { hasText: '测试超出上下文' })).toHaveCount(1);
});

test('leave asked: Enter in the input is not said past the card; the words kept, the card flashed, the status says why; answered, Enter sends again', async ({ page }) => {
	await openAi(page);
	await tell(page, '跑个命令');
	const card = dock(page).locator('.ai-permission');
	await expect(card).toBeVisible();
	await expect(placeholder(page)).toHaveText('先回答上面的卡片：点「允许」或「拒绝」');

	await input(page).click();
	await page.keyboard.type('可以，运行吧');
	await page.keyboard.press('Enter');
	await expect(status(page)).toHaveText('AI 在等你点上面的「允许」或「拒绝」；你打的字留着，回答完再发');
	await expect(card).toHaveClass(/is-flashed/u);
	await expect(card).toBeInViewport();
	await expect(input(page)).toHaveText('可以，运行吧');
	// Not said in between (nor queued): only what began the turn is the author's.
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
	await expect(pane(page).locator('.ai-queued')).toHaveCount(0);
	// Still waiting a while after (the status ticks each second): still said.
	await page.waitForTimeout(1500);
	await expect(status(page)).toHaveText(/AI 在等你点上面/u);

	await card.getByRole('button', { name: '允许', exact: true }).click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText(/运行完了/u);
	await expect(status(page)).toHaveText('');
	await expect(placeholder(page)).toHaveCount(0);
	await input(page).press('Enter');
	await expect(pane(page).locator('.ai-user')).toHaveCount(2);
	await expect(pane(page).locator('.ai-user').last()).toContainText('可以，运行吧');
});

test('a question that takes words of one’s own: what is typed in the input is its answer', async ({ page }) => {
	await openAi(page);
	await tell(page, '问我');
	await expect(dock(page).locator('.ai-question')).toBeVisible();
	await expect(placeholder(page)).toHaveText('先回答上面的问题：可以在这里写你的回答（Enter）');
	await input(page).click();
	await page.keyboard.type('def2-QZVP 吧');
	await page.keyboard.press('Enter');
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 def2-QZVP 吧');
	await expect(pane(page).locator('.ai-transcript .ai-question.is-answered .ai-question-answer')).toHaveText('你答：def2-QZVP 吧');
	await expect(input(page)).toHaveText('');
	await expect(pane(page).locator('.ai-user')).toHaveCount(1);
	await expect(dock(page)).toHaveCount(0);
});

test('a question with nothing chosen or written: 回答 cannot be pressed (said why), ⌘↩ sends nothing; chosen, answered with it', async ({ page }) => {
	await openAi(page);
	await tell(page, '推荐着问我');
	const card = dock(page).locator('.ai-question');
	const answer = card.getByRole('button', { name: '回答', exact: true });
	await expect(answer).toBeDisabled();
	await expect(card.locator('.ai-question-need')).toHaveText('先选一个，或者自己写一句');
	await card.locator('.ai-question-choices button').first().focus();
	await page.keyboard.press('ControlOrMeta+Enter');
	await page.waitForTimeout(800);
	await expect(card).toBeVisible();
	await expect(pane(page).locator('.ai-message')).toHaveCount(0);

	// Words of one's own, only spaces: still nothing.
	await card.locator('.ai-question-words').fill('   ');
	await expect(answer).toBeDisabled();
	await card.locator('.ai-question-words').fill('');
	await card.locator('.ai-question-choices button').nth(2).click();
	await expect(answer).toBeEnabled();
	await expect(card.locator('.ai-question-need')).toHaveCount(0);
	await answer.click();
	await expect(pane(page).locator('.ai-message').last()).toHaveText('就用 PBE0');
	await expect(pane(page).locator('.ai-transcript .ai-question.is-answered .ai-question-answer')).toHaveText('你答：PBE0');
});

test('stopped by the author: what is queued is not said by itself; 发出 says it, 全部删掉 drops it; a turn over by itself says it', async ({ page }) => {
	await openAi(page);
	// Over by itself (here, words in between end it): what was queued said after.
	await tell(page, '慢');
	await expect(send(page)).toHaveAttribute('aria-label', '停下');
	await input(page).fill('你好，排着的');
	await input(page).press('ControlOrMeta+Enter');
	await expect(pane(page).locator('.ai-queued-text')).toHaveText('你好，排着的');
	await tell(page, '就这样');
	const messages = pane(page).locator('.ai-message');
	await expect(messages).toHaveText(['插话收到：就这样', '你好。']);
	await expect(pane(page).locator('.ai-user').last()).toContainText('你好，排着的');
	await expect(pane(page).locator('.ai-queued')).toHaveCount(0);
	await expect(send(page)).toHaveAttribute('aria-label', '发送');

	// Stopped (■): held, said so.
	await tell(page, '慢');
	await expect(send(page)).toHaveAttribute('aria-label', '停下');
	await input(page).fill('你好，等我说发');
	await input(page).press('ControlOrMeta+Enter');
	await expect(pane(page).locator('.ai-queued-text')).toHaveText('你好，等我说发');
	await send(page).click();
	await expect(send(page)).toHaveAttribute('aria-label', '发送');
	const held = pane(page).locator('.ai-queue-held');
	await expect(held).toContainText('已停下：排队的话还没发');
	await page.waitForTimeout(1500);
	await expect(pane(page).locator('.ai-user', { hasText: '你好，等我说发' })).toHaveCount(0);
	await expect(pane(page).locator('.ai-queued-text')).toHaveText('你好，等我说发');
	await held.getByRole('button', { name: '发出' }).click();
	await expect(pane(page).locator('.ai-user').last()).toContainText('你好，等我说发');
	await expect(messages).toHaveCount(3);
	await expect(messages.last()).toHaveText('你好。');
	await expect(pane(page).locator('.ai-queue')).toHaveCount(0);
	await expect(send(page)).toHaveAttribute('aria-label', '发送');

	// Stopped by Esc: held; 全部删掉, none of it said.
	await tell(page, '慢');
	await expect(send(page)).toHaveAttribute('aria-label', '停下');
	await input(page).fill('你好，别发了');
	await input(page).press('ControlOrMeta+Enter');
	await expect(pane(page).locator('.ai-queued-text')).toHaveText('你好，别发了');
	await input(page).press('Escape');
	await expect(held).toBeVisible();
	await held.getByRole('button', { name: '全部删掉' }).click();
	await expect(pane(page).locator('.ai-queue')).toHaveCount(0);
	await page.waitForTimeout(800);
	await expect(pane(page).locator('.ai-user', { hasText: '你好，别发了' })).toHaveCount(0);
});
