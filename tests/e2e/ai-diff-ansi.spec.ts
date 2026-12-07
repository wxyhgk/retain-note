import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * In the AI panel's timeline (after Kettu's, AGPL-3.0, the author allows it; THIRD_PARTY_NOTICES.md): an edit's lines
 * changed into others with the words that changed marked (one word of a long paragraph, not all of it lit), and a
 * command's printing in its colours, in either theme, copied as plain text.
 */

const pane = (page: Page) => page.locator('#side-ai');
const esc = String.fromCharCode(27);
const id = 'chat-20261207-090000';
const title = '改动和颜色';
const before = `${'密度泛函理论用电子密度代替多电子波函数，'.repeat(6)}把能量写成密度的泛函。`;
const after = `${'密度泛函理论用电子密度代替多电子波函数，'.repeat(6)}把总能写成密度的泛函。`;
const printed = `${esc}[1m${esc}[32m✓ 12 passed${esc}[0m\n${esc}[31m✗ 1 failed${esc}[0m: see ${esc}[36mtests/a.test.ts${esc}[0m\n${esc}[2mdone in 1.2s${esc}[0m\n`;

function conversation(): void {
	const folder = join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, id);
	const cwd = process.env.RETAINNOTE_BLOG_DIR!;
	const start = Date.parse('2026-12-07T01:00:00.000Z');
	const items = [
		{ kind: 'user', id: 'u0', text: '改一个词，再跑测试' },
		{ kind: 'tool', id: 'e0', toolKind: 'edit', title: 'Edit notes.md', status: 'completed', locations: [{ path: join(cwd, 'notes.md') }], content: [{ type: 'diff', path: join(cwd, 'notes.md'), oldText: `# 标题\n\n${before}\n\n结尾\n`, newText: `# 标题\n\n${after}\n\n新加的一段，和原来的都不一样！\n\n结尾\n` }], rawInput: {}, output: '', exitCode: null, startedAt: start, endedAt: start + 500 },
		{ kind: 'tool', id: 'c0', toolKind: 'execute', title: 'npm test', status: 'completed', locations: [], content: [], rawInput: { command: 'npm test' }, output: printed, exitCode: 0, startedAt: start + 1000, endedAt: start + 1500 },
		{ kind: 'message', id: 'm0', text: '改好了，测试也跑了。' },
	];
	mkdirSync(join(folder, 'ai'), { recursive: true });
	writeFileSync(join(folder, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd, slug: null, title, named: true, created: '2026-12-07T01:00:00.000Z', updated: new Date().toISOString(), service: null, configOptions: [], pageThrough: null, items }));
}

test.beforeEach(() => resetFixture());
test.afterEach(() => rmSync(join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, id), { recursive: true, force: true }));
test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('an edit marks the words it changed in a paragraph, a command shows its colours in both themes and copies as plain text', async ({ page }) => {
	conversation();
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	// The panel ready (its AI and model known) before a conversation is picked, as on a server just started.
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
	await pane(page).getByRole('button', { name: '对话记录' }).click();
	await page.getByRole('menuitem', { name: new RegExp(title, 'u') }).first().click();
	await expect(pane(page).locator('.ai-message').last()).toContainText('改好了');
	const reply = pane(page).locator('.activity-reply').last();
	await reply.locator('.activity-capsule-label').click();

	// The edit: its paragraph taken away and put in, a line each with its − and +, only the word changed marked in each;
	// the paragraph written in between, like nothing taken away, whole and unmarked.
	const edit = reply.locator('.activity-item[data-kind="edit"]');
	await edit.locator('> .activity-head').click();
	const diff = edit.locator('.ai-diff');
	await expect(diff.locator('.ai-diff-line.is-removed .ai-diff-word')).toHaveText(['能量']);
	await expect(diff.locator('.ai-diff-line.is-added .ai-diff-word')).toHaveText(['总能']);
	await expect(diff.locator('.ai-diff-line.is-removed .ai-diff-text')).toHaveText([before]);
	await expect(diff.locator('.ai-diff-line.is-added', { hasText: '新加的一段' }).locator('.ai-diff-word')).toHaveCount(0);
	await expect(diff.locator('.ai-diff-line.is-removed .ai-diff-sign')).toHaveText(['−']);
	const tint = (selector: string) => diff.locator(selector).first().evaluate((node) => getComputedStyle(node).backgroundColor);
	expect(await tint('.ai-diff-line.is-added .ai-diff-word')).not.toBe(await tint('.ai-diff-line.is-added'));

	// The command: its colours as spans, the escapes gone; copied, plain text.
	const run = reply.locator('.activity-item[data-kind="execute"]');
	await run.locator('> .activity-head').click();
	const output = run.locator('.activity-output');
	await expect(output).toHaveText('✓ 12 passed\n✗ 1 failed: see tests/a.test.ts\ndone in 1.2s');
	await expect(output.locator('.ai-ansi-green.ai-ansi-bold')).toHaveText('✓ 12 passed');
	await expect(output.locator('.ai-ansi-red')).toHaveText('✗ 1 failed');
	await expect(output.locator('.ai-ansi-cyan')).toHaveText('tests/a.test.ts');
	await expect(output.locator('.ai-ansi-dim')).toHaveText('done in 1.2s');
	// The path in it still one to click.
	await expect(output.locator('.ai-ansi-cyan .activity-file-ref')).toHaveText('tests/a.test.ts');
	const colours: Record<string, string[]> = {};
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
		colours[scheme] = await output.evaluate((node) => ['.ai-ansi-red', '.ai-ansi-green', '.ai-ansi-cyan'].map((selector) => getComputedStyle(node.querySelector(selector)!).color).concat(getComputedStyle(node).color));
		// Each colour apart from the ink of the rest.
		expect(new Set(colours[scheme]).size).toBe(4);
	}
	expect(colours.light).not.toEqual(colours.dark);
	await page.emulateMedia({ colorScheme: 'light' });
	await run.getByRole('button', { name: '复制输出' }).click();
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('✓ 12 passed\n✗ 1 failed: see tests/a.test.ts\ndone in 1.2s');
});
