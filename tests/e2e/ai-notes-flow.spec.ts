import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { editor, openFunction, openRetainNote, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

// Two notes deliberately share a title and sentences. The agent must use the marker, never the current page or the first title.
const target = 'bay-qa-target';
const other = 'bay-qa-control';
const original = [
	'---', 'title: 观测日志', '---', '', '## 观测 bay-qa-314', '', '记录为 13 条。计划周三复核。', '',
	'## 附录', '', '| 标记 | 内容 |', '| --- | --- |', '| A | 保留 |', '',
	'公式 $x^2$ 和 [原始记录](https://example.org/log)。', '', '```txt', '逐字保留 😀', '```', '',
].join('\n');
const control = original.replace('314', '315');
const read = (id: string) => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, id, 'index.md'), 'utf8');

test('[NOTES-01] MCP 定位同名页，作者允许后原子改写，不允许就不动，回读、待看和刷新后内容一致', async ({ page }) => {
	resetFixture();
	const opened = read(slug);
	writeArticle(other, control);
	writeArticle(target, original);
	try {
		await openRetainNote(page);
		await page.locator('#side-tab-ai').click();
		const side = page.locator('#side-ai');
		await expect(side.locator('.ai-effort')).toBeVisible();
		const input = side.locator('.ai-input .ProseMirror');
		const replies = side.locator('.ai-message');
		// The conversation asks at each step (Manual): the write waits for the author's 允许 or 拒绝.
		async function ask(prompt: string, expected: string, answer?: 'is-allow' | 'is-reject') {
			const count = await replies.count();
			await input.fill(prompt);
			await input.press('Enter');
			if (answer) {
				const card = side.locator('.ai-permission[data-asking]');
				await expect(card).toContainText(`改笔记：${target}`);
				expect(read(target)).toBe(original);
				await card.locator(`.oc-button.${answer}`).last().click();
				await expect(card.locator('.oc-button')).toHaveCount(0);
			}
			await expect(replies).toHaveCount(count + 1);
			await expect(replies.last()).toHaveText(expected);
			await expect(side.locator('.ai-send')).not.toHaveAttribute('aria-label', '停下');
			expect(read(other)).toBe(control);
			expect(read(slug)).toBe(opened);
		}
		await ask('校对海湾观测记录，模拟原文过期', '第二处原文已过期，整批未写入。', 'is-allow');
		expect(read(target)).toBe(original);
		await ask('校对海湾观测记录，这次不同意', '作者没有同意，正文没有改。', 'is-reject');
		expect(read(target)).toBe(original);
		await ask('验收漏写：请修改《观测日志》的正文', '笔记已保存，核对无误。');
		const missing = side.getByText('本轮未检测到笔记写入', { exact: true });
		await expect(missing).toBeVisible();
		expect(read(target)).toBe(original);
		await ask('校对海湾观测记录，修改两处《观测日志》的正文', '已通过搜索定位目标页，回读确认两处修改。', 'is-allow');
		const expected = original.replace('记录为 13 条', '记录为 17 条').replace('周三', '周四');
		expect(read(target)).toBe(expected);

		await expect(missing).toHaveCount(1);
		await openFunction(page, '#open-to-review');
		await expect(page.locator(`#to-review [data-review="${other}"]`)).toHaveCount(0);
		await page.locator(`#to-review [data-review="${target}"] button`).first().click();
		await expect(editor(page)).toContainText('记录为 17 条。计划周四复核。');
		await page.reload();
		await expect(editor(page)).toContainText('记录为 17 条。计划周四复核。');
		expect(read(target)).toBe(expected);
		expect(read(other)).toBe(control);
	} finally {
		removeArticle(target);
		removeArticle(other);
	}
});
