import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { appendToFixture, openFunction, openRetainNote, resetFixture, writeFixtureFile } from './retainnote.ts';

const fixtures = new URL('../../packages/compute/test/fixtures/qc/', import.meta.url);
const appId = 'calculation-workbench';
const appName = '算例对比看板';

test('the calculation workbench imports, compares, and exposes saved results to the control tree', async ({ page }) => {
	resetFixture();
	const [gaussian, orca, stopped] = await Promise.all(['co2-g16.log', 'co2-orca.out', 'co2-maxcycles-g16.log'].map((file) => readFile(new URL(file, fixtures), 'utf8')));
	writeFixtureFile('assets/co2.log', gaussian);
	appendToFixture('\n```qc\n@file ./assets/co2.log\n```\n');
	await openRetainNote(page);

	const app = page.locator('.mini-app-window[data-app="calculation-workbench"]');
	const openApp = async () => {
		await openFunction(page, '#open-apps');
		await page.locator('.app-card', { has: page.getByText(appName, { exact: true }) }).locator('.app-card-window').click();
		return app.frameLocator('iframe');
	};
	const close = () => app.getByRole('button', { name: '关闭 ' + appName }).click();
	const frame = await openApp();
	await expect(frame.getByRole('heading', { name: appName })).toBeVisible();
	await app.getByTitle('看源码、让 AI 改、检查点').click();
	await page.getByText('打开页面：导入算例', { exact: true }).click();
	await frame.getByRole('button', { name: '读取当前文章的附件' }).click();
	await frame.getByRole('checkbox', { name: 'assets/co2.log' }).check();
	await frame.getByLabel('比较组（可选）').fill('CO₂ 对照');
	// Change the final SCF energy for a deterministic relative-energy fixture.
	await frame.getByLabel('本机 Gaussian / ORCA 输出').setInputFiles([
		{ name: 'variant.log', mimeType: 'text/plain', buffer: Buffer.from(gaussian.replaceAll('-188.443036690', '-188.442036690')) },
		{ name: 'orca.out', mimeType: 'text/plain', buffer: Buffer.from(orca) },
		{ name: 'stopped.log', mimeType: 'text/plain', buffer: Buffer.from(stopped) },
		{ name: 'invalid.log', mimeType: 'text/plain', buffer: Buffer.from('not a calculation output') },
	]);
	await frame.getByRole('button', { name: '导入所选文件' }).click();
	await expect(frame.getByRole('status')).toHaveText('已导入 4 个算例');
	await expect(frame.getByRole('alert')).toContainText('invalid.log');
	await frame.getByRole('link', { name: '对比看板' }).click();
	const relative = frame.getByRole('list', { name: '相对电子能量（kcal/mol）' });
	await expect(relative.getByRole('listitem')).toHaveCount(2);
	await expect(relative).toContainText('co2.log');
	await expect(relative).toContainText('variant.log');
	await expect(relative).toContainText('0.63 kcal/mol');
	await frame.getByLabel('筛选状态').selectOption('issues');
	await expect(frame.getByRole('row')).toHaveCount(2);
	await expect(frame.getByRole('row').last()).toContainText('stopped.log');
	await frame.getByLabel('筛选状态').selectOption('all');
	await frame.getByRole('button', { name: 'RetainNote 测试夹具', exact: true }).click();
	await expect(page.locator('.retainnote-shell')).toHaveAttribute('data-view', 'editor');
	await close();
	await expect(app).toHaveCount(0);

	const control = await page.request.post('/api/retainnote/control-tree/read', { data: { path: '/apps/' + appId + '/board' } });
	expect(control.status()).toBe(200);
	const board = await control.json();
	expect(board.cases).toHaveLength(4);
	expect(board.cases).toContainEqual(expect.objectContaining({ name: 'co2.log', source: expect.objectContaining({ path: 'assets/co2.log' }) }));
	expect(board.comparisons).toHaveLength(1);
	expect(board.comparisons[0].members[1].deltaKcal).toBeCloseTo(0.627509474, 7);

	const reopened = await openApp();
	await expect(reopened.getByText('算例 · 4')).toBeVisible();
	await reopened.getByLabel('比较组 variant.log', { exact: true }).fill('过期改动');

	// Another app window has saved a group change since this board was opened.
	const storagePath = '/api/retainnote/apps/' + appId + '/data/json/board';
	const saved = await (await page.request.get(storagePath)).json();
	const expected = { ...saved.value, cases: saved.value.cases.map((result: { name: string }) =>
		result.name === 'orca.out' ? { ...result, group: '另一窗口修改' } : result),
	};
	expect((await page.request.put(storagePath, { data: { value: expected, expectedRevision: saved.revision } })).ok()).toBe(true);
	await reopened.getByRole('row', { name: /variant\.log/ }).getByRole('button', { name: '保存' }).click();
	await expect(reopened.getByRole('alert')).toContainText('看板版本已变化');
	await expect(reopened.getByLabel('比较组 orca.out', { exact: true })).toHaveValue('另一窗口修改');
	expect((await (await page.request.get(storagePath)).json()).value).toEqual(expected);

	await reopened.getByRole('link', { name: '导入算例' }).click();
	await reopened.getByRole('button', { name: '读取当前文章的附件' }).click();
	await reopened.getByRole('checkbox', { name: 'assets/co2.log' }).check();
	await reopened.getByRole('button', { name: '导入所选文件' }).click();
	await expect(reopened.getByRole('status')).toHaveText('已导入 1 个算例');
	expect((await (await page.request.get(storagePath)).json()).value).toEqual(expected);
});
