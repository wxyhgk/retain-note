import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openRetainNote, openSettings, removeArticle, resetFixture, writeArticle } from './retainnote.ts';

// 记忆, a window of its own (its switches in 设置 › 自动帮你做): the AIs' memory (the tests' copy: <blog>-agents/memory), all in one place (⌘K › 记忆): each entry
// its day, whether it is confirmed, its source; 确认, 改, 归档 (put back), 删; a file whole as text; 改动记录, each undone;
// 整理记忆's proposals, asked of a stand-in for DeepSeek on this machine, 同意 applied to the file; one learnt from a
// note, called by the note's title and opening it.

const memoryFolder = () => join(`${process.env.RETAINNOTE_BLOG_DIR}-agents`, 'memory');
const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const CHAT = 'chat-20261122-101500';
const OLD = '- 2026-11-01 计算用 xtb 6.6（来源 chat-20261101-090000；已确认）';
const NEW = '- 2026-11-22 计算用 xtb 6.7（来源 chat-20261122-101500；已确认）';
const GUESS = '- 2026-11-21 大体系先用 GFN-FF 预优化（来源 chat-20261121-080000；待确认）';
const INDEX = `# 记忆\n\n${OLD}\n${GUESS}\n`;
const index = () => readFileSync(join(memoryFolder(), 'MEMORY.md'), 'utf8');
const page$ = (page: Page) => page.locator('#memory-settings');
const fileCard = (page: Page, path: string) => page$(page).locator(`[data-memory-file="${path}"]`);
const entry = (page: Page, text: string) => page$(page).locator('.memory-entry', { hasText: text });

function seed(): void {
	rmSync(memoryFolder(), { recursive: true, force: true });
	mkdirSync(memoryFolder(), { recursive: true });
	writeFileSync(join(memoryFolder(), 'MEMORY.md'), INDEX);
	writeFileSync(join(memoryFolder(), 'preferences.md'), '# 作者的偏好\n\n- 2026-10-24 回复一律用中文。\n');
	for (const name of ['memory-dream.json', 'memory-history.json']) rmSync(join(chats(), name), { force: true });
	rmSync(join(chats(), CHAT), { recursive: true, force: true });
}

async function openMemory(page: Page): Promise<void> {
	await page.keyboard.press('ControlOrMeta+k');
	await page.locator('#quick-find-input').fill('>记忆');
	await page.locator('#quick-find-dialog .quick-find-item', { hasText: '记忆' }).first().click();
	await expect(page$(page)).toBeVisible();
}

test.beforeEach(() => {
	resetFixture();
	seed();
});

test.afterAll(() => {
	rmSync(memoryFolder(), { recursive: true, force: true });
	for (const name of ['memory-dream.json', 'memory-history.json']) rmSync(join(chats(), name), { force: true });
	rmSync(join(chats(), CHAT), { recursive: true, force: true });
});

test('记忆: entry by entry, each confirmed, changed, set aside and put back, deleted; 改动记录 undoes it', async ({ page }) => {
	await openRetainNote(page);
	await openMemory(page);
	await expect(page.locator('#memory-dialog')).toBeVisible();
	await expect(page.locator('#settings-dialog')).toHaveCount(0);
	// The index first, how full it is; the preferences; what each is.
	await expect(page$(page).locator('.memory-file h3')).toHaveText(['目录', '你的偏好']);
	await expect(fileCard(page, 'MEMORY.md').locator('header')).toContainText('每个对话都带上');
	await expect(fileCard(page, 'MEMORY.md').locator('header')).toContainText('/ 200 行');
	await expect(entry(page, 'xtb 6.6').locator('.memory-entry-status')).toHaveText('已确认');
	await expect(entry(page, 'xtb 6.6')).toContainText('2026-11-01');
	await expect(entry(page, 'xtb 6.6').locator('.memory-chat')).toHaveText('chat-20261101-090000');

	// Only those to confirm; 确认.
	await page.locator('#memory-unconfirmed').click();
	await expect(page$(page).locator('.memory-entry')).toHaveCount(1);
	await entry(page, 'GFN-FF').hover();
	await entry(page, 'GFN-FF').locator('.memory-confirm').click();
	await expect(page.locator('#memory-status')).toHaveText('标成已确认了');
	expect(index()).toContain('- 2026-11-21 大体系先用 GFN-FF 预优化（来源 chat-20261121-080000；已确认）');
	await page.locator('#memory-unconfirmed').click();

	// 改: its words only, the rest kept.
	await entry(page, 'xtb 6.6').hover();
	await entry(page, 'xtb 6.6').locator('.memory-edit').click();
	await page$(page).locator('.memory-line-input').fill('计算用 xtb 6.6，CREST 3.0');
	await page$(page).locator('.memory-line-input').press('Enter');
	await expect(entry(page, 'CREST 3.0')).toBeVisible();
	expect(index()).toContain('- 2026-11-01 计算用 xtb 6.6，CREST 3.0（来源 chat-20261101-090000；已确认）');

	// 归档: out of the file, in 已归档; put back.
	await entry(page, 'GFN-FF').hover();
	await entry(page, 'GFN-FF').locator('.memory-archive').click();
	await expect(entry(page, 'GFN-FF')).toHaveCount(0);
	expect(index()).not.toContain('GFN-FF');
	await page.locator('#memory-tab-archived').click();
	await expect(page.locator('#memory-tab-archived')).toHaveText('已归档（1）');
	await expect(page.locator('.memory-archived-entry')).toContainText('从「目录」归档');
	await page.locator('.memory-archived-entry .memory-restore').click();
	await expect(page.locator('#memory-status')).toHaveText('放回「目录」了');
	expect(index()).toContain('GFN-FF');
	await page.locator('#memory-tab-memory').click();

	// 删 (asked first); 改动记录: undone.
	await entry(page, 'CREST 3.0').hover();
	page.once('dialog', (asked) => void asked.accept());
	await entry(page, 'CREST 3.0').locator('.memory-delete').click();
	await expect(entry(page, 'CREST 3.0')).toHaveCount(0);
	await page.locator('#memory-tab-history').click();
	const latest = page.locator('#memory-history .memory-change').first();
	await expect(latest).toHaveAttribute('data-by', 'you');
	await expect(latest.locator('.memory-line-removed')).toContainText('CREST 3.0');
	await latest.locator('.memory-undo').click();
	await expect(page.locator('#memory-status')).toHaveText('撤销了');
	expect(index()).toContain('CREST 3.0');
	await expect(page.locator('#memory-history .memory-change').first()).toHaveAttribute('data-by', 'undo');
});

test('记忆: a file whole as text (an AI wrote it meanwhile: not written over); 加一条; a new file; one deleted', async ({ page }) => {
	await openRetainNote(page);
	await openMemory(page);
	const card = fileCard(page, 'MEMORY.md');
	await card.hover();
	await card.locator('.memory-raw').click();
	await expect(card.locator('.memory-raw-text')).toHaveValue(INDEX);
	writeFileSync(join(memoryFolder(), 'MEMORY.md'), `${INDEX}- AI 写的\n`);
	await card.locator('.memory-raw-text').fill('# 我的');
	await card.locator('.memory-raw-save').click();
	await expect(page.locator('#memory-status')).toContainText('刚被 AI 改过');
	expect(index()).toBe(`${INDEX}- AI 写的\n`);
	await card.getByRole('button', { name: '取消' }).click();
	await expect(entry(page, 'AI 写的')).toBeVisible();

	// 加一条: dated, confirmed (the author said it).
	await card.hover();
	await card.locator('.memory-add').click();
	await card.locator('.memory-line-input').fill('图都放在 assets/');
	await card.locator('.memory-line-input').press('Enter');
	await expect(entry(page, '图都放在 assets/').locator('.memory-entry-status')).toHaveText('已确认');
	expect(index()).toMatch(/\n- \d{4}-\d\d-\d\d 图都放在 assets\/（已确认）\n$/u);

	// A new file, named in place; then deleted (asked first).
	await page.locator('#memory-new-file').click();
	await page$(page).locator('.memory-line-input').fill('projects/xtb');
	await page$(page).locator('.memory-line-input').press('Enter');
	await expect(page$(page).locator('.memory-file h3')).toHaveText(['目录', '你的偏好', 'projects/xtb']);
	expect(existsSync(join(memoryFolder(), 'projects', 'xtb.md'))).toBe(true);
	const xtb = fileCard(page, 'projects/xtb.md');
	await xtb.hover();
	page.once('dialog', (asked) => void asked.accept());
	await xtb.getByRole('button', { name: '删除这个文件' }).click();
	await expect(page$(page).locator('.memory-file h3')).toHaveText(['目录', '你的偏好']);
	expect(existsSync(join(memoryFolder(), 'projects', 'xtb.md'))).toBe(false);

	// Found by its words.
	await page.locator('#memory-search').fill('中文');
	await expect(page$(page).locator('.memory-entry')).toHaveText([/回复一律用中文/u]);
});

test('记忆 from 设置: only its switches there; 管理记忆… opens the window of its own, whose 开关 goes back to them', async ({ page }) => {
	await openRetainNote(page);
	const card = await openSettings(page, 'ai-memory');
	await expect(page.locator('#settings-dialog nav [data-section="auto"]')).toHaveAttribute('aria-current', 'page');
	await expect(card.locator('#memory-on [role="switch"]')).toBeChecked();
	await expect(card.locator('#memory-suggest')).toBeVisible();
	await expect(card.locator('#memory-dream')).toBeVisible();
	// The memory itself is not in 设置.
	await expect(page$(page)).toHaveCount(0);

	await card.locator('#memory-manage').click();
	await expect(page.locator('#settings-dialog')).toHaveCount(0);
	await expect(page.locator('#memory-dialog')).toBeVisible();
	await expect(page$(page).locator('.memory-file h3')).toHaveText(['目录', '你的偏好']);
	await expect(page.locator('#memory-dialog #memory-on')).toHaveCount(0);

	await page.locator('#memory-open-settings').click();
	await expect(page.locator('#memory-dialog')).toHaveCount(0);
	await expect(page.locator('#settings-ai-memory #memory-on')).toBeVisible();
	await expect(page.locator('#settings-dialog nav [data-section="auto"]')).toHaveAttribute('aria-current', 'page');
});

/** DeepSeek's stand-in: one proposal that holds and one that does not (its lines not in the file), or `proposals`; what it is asked kept. */
async function fakeModel(given?: object[]) {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			asked.push(String(JSON.parse(body).messages?.[0]?.content ?? ''));
			const proposals = given ?? [
				{ file: 'MEMORY.md', action: 'replace', old: OLD, new: NEW, why: '作者说改用 6.7 了', source: CHAT, evidence: '现在改用 xtb 6.7 了' },
				{ file: 'MEMORY.md', action: 'delete', old: '- 不在文件里的一行', why: '…', source: CHAT, evidence: '现在改用 xtb 6.7 了' },
			];
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ proposals }) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

test('整理: 现在整理 asks the model with the day’s conversation; only the proposal that holds listed; 同意 changes the file', async ({ page }) => {
	mkdirSync(join(chats(), CHAT), { recursive: true });
	writeFileSync(join(chats(), CHAT, 'index.md'), '---\ntitle: "xtb"\n---\n\n```ask\n现在改用 xtb 6.7 了\n```\n\n好的。\n');
	const model = await fakeModel();
	try {
		await openRetainNote(page);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', baseUrl: model.url, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' })).toBe(true);
		await openMemory(page);
		await expect(page.locator('#memory-proposals')).toHaveCount(0);
		await expect(page.locator('#memory-last-run')).toHaveText('还没有整理过。');
		await page.locator('#memory-dream-run').click();

		const proposal = page.locator('#memory-proposals .memory-proposal');
		await expect(proposal).toHaveCount(1, { timeout: 15_000 });
		await expect(proposal.locator('.memory-proposal-why')).toHaveText('作者说改用 6.7 了');
		await expect(proposal.locator('.memory-proposal-evidence')).toContainText('「现在改用 xtb 6.7 了」');
		await expect(proposal.locator('.memory-line-removed')).toContainText('xtb 6.6');
		await expect(proposal.locator('.memory-line-added')).toContainText('xtb 6.7');
		// (Other tests' conversations, on the same test server, read too.)
		await expect(page.locator('#memory-last-run')).toContainText('提了 1 条建议');
		expect(model.asked).toHaveLength(1);
		expect(model.asked[0]).toContain('<conversation id="chat-20261122-101500">');
		expect(index()).toBe(INDEX);

		await proposal.locator('.memory-accept').click();
		await expect(page.locator('#memory-proposals')).toHaveCount(0);
		await expect(page.locator('#memory-status')).toHaveText('已改好');
		expect(index()).toBe(`# 记忆\n\n${NEW}\n${GUESS}\n`);
		await expect(entry(page, 'xtb 6.7')).toBeVisible();
		// In 改动记录, 整理's, from that conversation.
		await page.locator('#memory-tab-history').click();
		const latest = page.locator('#memory-history .memory-change').first();
		await expect(latest).toHaveAttribute('data-by', 'tidy');
		await expect(latest.locator('.memory-chat')).toHaveText(CHAT);
	} finally {
		await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', apiKey: '', baseUrl: '' }).catch(() => {});
		await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' }).catch(() => {});
		await model.close();
	}
});

const NOTE_SLUG = 'memory-solvation-note';
const NOTE_LINE = `- 2026-11-22 在算有机小分子的溶剂化自由能，用 SMD + B3LYP-D3/6-31G**（来源 note:${NOTE_SLUG}；已确认）`;

test('整理 from a note: the notes changed lately read; its source called by the note’s title, opening it; 同意 writes it 待确认', async ({ page }) => {
	writeArticle(NOTE_SLUG, '---\ntitle: "溶剂化自由能"\ntags: [计算]\n---\n\n这个月在算有机小分子的溶剂化自由能，全部用 SMD 模型和 B3LYP-D3/6-31G** 基组。\n');
	const fromNote = { file: 'about-me.md', action: 'add', new: NOTE_LINE, why: '笔记里写着在做什么', source: `note:${NOTE_SLUG}`, evidence: '全部用 SMD 模型和 B3LYP-D3/6-31G** 基组' };
	// Evidence the note does not have: dropped.
	const model = await fakeModel([fromNote, { ...fromNote, file: 'projects/solvation.md', evidence: '已经全部算完了，下周写论文' }]);
	try {
		await openRetainNote(page);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', baseUrl: model.url, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' })).toBe(true);
		// What 整理 reads, said where it is switched on (设置 › 自动帮你做 › 记忆).
		await openSettings(page, 'ai-memory');
		await page.locator('#memory-dream [data-hint]').hover();
		await expect(page.locator('[data-slot="tooltip-content"]:not([data-state="closed"])')).toContainText('最近改过的笔记');
		await page.mouse.move(0, 0);
		await page.keyboard.press('Escape');
		await openMemory(page);
		await page.locator('#memory-dream-run').click();

		const proposal = page.locator('#memory-proposals .memory-proposal');
		await expect(proposal).toHaveCount(1, { timeout: 15_000 });
		expect(model.asked[0]).toContain(`<note slug="${NOTE_SLUG}" title="溶剂化自由能"`);
		await expect(page.locator('#memory-last-run')).toContainText('篇笔记，提了 1 条建议');
		await expect(proposal.locator('.memory-line-added')).toContainText('待确认');
		await expect(proposal.locator('.memory-proposal-evidence .memory-note')).toHaveText('笔记「溶剂化自由能」');

		// Its source clicked: 记忆 closed, the note opened.
		await proposal.locator('.memory-note').click();
		await expect(page$(page)).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`article=${NOTE_SLUG}`, 'u'));
		await expect(page.locator('#article-title-input')).toHaveValue('溶剂化自由能');

		// 同意: in about-me.md, to be confirmed, its source the same link.
		await openMemory(page);
		await page.locator('#memory-proposals .memory-accept').click();
		await expect(page.locator('#memory-status')).toHaveText('已改好');
		expect(readFileSync(join(memoryFolder(), 'about-me.md'), 'utf8')).toBe(`${NOTE_LINE.replace('已确认', '待确认')}\n`);
		const learnt = entry(page, 'SMD');
		await expect(learnt.locator('.memory-entry-status')).toHaveText('待确认');
		await expect(learnt.locator('.memory-note')).toHaveText('笔记「溶剂化自由能」');
		await page.locator('#memory-tab-history').click();
		await expect(page.locator('#memory-history .memory-change').first().locator('.memory-note')).toHaveText('笔记「溶剂化自由能」');
	} finally {
		await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', apiKey: '', baseUrl: '' }).catch(() => {});
		await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' }).catch(() => {});
		await model.close();
		removeArticle(NOTE_SLUG);
	}
});
