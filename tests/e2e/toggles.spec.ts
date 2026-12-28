import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// A toggle's title is a line written in as any other (toggle-block.ts), its formats HTML in the file; folded or not is
// this browser's, never the file's.

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown().replaceAll('\r\n', '\n');
}

const title = (page: Page) => editor(page).locator('.toggle-summary');
const toggle = (page: Page) => editor(page).locator('.toggle-block');
const written = (summary: string, body = '内容。') => `<details>\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;

/** The caret at the end of the first title. */
async function inTitle(page: Page): Promise<void> {
	await title(page).first().click();
	await page.keyboard.press('End');
}

test.beforeEach(() => resetFixture());
test.afterAll(() => resetFixture());

test('a title takes formats by keys, by typing them, from the toolbar, and links and formulas; the file has them as HTML', async ({ page }) => {
	appendToFixture(`\n${written('推导')}\n`);
	await openRetainNote(page);
	await inTitle(page);
	await page.keyboard.type(' ');
	await page.keyboard.press('ControlOrMeta+b');
	await page.keyboard.type('粗');
	await page.keyboard.press('ControlOrMeta+b');
	await page.keyboard.type(' 和 `a<b` 和 **重** [网页](https://example.com) $E=mc^2$ 完');
	await expect(title(page).locator('strong')).toHaveText(['粗', '重']);
	await expect(title(page).locator('code').first()).toHaveText('a<b');
	await expect(title(page).locator('a')).toHaveAttribute('href', 'https://example.com');
	await expect(title(page).locator('.katex').first()).toBeVisible();
	const saved = await save(page);
	expect(saved).toContain(written('推导 <strong>粗</strong> 和 <code>a&lt;b</code> 和 <strong>重</strong> <a href="https://example.com">网页</a> <code class="language-math math-inline">E=mc^2</code> 完'));

	// Opened again it is as it was, and the words of it can be marked from the toolbar.
	await page.reload();
	await expect(title(page).locator('.katex').first()).toBeVisible();
	await expect(title(page).locator('strong')).toHaveText(['粗', '重']);
	await title(page).locator('strong').first().dblclick();
	await page.locator('.milkdown-toolbar[data-show="true"]').getByRole('button', { name: '斜体' }).first().click();
	expect(await save(page)).toMatch(/<(em|strong)><(strong|em)>粗<\/(strong|em)><\/(em|strong)>/u);
});

test('titles written in any way stay letter for letter while other blocks change; other HTML in one stays HTML', async ({ page }) => {
	const toggles = [
		written('老标题 &amp; 没动'),
		'<details open>\n  <summary><b>粗</b>\n  和 <i>斜</i></summary>\n\n内容。\n\n</details>',
		'<details>\n\n没有标题。\n\n</details>',
		'<details>\n<summary><h3 id="x">大标题</h3></summary>\n\n留着。\n\n</details>',
	];
	appendToFixture(`\n${toggles.join('\n\n')}\n\n最后一行。\n`);
	await openRetainNote(page);
	await expect(toggle(page)).toHaveCount(3);
	await expect(title(page).nth(1).locator('strong')).toHaveText('粗');
	await editor(page).getByText('最后一行。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('改');
	const other = await save(page);
	for (const each of toggles) expect(other).toContain(each);
	// Written in below its title, the toggle is written anew: its title still as it was.
	await toggle(page).nth(1).getByText('内容。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('加');
	await toggle(page).nth(2).getByText('没有标题。').click();
	await page.keyboard.press('End');
	await page.keyboard.type('加');
	const saved = await save(page);
	expect(saved).toContain('<details open>\n  <summary><b>粗</b>\n  和 <i>斜</i></summary>\n\n内容。加\n\n</details>');
	expect(saved).toContain('<details>\n\n没有标题。加\n\n</details>');
	expect(saved).toContain(toggles[3]);
});

test('folded, a toggle is folded still when the page is opened again; the file is not touched', async ({ page }) => {
	appendToFixture(`\n${written('推导 <strong>一</strong>', '第一步。')}\n\n${written('另一个', '第二步。')}\n`);
	await openRetainNote(page);
	const before = savedMarkdown();
	await toggle(page).first().locator('.toggle-arrow').click();
	await expect(editor(page).getByText('第一步。')).toBeHidden();
	await expect(toggle(page).first().locator('.toggle-arrow')).toHaveAttribute('aria-expanded', 'false');
	await expect(saveStatus(page)).toHaveText('已载入');
	await page.reload();
	await expect(toggle(page).first()).toHaveClass(/is-folded/u);
	await expect(toggle(page).nth(1)).not.toHaveClass(/is-folded/u);
	await expect(editor(page).getByText('第二步。')).toBeVisible();
	await expect(saveStatus(page)).toHaveText('已载入');
	// Its title written in: folded still, and one press of undo takes back the words only.
	await inTitle(page);
	await page.keyboard.type('改');
	await expect(toggle(page).first()).toHaveClass(/is-folded/u);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(title(page).first()).toHaveText('推导 一');
	await expect(toggle(page).first()).toHaveClass(/is-folded/u);
	await toggle(page).first().locator('.toggle-arrow').click();
	await page.reload();
	await expect(toggle(page)).toHaveCount(2);
	await expect(editor(page).getByText('第一步。')).toBeVisible();
	expect(savedMarkdown()).toBe(before);
});

test('what would make a block of a line is plain words in a title; ↩ and ⌫ keep formats', async ({ page }) => {
	appendToFixture(`\n${written('题')}\n\n后文。\n`);
	await openRetainNote(page);
	for (const typed of ['# ', '- ', '1. ', '> ', '``` ', '[] ', '--- ', '$$ ']) {
		await inTitle(page);
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.type(`${typed}字`);
		await expect(title(page), typed).toHaveCount(1);
		await expect(title(page), typed).toContainText('字');
		await expect(toggle(page).locator('.toggle-body > *'), typed).toHaveCount(2);
	}
	await inTitle(page);
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('甲**乙丙**');
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.press('Enter');
	await expect(title(page)).toHaveText('甲乙');
	expect(await save(page)).toContain('<details>\n<summary>甲<strong>乙</strong></summary>\n\n**丙**\n\n内容。\n\n</details>');
	await title(page).click();
	await page.keyboard.press('Home');
	await page.keyboard.press('Backspace');
	expect(await save(page)).toContain('\n甲**乙**\n\n**丙**\n\n内容。\n\n后文。');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(title(page)).toHaveText('甲乙');
});

test('pasted in a title, words go in it with their formats and blocks go under it; copied out, a toggle is whole', async ({ page }) => {
	appendToFixture(`\n复制**这**行。\n\n${written('题<strong>粗</strong>')}\n\n最后。\n`);
	await openRetainNote(page);
	const paste = (text: string, html: string) =>
		editor(page).evaluate(
			(root, [plain, rich]) => {
				const data = new DataTransfer();
				data.setData('text/plain', plain!);
				if (rich) data.setData('text/html', rich);
				root.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
			},
			[text, html],
		);
	await inTitle(page);
	await paste('斜体', '<p>斜<em>体</em></p>');
	await expect(title(page)).toHaveText('题粗斜体');
	await expect(title(page).locator('em')).toHaveText('体');
	await paste('# 大\n\n段落\n\n- 项', '');
	await expect(title(page)).toHaveCount(1);
	await expect(title(page)).toHaveText('题粗斜体');
	await expect(toggle(page).locator('h1')).toHaveText('大');
	await expect(toggle(page).locator('li')).toHaveText('项');

	// The whole toggle, copied and pasted at the end.
	await inTitle(page);
	await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+c');
	await editor(page).getByText('最后。', { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ControlOrMeta+v');
	await expect(title(page)).toHaveCount(2);
	await expect(title(page).last()).toHaveText('题粗斜体');
	const saved = await save(page);
	expect(saved.match(/<summary>题<strong>粗<\/strong>斜<em>体<\/em><\/summary>/gu)).toHaveLength(2);
});

test('a title empty says what it is; its handle and its menu are the toggle’s; on a phone’s width it wraps', async ({ page }) => {
	appendToFixture(`\n${written('')}\n\n${written('一个很长很长的标题'.repeat(8))}\n`);
	await page.setViewportSize({ width: 390, height: 800 });
	await openRetainNote(page);
	await expect(title(page).first()).toHaveAttribute('data-word', '折叠块');
	const box = (await title(page).nth(1).boundingBox())!;
	expect(box.height).toBeGreaterThan(40);
	expect(box.x + box.width).toBeLessThanOrEqual(390);
	const mac = await page.evaluate(() => navigator.platform.includes('Mac'));
	await title(page).nth(1).click();
	await page.keyboard.press(`${mac ? 'Meta+Alt' : 'Control+Shift'}+Digit0`);
	await expect(toggle(page)).toHaveCount(1);
	expect(await save(page)).toContain(`\n${'一个很长很长的标题'.repeat(8)}\n\n内容。\n`);
});

test('[[ in a title links a page; / there is a letter', async ({ page }) => {
	appendToFixture(`\n${written('见')}\n`);
	await openRetainNote(page);
	await inTitle(page);
	await page.keyboard.type('a/b [[');
	await page.locator('#quick-find-input').fill('夹具');
	await expect(page.locator('#quick-find-dialog .quick-find-item').first()).toContainText('RetainNote 测试夹具');
	await page.keyboard.press('Enter');
	await expect(title(page).locator('a')).toHaveCount(1);
	await expect(title(page)).toHaveCount(1);
	expect(await save(page)).toMatch(/<summary>见a\/b <a href="\/(?:blog|wiki)\/[^"]+\/">RetainNote 测试夹具<\/a><\/summary>\n\n内容。/u);
});
