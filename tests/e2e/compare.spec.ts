import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture, writeFixtureFile } from './retainnote.ts';

test.beforeEach(() => resetFixture());

test('a comparison displays changed bond lengths and marks the selected pair', async ({ page }) => {
	writeFixtureFile('assets/reference structure.xyz', '2\nReference\nH 0 0 0\nH 0.740 0 0\n');
	writeFixtureFile('assets/target.xyz', '2\nComparison\nH 1 1 0\nH 1.900 1 0\n');
	appendToFixture('\n```compare\n@file ./assets/reference structure.xyz\n@file ./assets/target.xyz\n```\n');
	await openRetainNote(page);
	const card = editor(page).locator('.note-compare');
	await expect(card).toContainText('reference structure.xyz / target.xyz');
	await card.getByRole('button', { name: '叠加比较结构' }).click();
	const sheet = page.locator('.block-sheet');
	const row = sheet.locator('.compare-bonds tbody tr');
	await expect(row.locator('td')).toHaveText(['0.740', '0.900', '+0.160']);
	const canvases = sheet.locator('.compare-stage canvas');
	await expect(canvases).toHaveCount(2);
	const surfaces = () => canvases.evaluateAll((nodes: HTMLCanvasElement[]) => nodes.map((canvas) => canvas.toDataURL()));
	await expect.poll(surfaces).toHaveLength(2);
	const before = await surfaces();
	const mark = row.getByRole('button', { name: 'H1–H2' });
	await mark.click();
	await expect(mark).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(async () => (await surfaces()).map((image, index) => image !== before[index])).toEqual([true, true]);
	await mark.click();
	await expect(mark).toHaveAttribute('aria-pressed', 'false');
	await expect.poll(surfaces).toEqual(before);
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
	await card.getByRole('button', { name: '叠加比较结构' }).click();
	await expect(row).toBeVisible();
});

test('a malformed pair is explained in the comparison panel', async ({ page }) => {
	writeFixtureFile('assets/r.xyz', '2\nReference\nC 0 0 0\nH 1 0 0\n');
	writeFixtureFile('assets/t.xyz', '2\nTarget\nH 0 0 0\nC 1 0 0\n');
	appendToFixture('\n```compare\n@file ./assets/r.xyz\n@file ./assets/t.xyz\n```\n');
	await openRetainNote(page);
	await editor(page).locator('.note-compare').getByRole('button', { name: '叠加比较结构' }).click();
	await expect(page.locator('.block-sheet').getByRole('alert')).toHaveText('第 1 个原子的元素不一致（C / H）');
});
