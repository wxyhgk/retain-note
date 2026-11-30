import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { FakeEmbeddings } from '../../src/retainnote/server/semantic/fake-embeddings.mjs';
import { editor, openSettings, openRetainNote, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// 按意思搜 (server/semantic/): ⌘K's 按意思, no model set and then one set in 设置 › AI › 按意思搜, the notes indexed in the
// background, a passage found by its meaning and opened at its heading. The embeddings service is a stand-in on this
// machine (fake-embeddings.mjs: vectors from the words' hashes), never a real one.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const PAGE = 'semantic-search-page';
let service: FakeEmbeddings;

test.beforeEach(async () => {
	resetFixture();
	service = await new FakeEmbeddings({ dims: 2048 }).start();
	writeArticle(
		PAGE,
		[
			'---',
			'title: 过渡态搜索',
			'draft: true',
			'---',
			'',
			'## 初猜结构',
			'',
			'先用 xtb 扫描反应坐标，取能量最高点作为初猜。',
			'',
			...Array.from({ length: 12 }, (_v, n) => `第 ${n + 1} 步的记录：结构和能量都存在 scan 文件夹里。\n`),
			'## 频率验证',
			'',
			'过渡态应当只有一个虚频，虚频的振动方向对应反应坐标。',
		].join('\n'),
	);
});

test.afterEach(async () => {
	await service.stop();
	removeArticle(PAGE);
	const kept = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {};
	delete kept.embeddings;
	writeFileSync(settingsFile(), JSON.stringify(kept));
});

test('⌘K 按意思: with no model set it says so and leads to the setting; set, a passage found by meaning opens at its heading', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#open-search').click();
	const find = page.locator('#quick-find-dialog');
	await expect(find.locator('#quick-find-meaning')).toHaveAttribute('aria-pressed', 'false');
	// Tab in the field: by meaning.
	await find.locator('#quick-find-input').fill('怎么确认找到的是过渡态');
	await find.locator('#quick-find-input').press('Tab');
	await expect(find.locator('#quick-find-meaning')).toHaveAttribute('aria-pressed', 'true');
	await expect(find.locator('.quick-find-item').first()).toContainText('按意思搜还没有设置向量模型');
	await page.keyboard.press('Enter');
	const shown = page.locator('#settings-ai-search');
	await expect(shown).toBeVisible();
	// openSettings('ai-search'): 设置 › AI, 按意思搜 chosen at the foot of its list.
	await expect(page.locator('#settings-dialog nav [data-section="ai"]')).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('#settings-dialog [data-config-key="ai-search"]')).toHaveAttribute('aria-current', 'true');

	await shown.locator('#semantic-base-url').fill(service.baseUrl);
	await shown.locator('#semantic-model').fill('fake-bge');
	await shown.locator('#semantic-settings-save').click();
	await expect(shown.locator('#semantic-settings-status')).toHaveText(/已保存/u);
	// Indexed in the background: the settings follow it to the end.
	await expect(shown.locator('#semantic-index-status')).toHaveText(/已索引 \d+ 个页面、文件和对话/u, { timeout: 20_000 });
	expect(service.models.every((model) => model === 'fake-bge')).toBe(true);
	expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).embeddings).toEqual({ baseUrl: service.baseUrl, model: 'fake-bge' });
	await page.keyboard.press('Escape');

	await page.locator('#open-search').click();
	await find.locator('#quick-find-meaning').click();
	await find.locator('#quick-find-input').fill('虚频 过渡态');
	const first = find.locator('.quick-find-item').first();
	await expect(first.locator('.quick-find-title')).toHaveText('过渡态搜索 › 频率验证');
	await expect(first.locator('.quick-find-snippet')).toContainText('只有一个虚频');
	await page.keyboard.press('Enter');
	await expect(find).toBeHidden();
	// The page opened, its heading brought into view and marked a moment.
	const heading = editor(page).locator('h2', { hasText: '频率验证' });
	await expect(heading).toBeInViewport();
	await expect(page.locator('.search-flash')).toBeVisible();
});
