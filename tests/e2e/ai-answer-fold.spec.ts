import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { openRetainNote, resetFixture } from './retainnote.ts';

/**
 * 回答折叠 (after TextFold; AnswerFold.tsx, answer-fold.ts): a long answer read at a level picked for all (the panel's
 * ⋯ menu, or ⌥1–⌥5), folded by its own sentences; under it its level, how much is shown, 展开全文 (that one only). Not
 * while it is written, not a short one; the level kept after a reload; copied whole, its blocks' handles giving them as
 * written. AI 折得更准 clicked, with a cheap model (a stand-in speaking Anthropic's API, as DeepSeek's does): what it
 * wrote, said to be AI 概括, asked once; without one, where one is set up. The AI is fake-agents/fake-acp.mjs (折叠样张:
 * its sample answer).
 */

const pane = (page: Page) => page.locator('#side-ai');
const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');
const answers = (page: Page) => pane(page).locator('.ai-answer');
/** The panel's ⋯ menu, and its 回答折叠 (its level at its right). */
const more = (page: Page) => pane(page).locator('.ai-toolbar').getByRole('button', { name: '更多' });
const foldItem = (page: Page) => page.locator('.ai-toolbar-menu [role="menuitem"]', { hasText: '回答折叠' });
/** Where the looks are kept (E2E_SHOTS), when asked. */
const SHOTS = process.env.E2E_SHOTS ?? '';

async function openAi(page: Page, width = 340): Promise<void> {
	await page.addInitScript((width) => {
		localStorage.setItem('retainnote.side-panel', JSON.stringify({ open: true, tab: 'ai', width, v: 2 }));
	}, width);
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	await expect(pane(page).locator('.ai-effort')).toBeVisible();
}

async function tell(page: Page, text: string): Promise<void> {
	await input(page).fill(text);
	await input(page).press('Enter');
}

/** The sample asked for, and waited for whole. */
async function sample(page: Page, more = ''): Promise<Locator> {
	const before = await answers(page).count();
	await tell(page, `折叠样张${more}`);
	const answer = answers(page).nth(before);
	// Whole: as written (全文), or folded once written (its line).
	await expect(answer).toContainText(/希望对你有帮助|展开全文/u, { timeout: 15_000 });
	await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	// By its id: the transcript draws only what is near the screen, so its place among those drawn may change.
	return pane(page).locator(`.ai-answer[data-item="${await answer.getAttribute('data-item')}"]`);
}

async function pick(page: Page, level: string): Promise<void> {
	// The menu picked from before gone first (its closing is animated: a click on the button meanwhile is lost).
	await expect(page.locator('.ai-fold-levels, .ai-toolbar-menu')).toHaveCount(0);
	await more(page).click();
	await foldItem(page).click();
	await page.locator(`.ai-fold-levels [role="menuitem"][data-level="${['全文', '关键句', '简述', '要点', '一句话'].indexOf(level) + 1}"]`).click();
}

/** What `act` put on the clipboard, by type (as ai-answer-copy.spec.ts reads it). */
async function copiedBy(page: Page, act: () => Promise<void>): Promise<Record<string, string>> {
	await page.evaluate(() => {
		const holder = window as { taken?: Record<string, string> | null; taking?: boolean };
		holder.taken = null;
		if (!holder.taking) {
			holder.taking = true;
			const set = DataTransfer.prototype.setData;
			DataTransfer.prototype.setData = function (type: string, value: string) {
				if (holder.taken) holder.taken[type] = value;
				return set.call(this, type, value);
			};
		}
		window.addEventListener('copy', () => (holder.taken = {}), { capture: true, once: true });
	});
	await act();
	await expect.poll(() => page.evaluate(() => (window as { taken?: unknown }).taken != null)).toBe(true);
	await page.waitForTimeout(100);
	return page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
}

/** The level read at, as the ⋯ menu says it. */
async function levelNow(page: Page): Promise<string> {
	await expect(page.locator('.ai-fold-levels, .ai-toolbar-menu')).toHaveCount(0);
	await more(page).click();
	const now = (await foldItem(page).locator('.ai-fold-menu-now').textContent()) ?? '';
	await page.keyboard.press('Escape');
	return now;
}

test.beforeEach(() => resetFixture());

test.describe('by the rules', () => {
	test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

	test('five levels; a short answer as it is; 展开全文 that one only; not folded while written; the level kept after a reload; ⌥ keys; copied whole', async ({ page, browserName }) => {
		await openAi(page);
		const first = await sample(page);
		const text = first.locator('.ai-message');
		const line = first.locator('.ai-fold-line');
		// 全文 at first: as written, no line under it; nothing by the input.
		await expect(line).toHaveCount(0);
		expect(await levelNow(page)).toBe('全文');
		// Not in the input's first row (its right end is 同时问's ＋AI now): no level there.
		await expect(pane(page).locator('.ai-composer-top-end').getByText(/全文|关键句|简述|要点|一句话|回答折叠/u)).toHaveCount(0);
		await expect(text).toContainText('好的！下面是 Hartree-Fock 方法的简要说明');

		// 关键句: each paragraph's point and the sentence after it, as written; code and the table whole; pleasantries gone.
		await pick(page, '关键句');
		await expect(line.locator('.ai-fold-level')).toHaveText('关键句');
		await expect(line).toContainText(/\d+ \/ \d+ 字/u);
		await expect(text).toContainText('因此问题可以化成一组单电子方程。…');
		await expect(text).not.toContainText('这是量子化学里最基础的近似');
		await expect(text).not.toContainText('好的！');
		await expect(text).not.toContainText('希望对你有帮助');
		await expect(text.locator('.ai-code')).toContainText('from pyscf import gto, scf');
		await expect(text.locator('table')).toHaveCount(1);
		await expect(text.locator('.ai-math-display')).toHaveCount(1);
		expect(await levelNow(page)).toBe('关键句');

		// 简述: one sentence a paragraph and an item; formulas in a line drawn as ever.
		await pick(page, '简述');
		await expect(line.locator('.ai-fold-level')).toHaveText('简述');
		await expect(text).toContainText('Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。…');
		await expect(text).not.toContainText('如果把电子之间的相互作用平均化');
		await expect(text.locator('li')).toHaveCount(3);
		await expect(text.locator('li').first()).toContainText(/^Fock 算符：包含动能、核吸引、库仑项 .+ 和交换项 .+。…$/u);
		await expect(text.locator('li .ai-math').first()).toBeVisible();
		// A block's handle gives the block as written, not its fold (no …): copied, and what it drags.
		const block = text.locator('.ai-block').first();
		await expect(block).toHaveAttribute('data-markdown', /这是量子化学里最基础的近似，后面的方法都从它出发。/u);
		await block.hover();
		await block.locator('.ai-block-handle').click();
		const data = await copiedBy(page, () => page.getByRole('menuitem', { name: '复制' }).click());
		expect(data['text/plain']).toMatch(/^Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。如果把.*偏高的那一部分叫做相关能。$/u);
		expect(data['text/plain']).not.toContain('…');
		await expect(text.locator('.ai-block.is-item').first()).toHaveAttribute('data-markdown', /^- \*\*Fock 算符\*\*：.*它只作用在自旋相同的电子之间。$/u);
		await page.mouse.click(5, 5);

		// 要点: code, the table, the formula a line each.
		await pick(page, '要点');
		await expect(text).toContainText('⋯ 代码 3 行');
		await expect(text).toContainText('⋯ 表格 2 行');
		await expect(text).toContainText('⋯ 公式');
		await expect(text.locator('.ai-code')).toHaveCount(0);
		await expect(text.locator('table')).toHaveCount(0);
		await expect(text.locator('h2')).toHaveText(['能量怎么算', '跑一个例子']);

		// 一句话: the answer's first point, and what it is about (its headings).
		await pick(page, '一句话');
		await expect(text).toHaveText(/^Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。…\s*主题：能量怎么算 · 跑一个例子$/u);

		// No cheap model here: AI 折得更准 opens where one is set up (设置 › 自动帮你做, its card of the cheap model).
		await line.getByRole('button', { name: 'AI 折得更准' }).click();
		const settings = page.getByRole('dialog');
		await expect(settings.locator('[data-settings-card="cheap-model"]')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(settings).toHaveCount(0);
		await expect(line.locator('.ai-fold-tag')).toHaveCount(0);

		// A short answer: as it is, no line.
		await tell(page, '环境');
		const short = answers(page).nth(1);
		await expect(short).toContainText('模型');
		await expect(short.locator('.ai-fold-line')).toHaveCount(0);

		// Another long one: 展开全文 opens that one only, again folds it back.
		const second = await sample(page);
		await expect(second.locator('.ai-fold-line .ai-fold-level')).toHaveText('一句话');
		await line.getByRole('button', { name: '展开全文' }).click();
		await expect(text).toContainText('希望对你有帮助！如果还需要，我可以继续讲 post-HF 方法。');
		await expect(line).toHaveAttribute('data-fold-line', 'opened');
		await line.getByRole('button', { name: '收回到一句话' }).click();
		await expect(text).not.toContainText('希望对你有帮助');
		// The other one folded all along (looked at once this one is short again: the transcript draws only what is near
		// the screen, and this one opened whole put the other out of it).
		await second.scrollIntoViewIfNeeded();
		await expect(second.locator('.ai-fold-line')).toHaveAttribute('data-fold-line', 'folded');
		await expect(second.locator('.ai-message')).not.toContainText('希望对你有帮助');

		// Copied whole, as written (its copy button), whatever the level.
		if (browserName === 'chromium') {
			await first.hover();
			await first.locator('.ai-message-actions').getByRole('button', { name: '复制' }).click();
			await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('希望对你有帮助！如果还需要');
			const copied = await page.evaluate(() => navigator.clipboard.readText());
			expect(copied).toContain('这是量子化学里最基础的近似');
			expect(copied).toContain('from pyscf import gto, scf');
		}

		// ⌥3 in the panel: 简述 (the key's place: on a Mac ⌥3 types £).
		await input(page).click();
		await page.keyboard.press('Alt+Digit3');
		await expect(line.locator('.ai-fold-level')).toHaveText('简述');
		await expect(input(page)).toHaveText('');
		expect(await levelNow(page)).toBe('简述');
		// Kept after a reload.
		await page.reload();
		await page.locator('#side-tab-ai').click();
		await expect(answers(page).first().locator('.ai-fold-line .ai-fold-level')).toHaveText('简述');

		// While it is written: as written, not folded; once done, folded.
		await tell(page, '折叠样张 慢慢');
		const live = answers(page).last();
		await expect(live).toContainText('好的！下面是');
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '停下');
		await expect(live.locator('.ai-fold-line')).toHaveCount(0);
		await expect(pane(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送', { timeout: 15_000 });
		await expect(live.locator('.ai-fold-line .ai-fold-level')).toHaveText('简述');
		await expect(live.locator('.ai-message')).not.toContainText('好的！下面是');
	});
});

/** The sample at each level, in light and dark, at the panel's width: E2E_SHOTS/<width>-<level>-<scheme>.png. */
async function shots(page: Page, answer: Locator, width: number): Promise<void> {
	mkdirSync(SHOTS, { recursive: true });
	await page.mouse.move(0, 0);
	const names = ['全文', '关键句', '简述', '要点', '一句话'];
	for (const [at, name] of names.entries()) {
		await pick(page, name);
		if (at > 0) await expect(answer.locator('.ai-fold-level')).toHaveText(name);
		await page.mouse.move(0, 0);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
			await page.waitForTimeout(300);
			await answer.screenshot({ path: `${SHOTS}/${width}-${at + 1}-${name}-${scheme}.png`, animations: 'disabled' });
		}
		await page.emulateMedia({ colorScheme: 'light' });
	}
	// The ⋯ menu, open at 回答折叠; the input's row as it is.
	await more(page).click();
	await foldItem(page).click();
	await expect(page.locator('.ai-fold-levels')).toBeVisible();
	await page.waitForTimeout(200);
	await page.screenshot({ path: `${SHOTS}/${width}-menu.png`, animations: 'disabled', clip: await pane(page).boundingBox().then((box) => ({ x: Math.max(0, box!.x - 260), y: box!.y, width: box!.width + 260, height: 520 })) });
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await pane(page).locator('.ai-composer-box').screenshot({ path: `${SHOTS}/${width}-input.png`, animations: 'disabled' });
}

for (const width of [340, 600]) {
	test(`the looks: at ${width}, light and dark (E2E_SHOTS)`, async ({ page }) => {
		test.skip(!SHOTS, 'only when looks are asked for');
		// Tall enough for the whole answer to be on the screen (not under the panel's head).
		await page.setViewportSize({ width: 1500, height: 2400 });
		await openAi(page, width);
		const answer = await sample(page);
		await shots(page, answer, width);
	});
}

/** DeepSeek's stand-in: folds the sample as asked (its units, by number), what it is asked kept. */
async function fakeModel() {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const parsed = JSON.parse(body);
			const content = String(parsed.messages?.[0]?.content ?? '');
			let answer: object = {};
			if (String(parsed.system).includes('You fold an AI assistant')) {
				asked.push(content);
				const units = [...content.matchAll(/^\[U(\d+)\]/gmu)].map((match) => Number(match[1]));
				answer = {
					answer: { takeaway: 'HF 用平均场近似多电子问题，再用自洽场迭代求解' },
					units: units.map((n) => ({ id: `U${n}`, takeaway: n === 0 ? 'HF 把多电子波函数近似成一个行列式' : `第 ${n} 段的要点`, topic: n === 0 ? '行列式' : `第 ${n} 段`, reason: n === 0 ? '每个电子只感受平均场' : '', evidence: [1] })),
				};
			}
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) };
}

const put = (page: Page, path: string, body: object) =>
	page.evaluate(async ([path, body]) => (await fetch(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).ok, [path, body] as const);

test('with a cheap model: asked only when AI 折得更准 is clicked; what it wrote at 简述 and below, said to be AI 概括; 关键句 the sentences it picked; asked once, kept with the conversation', async ({ page }) => {
	const model = await fakeModel();
	try {
		await openRetainNote(page);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', baseUrl: model.url, apiKey: 'test-key' })).toBe(true);
		expect(await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' })).toBe(true);
		await page.locator('#side-tab-ai').click();
		await expect(pane(page).locator('.ai-effort')).toBeVisible();
		const answer = await sample(page);
		const text = answer.locator('.ai-message');
		const line = answer.locator('.ai-fold-line');
		// 全文: nothing asked.
		expect(model.asked).toHaveLength(0);
		// Folded: by the rules, nothing asked till AI 折得更准 is clicked.
		await pick(page, '简述');
		await expect(line.locator('.ai-fold-level')).toHaveText('简述');
		await expect(text).toContainText('Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。…');
		expect(model.asked).toHaveLength(0);
		await line.getByRole('button', { name: 'AI 折得更准' }).click();
		await expect(line.locator('.ai-fold-tag')).toHaveText('AI 概括');
		await expect(line.getByRole('button', { name: 'AI 折得更准' })).toHaveCount(0);
		await expect(text).toContainText('HF 把多电子波函数近似成一个行列式。每个电子只感受平均场。');
		expect(model.asked).toHaveLength(1);
		// The pleasantries and code not asked about; each paragraph's sentences numbered.
		expect(model.asked[0]).not.toContain('好的');
		expect(model.asked[0]).not.toContain('from pyscf');
		expect(model.asked[0]).toContain('[U0] paragraph\n  0: Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。');
		await pick(page, '一句话');
		await expect(text).toContainText('HF 用平均场近似多电子问题，再用自洽场迭代求解。');
		await expect(line.locator('.ai-fold-tag')).toHaveText('AI 概括');
		// 关键句: the sentence it picked, as written; not said to be its words.
		await pick(page, '关键句');
		await expect(text).toContainText('如果把电子之间的相互作用平均化，每个电子就只感受到其他电子的平均场，因此问题可以化成一组单电子方程。…');
		await expect(line.locator('.ai-fold-tag')).toHaveCount(0);
		// Kept: after a reload, read from the conversation, not asked again.
		await page.reload();
		await page.locator('#side-tab-ai').click();
		await pick(page, '要点');
		await expect(answers(page).first().locator('.ai-fold-tag')).toHaveText('AI 概括');
		await expect(answers(page).first().locator('.ai-message')).toContainText('HF 把多电子波函数近似成一个行列式。');
		expect(model.asked).toHaveLength(1);
	} finally {
		await model.close();
		// Its key taken away again: the tests after it on this server (ai-panel.spec.ts's model menu) see no DeepSeek service.
		await put(page, '/api/retainnote/panel-models', { provider: 'deepseek', apiKey: '' }).catch(() => false);
		await put(page, '/api/retainnote/panel-models', { provider: 'claude-account' }).catch(() => false);
	}
});
