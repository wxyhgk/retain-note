import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, openSettings, resetFixture } from './retainnote.ts';

// 设置 › AI › 用量's charts (after Kettu's usage page): the trend stacked by AI or model, by the hour, day, week or month,
// in tokens, turns or cost, with its tooltip and legend; the year's days and streaks; the hours of the day; the export.
// From usage lines written for the test into the server's own copy of the project (never the author's usage file).

test.skip(!process.env.E2E_ROOT_PARENT, 'needs E2E_ISOLATED=1');

const usageFile = () => join(process.env.E2E_ROOT_PARENT!, basename(fileURLToPath(new URL('../..', import.meta.url))), '.retainnote-cache', 'ai-usage.jsonl');
const DAY = 24 * 3600 * 1000;

/** The test's usage: today and yesterday, three, twenty and two hundred days ago; written in place of what was there. */
function writeUsage(now: number): void {
	const line = (daysAgo: number, entry: Record<string, unknown>) => JSON.stringify({ at: new Date(now - daysAgo * DAY).toISOString(), turn: true, ...entry });
	const lines = [
		line(0, { conversation: 'a', agent: 'claude', agentName: 'Claude', model: 'sonnet', input: 600, output: 400, cost: 0.5, currency: 'USD' }),
		line(1, { conversation: 'b', agent: 'pi', agentName: 'pi', model: 'deepseek-chat', input: 400 }),
		line(3, { conversation: 'c', agent: 'claude', agentName: 'Claude', model: 'sonnet', input: 500 }),
		line(20, { conversation: 'd', agent: 'pi', agentName: 'pi', model: 'deepseek-chat', input: 300 }),
		line(200, { conversation: 'e', agent: 'codex', agentName: 'Codex', model: 'gpt-5', input: 7 }),
	];
	mkdirSync(join(usageFile(), '..'), { recursive: true });
	writeFileSync(usageFile(), `${lines.join('\n')}\n`);
}

const legend = (usage: Locator) => usage.locator('#usage-trend .rn-usage-legend-item');
const choose = (usage: Locator, choice: string, value: string) => usage.locator(`[data-choice="${choice}"] [data-value="${value}"]`).click();

/** The pointer over the trend's bar `index` (its top segment). */
async function hoverBar(page: Page, usage: Locator, index: number): Promise<void> {
	const box = (await usage.locator(`#usage-trend [data-bar="${index}"]`).last().boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + Math.min(4, box.height / 2));
}

test.beforeEach(() => resetFixture());

test('the trend: stacked by AI per day, its legend with totals hides a series, a bar read on hover; turns, models, hours', async ({ page }) => {
	// A second past the minute, so that "today" is not lost across midnight in the moment of writing.
	writeUsage(Date.now() - 1000);
	await openRetainNote(page);
	const usage = (await openSettings(page, 'ai-usage')).locator('#usage-settings');
	const trend = usage.locator('#usage-trend');
	await expect(trend).toHaveAttribute('data-unit', 'day');
	// The series, the most tokens ever first: Claude, then pi (Codex used nothing in these 7 days).
	await expect(legend(usage)).toHaveText(['Claude1,500', 'pi400']);
	await expect(usage.locator('[data-choice="unit"] [data-value]')).toHaveText(['时', '日']);
	// Today's bar, the last of seven: Claude's 1,000 tokens.
	await hoverBar(page, usage, 6);
	const tip = page.locator('.rn-usage-tip');
	await expect(tip).toContainText('Claude');
	await expect(tip).toContainText('1,000');
	await page.mouse.move(0, 0);
	await expect(tip).toHaveCount(0);

	// Claude hidden: its bars gone, pi's left; shown again.
	const bars = trend.locator('[data-bar]');
	await expect(bars).toHaveCount(3);
	await legend(usage).filter({ hasText: 'Claude' }).click();
	await expect(legend(usage).filter({ hasText: 'Claude' })).toHaveAttribute('aria-pressed', 'false');
	await expect(bars).toHaveCount(1);
	await legend(usage).filter({ hasText: 'Claude' }).click();
	await expect(bars).toHaveCount(3);

	// In turns; in cost (only Claude's said one).
	await choose(usage, 'metric', 'turns');
	await expect(trend).toHaveAttribute('data-metric', 'turns');
	await expect(legend(usage)).toHaveText(['Claude2 轮', 'pi1 轮']);
	await choose(usage, 'metric', 'cost');
	await expect(legend(usage)).toHaveText(['Claude$0.50']);
	await choose(usage, 'metric', 'tokens');

	// By model.
	await choose(usage, 'group', 'model');
	await expect(legend(usage)).toHaveText(['sonnet1,500', 'deepseek-chat400']);
	await choose(usage, 'group', 'agent');

	// By the hour: 7 × 24 slots, the same three hours drawn, "now" marked.
	await choose(usage, 'unit', 'hour');
	await expect(trend).toHaveAttribute('data-unit', 'hour');
	await expect(bars).toHaveCount(3);
	await expect(trend.locator('.rn-usage-now')).toBeVisible();

	// 30 days: pi's of twenty days ago in; by the day or the week, the hour no longer offered (taken back to the day).
	await usage.locator('[data-range="30d"]').click();
	await expect(usage.locator('[data-choice="unit"] [data-value]')).toHaveText(['日', '周']);
	await expect(trend).toHaveAttribute('data-unit', 'day');
	await expect(legend(usage)).toHaveText(['Claude1,500', 'pi700']);
	await choose(usage, 'unit', 'week');
	await expect(trend).toHaveAttribute('data-unit', 'week');
});

test('the year: a day per cell, the days outside the range gray, the streaks; the hours of the day; no weekday grid twice', async ({ page }) => {
	const now = Date.now() - 1000;
	writeUsage(now);
	await openRetainNote(page);
	const usage = (await openSettings(page, 'ai-usage')).locator('#usage-settings');
	const heatmap = usage.locator('#usage-heatmap');
	await expect(heatmap.locator('[data-today]')).not.toHaveAttribute('data-v', '0');
	// Five days used in the year; twenty and two hundred days ago are outside the 7 days, so gray.
	await expect(usage.locator('#usage-activity [data-stat="active"] dd')).toHaveText(/^5\//u);
	await expect(heatmap.locator('[data-out]')).toHaveCount(2);
	await expect(usage.locator('#usage-activity [data-stat="current"] dd')).toHaveText('2 天');
	await expect(usage.locator('#usage-activity [data-stat="longest"] dd')).toHaveText(/^2 天/u);
	// A day read on hover.
	await heatmap.locator('[data-today]').hover();
	await expect(page.locator('.rn-usage-tip')).toContainText('1,000');
	// All of it: none gray.
	await usage.locator('[data-range="all"]').click();
	await expect(heatmap.locator('[data-out]')).toHaveCount(0);

	// The hours of the day: this hour has some (in the range), read on hover.
	const hour = new Date(now).getHours();
	const bar = usage.locator(`#usage-hours [data-hour="${hour}"]`);
	await expect(bar).not.toHaveAttribute('data-value', '0');
	await bar.hover();
	await expect(page.locator('.rn-usage-tip')).toContainText(/\d/u);
	// The weekday × hour grid of before is gone (the year has the weekdays, this the hours).
	await expect(usage.locator('[data-count]')).toHaveCount(0);
});

test('导出: the range as CSV and as JSON, downloaded', async ({ page }) => {
	writeUsage(Date.now() - 1000);
	await openRetainNote(page);
	const usage = (await openSettings(page, 'ai-usage')).locator('#usage-settings');
	await expect(legend(usage)).toHaveCount(2);

	const csvSaved = page.waitForEvent('download');
	await usage.locator('#usage-export').click();
	await page.getByRole('menuitem', { name: '导出 CSV（表格）' }).click();
	const csv = await csvSaved;
	expect(csv.suggestedFilename()).toMatch(/^retainnote-usage-\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d\.csv$/u);
	const lines = readFileSync((await csv.path())!, 'utf8').replace(/^﻿/u, '').trimEnd().split('\r\n');
	expect(lines[0]).toBe('section,name,key,agents,total_tokens,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,turns,cost_usd,share_percent');
	expect(lines[1]).toMatch(/^summary,RetainNote,[\d-]+\.\.[\d-]+,Claude; pi,1900,1500,400,0,0,3,0\.5,100$/u);
	expect(lines.filter((line) => line.startsWith('agent,')).map((line) => line.split(',')[1])).toEqual(['Claude', 'pi']);
	expect(lines.filter((line) => line.startsWith('daily,'))).toHaveLength(3);

	// The menu gone (it springs out) before it is opened again; the toast says where the file went.
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(page.getByText(/^已导出 retainnote-usage-.+\.csv/u)).toBeVisible();
	const jsonSaved = page.waitForEvent('download');
	await usage.locator('#usage-export').click();
	await page.getByRole('menuitem', { name: '导出 JSON（完整统计）' }).click();
	const json = JSON.parse(readFileSync((await (await jsonSaved).path())!, 'utf8'));
	expect(json.totals.tokens).toBe(1900);
	expect(json.breakdowns.models.map((row: { name: string }) => row.name)).toEqual(['sonnet', 'deepseek-chat']);
	expect(json.timeOfDay).toHaveLength(24);
});
