import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { composerAdd, openRetainNote, resetFixture, workspaceMenu } from './retainnote.ts';

// After t3code (MIT): the chat list says where each conversation is (waiting for the author, at work, done unseen),
// each conversation its own draft, opened again where it was read, other conversations named with @ (or dragged in),
// deleting and archiving undone from under the list, keys typed with nothing to take them going to the input, a plan
// made a page, a part of the page's code that did not load loading the page again once.

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const view = (page: Page) => page.locator('#chat-view');
const input = (page: Page) => view(page).locator('.ai-input .ProseMirror');
const list = (page: Page) => page.locator('#chat-list');
const row = (page: Page, id: string) => list(page).locator(`.chat-row[data-chat="${id}"]`);
const shown = (page: Page) => new URL(page.url()).searchParams.get('chat');

async function openChats(page: Page): Promise<void> {
	await openRetainNote(page);
	await workspaceMenu(page, 'sidebar-chats');
	await expect(list(page)).toBeVisible();
	await expect.poll(() => shown(page)).toMatch(/^chat-/u);
}

/** A new conversation, `text` said in it: its id. */
async function begin(page: Page, text: string): Promise<string> {
	const was = shown(page);
	await page.getByRole('button', { name: '新建对话' }).click();
	await expect.poll(() => shown(page)).not.toBe(was);
	const id = shown(page)!;
	await input(page).fill(text);
	await input(page).press('Enter');
	await expect(row(page, id)).toHaveCount(1);
	return id;
}

let before = new Set<string>();
const listed = async (request: APIRequestContext): Promise<string[]> => ((await (await request.get('/api/retainnote/conversations')).json()) as { conversations: Array<{ id: string }> }).conversations.map((chat) => chat.id);

test.beforeEach(async ({ request }) => {
	resetFixture();
	before = new Set(await listed(request));
});
test.afterEach(async ({ request }) => {
	for (const id of await listed(request)) if (!before.has(id)) await request.post(`/api/retainnote/conversations/${encodeURIComponent(id)}/delete`, { data: {} });
});

test('the list says where each is: 等你批准 while it asks, 在做, then 做完了没看 till it is opened; none once seen', async ({ page }) => {
	// Said by OpenChamber's marks (a shield, the turning mark, a green check), named in words for the eye that cannot see them.
	await openChats(page);
	const asking = await begin(page, '跑一下 列表');
	await expect(row(page, asking).locator('.chat-row-status')).toHaveAttribute('aria-label', '等你批准');
	const working = await begin(page, '干点活 久一点');
	// Another shown meanwhile: the one at work said so, then done and not seen.
	await row(page, asking).click();
	await expect.poll(() => shown(page)).toBe(asking);
	await expect(row(page, working).locator('.chat-row-status')).toHaveAttribute('aria-label', '在做');
	await expect(row(page, working).locator('.chat-row-status')).toHaveAttribute('aria-label', '做完了没看', { timeout: 15_000 });
	await expect(row(page, asking).locator('.chat-row-status')).toHaveAttribute('aria-label', '等你批准');
	// Opened: seen.
	await row(page, working).click();
	await expect(row(page, working).locator('.chat-row-status')).toHaveCount(0);
	// The one asking, answered: nothing to say of it.
	await row(page, asking).click();
	await view(page).locator('.ai-dock .ai-permission').getByRole('button', { name: '允许', exact: true }).click();
	await expect(view(page).locator('.ai-message').last()).toContainText('运行完了');
	await expect(row(page, asking).locator('.chat-row-status')).toHaveCount(0);
	await expect(row(page, working).locator('.chat-row-status')).toHaveCount(0);
});

test('each conversation its own draft: kept as another is opened, marked 草稿 in the list, there after a reload', async ({ page }) => {
	await openChats(page);
	const first = await begin(page, '你好 草稿一');
	const second = await begin(page, '你好 草稿二');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await input(page).fill('写给第二个的话');
	await row(page, first).click();
	await expect.poll(() => shown(page)).toBe(first);
	await expect(input(page)).toHaveText('');
	await expect(row(page, second).locator('.chat-row-draft')).toHaveText('草稿');
	await row(page, second).click();
	await expect(input(page)).toHaveText('写给第二个的话');
	// The one shown: no mark (it is in the input).
	await expect(row(page, second).locator('.chat-row-draft')).toHaveCount(0);
	await page.reload();
	await expect.poll(() => shown(page)).toBe(second);
	await expect(input(page)).toHaveText('写给第二个的话');
	// Sent: no draft left.
	await input(page).press('Enter');
	await row(page, first).click();
	await expect(row(page, second).locator('.chat-row-draft')).toHaveCount(0);
});

test('draft stash swaps text within a conversation, keeps attachments intact and never sends', async ({ page }) => {
	await openChats(page);
	const first = await begin(page, '你好 暂存');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	const stash = page.locator('.ai-stash-panel');
	const save = stash.getByRole('button', { name: '暂存当前输入' });
	for (const text of ['第一稿', '第二稿']) {
		await input(page).fill(text);
		await composerAdd(view(page), '暂存草稿');
		await save.click();
		await expect(input(page)).toHaveText('');
		await expect(stash).toBeHidden();
	}
	await input(page).fill('正在写');
	await composerAdd(view(page), '暂存草稿');
	await stash.getByRole('button', { name: '第一稿' }).click();
	await expect(input(page)).toHaveText('第一稿');
	await expect(stash).toBeHidden();
	await expect(view(page).locator('.ai-user')).toHaveCount(1);

	await begin(page, '你好 别处');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await composerAdd(view(page), '暂存草稿');
	await expect(stash).toContainText('此对话还没有暂存的草稿');
	await page.keyboard.press('Escape');
	await page.reload();
	await row(page, first).click();
	await expect(input(page)).toHaveText('第一稿');
	await composerAdd(view(page), '暂存草稿');
	await expect(stash.locator('li')).toHaveText(['正在写', '第二稿']);
	await stash.getByRole('button', { name: '删除暂存草稿' }).first().click();
	await expect(stash.locator('li')).toHaveText(['第二稿']);
	await stash.getByRole('button', { name: '撤销删除' }).click();
	await expect(stash.locator('li')).toHaveText(['正在写', '第二稿']);
	await page.keyboard.press('Escape');

	await view(page).locator('input.ai-attach-file').setInputFiles({ name: 'example.txt', mimeType: 'text/plain', buffer: Buffer.from('example') });
	await expect(view(page).locator('.ai-file-chip')).toBeVisible();
	await composerAdd(view(page), '暂存草稿');
	await expect(save).toBeDisabled();
	await expect(stash.getByRole('button', { name: '第二稿' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(input(page)).toHaveText('第一稿');
	await expect(view(page).locator('.ai-file-chip')).toBeVisible();
	await expect(view(page).locator('.ai-user')).toHaveCount(1);
});

test('reopening at a narrower width keeps the paragraph being read, even far into one answer', async ({ page }) => {
	await openChats(page);
	const long = await begin(page, '窄屏重排');
	const scroller = view(page).locator('.ai-transcript');
	await expect(scroller.locator('.ai-message').last()).toContainText('第 45 段');
	await expect(view(page).locator('.ai-stop')).toHaveCount(0);
	const paragraph = scroller.locator('.ai-message .ai-block[data-markdown]').filter({ hasText: '第 21 段' }).first();
	// Tried again: the answer just ended may be drawn anew at that moment (the block taken off the page).
	let width = 0;
	await expect(async () => {
		width = await paragraph.evaluate((block) => {
			const node = block.closest('.ai-transcript')!;
			const box = block.getBoundingClientRect();
			node.scrollTop += box.top - node.getBoundingClientRect().top + 3;
			return box.width;
		});
	}).toPass();
	await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem('retainnote.ai-reading') ?? '{}')[id]?.block?.width, long)).toBe(width);
	await begin(page, '你好 别处');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await page.addStyleTag({ content: '#chat-view .ai-pane { --ai-column: 420px !important; }' });
	await row(page, long).click();
	await expect.poll(() => paragraph.evaluate((block) => block.getBoundingClientRect().width)).toBeLessThan(width - 100);
	await expect.poll(() => paragraph.evaluate((block) => Math.abs(block.getBoundingClientRect().top - block.closest('.ai-transcript')!.getBoundingClientRect().top))).toBeLessThan(12);
});

test('opened again where it was read (nothing new since), not at its end', async ({ page }) => {
	await openChats(page);
	const long = await begin(page, '长回答');
	await expect(view(page).locator('.ai-message').last()).toContainText('要点二', { timeout: 30_000 });
	const scroller = view(page).locator('.ai-transcript');
	// Scrolled to its middle, the words there noted.
	await scroller.evaluate((node) => (node.scrollTop = Math.round(node.scrollHeight / 3)));
	const topWords = () =>
		scroller.evaluate((node) => {
			const box = node.getBoundingClientRect();
			const range = document.caretRangeFromPoint(box.left + box.width / 2, box.top + 30);
			const at = range?.startContainer;
			const block = (at instanceof Element ? at : at?.parentElement)?.closest('p, li');
			return block?.textContent?.trim().slice(0, 6) ?? '';
		});
	await page.waitForTimeout(600);
	const read = await topWords();
	expect(read).toMatch(/第 \d+ 段/u);
	const other = await begin(page, '你好 别处');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await row(page, long).click();
	await expect.poll(() => shown(page)).toBe(long);
	await expect.poll(topWords).toBe(read);
	await expect.poll(() => scroller.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeGreaterThan(200);
	expect(other).not.toBe(long);
});

test('another conversation named with @, or dragged in from the list: what was said in it given as a file', async ({ page }) => {
	await openChats(page);
	const named = await begin(page, '你好 甲方案的讨论');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await begin(page, '你好 新的');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await input(page).pressSequentially('@甲方案');
	const offered = view(page).locator('.ai-mention-chat');
	await expect(offered).toContainText('甲方案的讨论');
	await expect(offered.locator('.ai-mention-slug')).toHaveText('对话');
	await offered.click();
	const chip = view(page).locator('.ai-chat-chip');
	await expect(chip).toContainText('对话：');
	await expect(input(page)).toHaveText('');
	await input(page).fill('参考一下');
	await input(page).press('Enter');
	await expect(chip).toHaveCount(0);
	await expect(view(page).locator('.ai-message').last()).toContainText('读到 对话-');
	await expect(view(page).locator('.ai-message').last()).toContainText('甲方案的讨论');
	// Dragged from the list onto the input: the same chip (the drag's data as the list gives it, dropped on the input).
	const dragged = await page.evaluateHandle(() => new DataTransfer());
	await row(page, named).dispatchEvent('dragstart', { dataTransfer: dragged });
	await input(page).dispatchEvent('dragover', { dataTransfer: dragged });
	await input(page).dispatchEvent('drop', { dataTransfer: dragged });
	await expect(view(page).locator('.ai-chat-chip')).toHaveCount(1);
	await view(page).locator('.ai-chat-chip .ai-chip-remove').click();
	await expect(view(page).locator('.ai-chat-chip')).toHaveCount(0);
});

test('deleted or archived from the list: 撤销 under it a while puts it back; deleted only after', async ({ page }) => {
	await openChats(page);
	const id = await begin(page, '你好 要删的');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	await row(page, id).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '删除这个对话' }).click();
	await expect(row(page, id)).toHaveCount(0);
	const undo = page.locator('.chat-undo');
	await expect(undo).toContainText('删除了「');
	await undo.getByRole('button', { name: '撤销' }).click();
	await expect(row(page, id)).toHaveCount(1);
	await expect(undo).toHaveCount(0);
	await page.waitForTimeout(6500);
	expect(existsSync(join(chats(), id))).toBe(true);
	// Archived: back where it was.
	await row(page, id).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '归档', exact: true }).click();
	// Out of sight (已归档 starts folded), 撤销 under the list.
	await expect(row(page, id)).toHaveCount(0);
	await expect(undo).toContainText('归档了这个对话');
	await undo.getByRole('button', { name: '撤销' }).click();
	await expect(row(page, id)).toHaveCount(1);
	await expect(row(page, id)).not.toHaveAttribute('data-section', 'archived');
});

test('typed or pasted with nothing to take it after a click in the conversation: into the input', async ({ page }) => {
	await openChats(page);
	await begin(page, '你好 打字');
	const answer = view(page).locator('.ai-message').last();
	await expect(answer).toBeVisible();
	await answer.click();
	await page.keyboard.type('ab');
	await expect(input(page)).toHaveText('ab');
	await answer.click();
	await page.evaluate(() => {
		const data = new DataTransfer();
		data.setData('text/plain', '贴进来');
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	});
	await expect(input(page)).toHaveText('ab贴进来');
	// Keys with ⌘ are not taken.
	await answer.click();
	await page.keyboard.press('ControlOrMeta+b');
	await expect(input(page)).toHaveText('ab贴进来');
});

test('a plan made a page (存成页面): its steps a to-do list, those done ticked', async ({ page }) => {
	await openChats(page);
	await begin(page, '跑一下 计划');
	const dock = view(page).locator('.ai-dock');
	await dock.locator('.ai-plan-pill-row').click();
	await dock.getByRole('button', { name: '存成页面' }).click();
	await expect(page.locator('#article-title-input')).toHaveValue(/^计划：/u);
	await expect(page.locator('.editor-panel')).toContainText('运行 echo');
	await expect(page.locator('.editor-panel')).toContainText('说结果');
});

test('a part of the page’s code that did not load: the page loaded again once, not again within a minute', async ({ page }) => {
	await openRetainNote(page);
	await page.evaluate(() => {
		sessionStorage.removeItem('retainnote.chunk-reloaded');
		(window as unknown as { marked?: boolean }).marked = true;
	});
	const reloaded = page.waitForEvent('load');
	await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })));
	await reloaded;
	await expect.poll(() => page.evaluate(() => (window as unknown as { marked?: boolean }).marked ?? false)).toBe(false);
	await page.evaluate(() => {
		(window as unknown as { marked?: boolean }).marked = true;
		window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
	});
	await page.waitForTimeout(1500);
	expect(await page.evaluate(() => (window as unknown as { marked?: boolean }).marked ?? false)).toBe(true);
});

test('switched between conversations again and again from the list: each shows what was said in it, never a blank one', async ({ page }) => {
	await openChats(page);
	const first = await begin(page, '你好 甲');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	const second = await begin(page, '你好 乙');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	const third = await begin(page, '你好 丙');
	await expect(view(page).locator('.ai-message').last()).toBeVisible();
	for (const [id, said] of [[first, '你好 甲'], [third, '你好 丙'], [second, '你好 乙'], [first, '你好 甲'], [second, '你好 乙'], [third, '你好 丙'], [first, '你好 甲']]) {
		await row(page, id).click();
		await expect.poll(() => shown(page)).toBe(id);
		await expect(view(page).locator('.ai-user').filter({ hasText: said })).toBeVisible();
		await expect(view(page).locator('.ai-message').last()).toBeVisible();
	}
	// With something typed first (the @ menu open, as in the screenshot), then switched.
	await input(page).pressSequentially('@你好');
	await row(page, second).click();
	await expect(view(page).locator('.ai-user').filter({ hasText: '你好 乙' })).toBeVisible();
});
