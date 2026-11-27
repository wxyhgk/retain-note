import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { openSettings, openRetainNote, resetFixture } from './retainnote.ts';

// 语言: the RetainNote's, chosen in its settings (or the system's); the page and what the server says are in it.

const settingsFile = () => join(process.env.RETAINNOTE_BLOG_DIR!, '.retainnote-settings.json');
const savedLocale = () => {
	try {
		return JSON.parse(readFileSync(settingsFile(), 'utf8')).locale;
	} catch {
		return undefined;
	}
};

test.beforeEach(() => resetFixture());

test('语言 is chosen in the settings (no 保存: chosen, it is so), kept there, and the page loads again in it', async ({ page }) => {
	await openRetainNote(page);
	await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
	// Every request says the page's language, for the server to answer in it.
	expect((await page.context().cookies()).find((cookie) => cookie.name === 'retainnote-locale')?.value).toBe('zh-CN');

	await openSettings(page, 'locale');
	const select = page.locator('#retainnote-locale');
	await expect(select).toHaveValue('system');
	await expect(select.locator('option')).toHaveText(['跟随系统', '中文']);
	await Promise.all([page.waitForEvent('load'), select.selectOption('zh-CN')]);
	expect(savedLocale()).toBe('zh-CN');
	await expect(page.locator('html')).toHaveAttribute('data-retainnote-locale', 'zh-CN');

	await openSettings(page, 'locale');
	await expect(page.locator('#retainnote-locale')).toHaveValue('zh-CN');
	await Promise.all([page.waitForEvent('load'), page.locator('#retainnote-locale').selectOption('system')]);
	expect(savedLocale()).toBeUndefined();
});

test('the server says why it cannot, in the language asked', async ({ page }) => {
	await openRetainNote(page);
	const answer = await page.evaluate(async () => {
		const response = await fetch('/api/retainnote/settings/locale', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locale: 'xx' }) });
		return { status: response.status, body: await response.json() };
	});
	expect(answer).toEqual({ status: 400, body: { error: '没有这种语言' } });
});
