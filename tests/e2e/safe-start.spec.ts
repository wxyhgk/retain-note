import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

import { editor, openSettings, openRetainNote, resetFixture, savedMarkdown, saveStatus, scienceBlock } from './retainnote.ts';

// The least start (safe-mode.ts, plugins.ts): whatever the plugins have become, the RetainNote opens and articles can be
// written. A plugin that cannot load is that plugin failed, said why; 安全模式 loads none.

const root = () => join(process.env.E2E_ROOT_PARENT!, basename(fileURLToPath(new URL('../..', import.meta.url))));

test.beforeEach(() => resetFixture());

for (const [kind, code, why] of [
	['syntax', "export const name = 'broken'; export function apply( {", /broken-syntax.*载入失败/u],
	['throws', "throw new Error('插件一载入就出错'); export const name = 'x'; export function apply() {}", /broken-throws.*插件一载入就出错/u],
	['hangs', "await new Promise(() => {}); export const name = 'x'; export function apply() {}", /broken-hangs.*秒内没有载入完/u],
] as const) {
	test(`a plugin that ${kind === 'syntax' ? 'has a mistake in it' : kind === 'throws' ? 'throws as it loads' : 'never finishes loading'}: the RetainNote opens, the others work, it is said why`, async ({ page }) => {
		test.setTimeout(60_000);
		const folder = join(root(), 'plugins', `broken-${kind}`);
		mkdirSync(folder, { recursive: true });
		writeFileSync(join(folder, 'retainnote.ts'), code);
		try {
			// openRetainNote waits for the molecules too: another plugin, working.
			await openRetainNote(page);
			await expect(page.locator('.retainnote-toast', { hasText: why })).toBeVisible({ timeout: 20_000 });
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
}

test('安全模式 (?safe): no plugins, a bar says so; the article is written and saved; 正常启动 brings them back', async ({ page }) => {
	await page.goto('/retainnote?article=retainnote-fixture&safe');
	await expect(page.locator('#safe-mode-bar')).toContainText('安全模式：这次没有载入插件');
	await expect(page.locator('#save-status')).toHaveText('已载入');
	// The molecules are a plugin's: not drawn.
	await expect(scienceBlock(page, 'SMILES').locator('.science-block-preview svg')).toHaveCount(0);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('安全模式里写的。');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	expect(savedMarkdown()).toContain('结尾段落。安全模式里写的。');
	await page.locator('#safe-mode-bar').getByRole('button', { name: '正常启动' }).click();
	await expect(scienceBlock(page, 'SMILES').locator('.science-block-preview svg')).toBeVisible();
	await expect(page.locator('#safe-mode-bar')).toHaveCount(0);
});

test('after two starts that did not finish, the next is safe by itself', async ({ page }) => {
	await openRetainNote(page);
	await page.evaluate(() => localStorage.setItem('retainnote.unfinishedStarts', JSON.stringify({ count: 2, at: Date.now() })));
	await page.reload();
	await expect(page.locator('#safe-mode-bar')).toContainText('前两次都没能启动完');
	await expect(page.locator('#save-status')).toHaveText('已载入');
	// That start finished: the next is as usual.
	await page.goto('/retainnote?article=retainnote-fixture');
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await expect(page.locator('#safe-mode-bar')).toHaveCount(0);
});

test('出错记录: an error nothing caught is told to the server once, counted again, shown in 设置 › 诊断, copied, cleared', async ({ page }) => {
	await openRetainNote(page);
	await page.request.delete('/api/retainnote/page-errors');
	// Thrown from the same place of the code (a stack as a file's: the same in each load of the page).
	const thrown = () => page.evaluate(() => {
		const error = Object.assign(new Error('e2e 没人接住的错误'), { stack: 'Error: e2e 没人接住的错误\n    at draw (http://127.0.0.1/src/retainnote/x.ts?t=1:3:9)' });
		for (let time = 0; time < 2; time += 1) window.dispatchEvent(new ErrorEvent('error', { message: error.message, error }));
	});
	await thrown();
	await page.evaluate(() => void Promise.reject(new Error('e2e 没人等的失败')));
	// Each different one once a load of the page.
	await expect.poll(async () => (await (await page.request.get('/api/retainnote/page-errors')).json()).errors.map((error: { message: string }) => error.message).sort()).toEqual(['e2e 没人接住的错误', 'e2e 没人等的失败']);
	// Again after a reload: counted, not kept twice.
	await page.reload();
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await thrown();
	await expect.poll(async () => (await (await page.request.get('/api/retainnote/page-errors')).json()).errors.find((error: { message: string }) => error.message === 'e2e 没人接住的错误')?.count).toBe(2);

	const shown = await openSettings(page, 'upkeep-errors');
	const kept = shown.locator('.page-error', { hasText: 'e2e 没人接住的错误' });
	await expect(kept).toContainText('出错 · retainnote · 2 次');
	await expect(shown.locator('.page-error', { hasText: 'e2e 没人等的失败' })).toContainText('没人处理的失败');
	await kept.getByRole('button').click();
	await expect(kept.locator('pre')).toContainText('at draw (http://127.0.0.1/src/retainnote/x.ts?t=1:3:9)');
	await shown.getByRole('button', { name: '清空' }).click();
	await page.locator('#ask-confirm [data-confirm="yes"]').click();
	await expect(shown).toContainText('没有出错记录。');
});

test('the page code does not run: a screen offers 重新加载 and 最小启动 instead of a dead page', async ({ page }) => {
	test.setTimeout(60_000);
	await page.request.delete('/api/retainnote/page-errors');
	await page.route(/\/src\/retainnote\/main\.ts/u, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: "throw new Error('e2e 页面的代码坏了');" }));
	await page.goto('/retainnote?article=retainnote-fixture');
	const trouble = page.locator('#start-trouble');
	await expect(trouble).toContainText('RetainNote 没能启动完', { timeout: 15_000 });
	await expect(trouble).toContainText('e2e 页面的代码坏了');
	// Told too.
	expect((await (await page.request.get('/api/retainnote/page-errors')).json()).errors.map((error: { message: string }) => error.message)).toContain('e2e 页面的代码坏了');
	// 最小启动, the code mended meanwhile: the page in 安全模式, the screen gone.
	await page.unroute(/\/src\/retainnote\/main\.ts/u);
	await trouble.getByRole('button', { name: '最小启动' }).click();
	await expect(page.locator('#safe-mode-bar')).toContainText('安全模式');
	await expect(page.locator('#save-status')).toHaveText('已载入');
	await expect(trouble).toHaveCount(0);
	expect(new URL(page.url()).searchParams.get('safe')).toBe('1');
});

test('a page that runs is never covered: no screen, however long it is open', async ({ page }) => {
	await openRetainNote(page);
	await page.evaluate(() => window.setTimeout(() => {
		throw new Error('e2e 启动以后的错误');
	}));
	await page.waitForTimeout(7000);
	await expect(page.locator('#start-trouble')).toHaveCount(0);
	await expect(page.locator('html')).toHaveAttribute('data-running', '');
});

test('a part of the page React gives up drawing: told, and in its place a note to load the page again, not a blank', async ({ page }) => {
	await openRetainNote(page);
	await page.request.delete('/api/retainnote/page-errors');
	// A message the toast cannot draw (an object): what React draws over the page gives up.
	await page.evaluate(async () => {
		const { showToast } = await import(/* @vite-ignore */ '/src/retainnote/common/toast.ts' as string);
		showToast({ not: 'text' });
	});
	const note = page.locator('#ui-layer .retainnote-broken-part');
	await expect(note).toContainText('这一块出错了');
	await expect(note.getByRole('button', { name: '重新加载' })).toBeVisible();
	await expect.poll(async () => (await (await page.request.get('/api/retainnote/page-errors')).json()).errors.map((error: { kind: string; where: string }) => `${error.kind} ${error.where}`)).toContain('react #ui-layer');
	// The rest of the page goes on: the article is still written.
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.type('还能写。');
	await expect(editor(page)).toContainText('结尾段落。还能写。');
});
