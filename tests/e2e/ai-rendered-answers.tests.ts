import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Locator, type Page, type Request } from '@playwright/test';

import { richConversation } from './long-chat.ts';
import { editor, resetFixture, scienceBlock, slug } from './retainnote.ts';

// Answers the server has drawn (docs/backend-render.md; ai/panel/rendered-answers.ts, ServerAnswer.tsx): a
// conversation opened shows its words at once (Streamdown) and puts in the server's drawing of its finished answers
// once it comes, its latest first, the others as they come near the screen (16 at most a request), none still being
// written; kept, a conversation opened again is drawn from it at once. Not of these words (another version), or not had
// (the request failed): the words drawn here. Drawn by the server, an answer looks as drawn here and does all it did:
// its blocks' handles (menu, drag), code (colours, 复制), tables (复制为 …), formulas (复制), articles, citations, files,
// plugins' blocks, words selected, its fold's levels. Run in Chromium (ai-rendered-answers.spec.ts) and WebKit, the Mac
// app's (ai-rendered-answers-webkit.spec.ts).

const chats = () => `${process.env.RETAINNOTE_BLOG_DIR}-chats`;
const blog = () => process.env.RETAINNOTE_BLOG_DIR as string;
const round = Date.now();
let made: string[] = [];
let count = 0;
const ENDED = (at: number) => ({ startedAt: at, endedAt: at + 1000, ended: 'done', agent: { id: 'claude', name: 'Claude' }, model: { value: 'small', name: 'Small' } });

/** An answer with one of each thing an answer is drawn with, and the RetainNote's own (articles, citations, a file). */
const RICH = [
	'# 结果：服务器画的回答',
	'',
	'这是一段**中英文混排**的正文：*Markdown* 里有 `inline code`、[一个链接](https://example.com/)、~~删除线~~ 和 *斜体的中文*。能量写在行内：$E = mc^2$，单位 kcal/mol。',
	'',
	'见《RetainNote 测试夹具》，也见 `rendered-demo.py:2`。出处 [retainnote-fixture#L1-L3]，和没有的几行 [retainnote-fixture#L9000]。',
	'',
	'## 二级标题：列表',
	'',
	'1. 准备输入文件 `water.xyz`',
	'2. 运行几何优化，看收敛：',
	'   - 能量变化小于 $10^{-6}$ Hartree',
	'   - 梯度的 **RMS** 足够小',
	'3. 看结果，写进笔记',
	'',
	'- 无序列表的第一项',
	'- 第二项，比较长的一项：密度泛函理论用电子密度代替多电子波函数，把能量写成密度的泛函。',
	'',
	'### 三级标题：代码',
	'',
	'```python',
	'def rest_energy(mass: float, c: float = 299_792_458.0) -> float:',
	'    """Return the rest energy in joules."""',
	'    return mass * c ** 2  # 质能方程',
	'```',
	'',
	'```bash',
	'xtb water.xyz --opt tight --gfn 2 --chrg 0 --uhf 0 --alpb water --namespace a-very-long-namespace-that-runs-past-the-edge',
	'```',
	'',
	'```',
	'没有写语言的代码块',
	'```',
	'',
	'#### 四级标题：表格',
	'',
	'| 方法 | 基组 | 能量 (Hartree) | 备注 |',
	'|---|---|---:|---|',
	'| B3LYP | 6-31G(d) | -76.408 | 常用的杂化泛函 |',
	'| CCSD(T) | cc-pVTZ | -76.332 | 金标准，但很贵：计算量随体系增大按七次方增长，只适合小分子 |',
	'',
	'> 引用：好的排版让人愿意读下去。',
	'',
	'---',
	'',
	'$$',
	'\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
	'$$',
	'',
	'```smiles',
	'CC(=O)Oc1ccccc1C(=O)O',
	'```',
	'',
	'- [x] 做完的事',
	'- [ ] 没做完的事',
	'',
	'最后一段，收尾。**结论**：排版好了，读起来就顺。',
].join('\n');

/** A long answer in prose, worth folding (as fake-acp.mjs's 折叠样张). */
const FOLDED = [
	'Hartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。如果把电子之间的相互作用平均化，每个电子就只感受到其他电子的平均场，因此问题可以化成一组单电子方程。这是量子化学里最基础的近似，后面的方法都从它出发。它忽略了电子之间的瞬时关联，所以算出的能量总是偏高。偏高的那一部分叫做相关能。',
	'',
	'## 能量怎么算',
	'',
	'HF 能量是这个行列式下哈密顿量的期望值，变分原理保证这个能量不低于真实的基态能量，所以能量越低越好：',
	'',
	'$$',
	'E_{\\mathrm{HF}} = \\langle \\Phi | \\hat H | \\Phi \\rangle',
	'$$',
	'',
	'由于轨道依赖于平均场，而平均场又依赖于轨道，所以必须用自洽场（SCF）迭代求解。每一步用上一步的轨道构造 Fock 矩阵 $F$，对角化得到新的轨道，直到能量变化小于阈值。收敛慢的时候可以加阻尼或者用 DIIS 外推。',
	'',
	'- **Fock 算符**：包含动能、核吸引、库仑项 $J$ 和交换项 $K$。交换项来自波函数的反对称性，没有经典对应。它只作用在自旋相同的电子之间。',
	'- **基组**：轨道用有限的基函数展开。基组越大，结果越接近 HF 极限，但计算量大约随基函数数目的四次方增长。实际计算常先用小基组试跑，再换大基组。',
	'- **收敛**：一般要求能量变化小于 $10^{-8}$ Hartree。密度矩阵的变化也要足够小。两个条件都满足才算收敛。',
].join('\n');

/** A conversation of before kept in the tests' chats/ (its turns ended unless said), the notes its folder; its id. */
function seed(title: string, answers: string[], { lastEnded = true }: { lastEnded?: boolean } = {}): string {
	count += 1;
	const id = `chat-19990505-${String(count).padStart(6, '0')}-${round}`;
	const at = Date.parse('2026-11-20T04:00:00.000Z');
	const items = answers.flatMap((text, turn) => {
		const ended = turn < answers.length - 1 || lastEnded;
		return [
			{ kind: 'user', id: `u${turn}`, text: `${title} 第 ${turn} 问`, context: { article: null, selection: null, mentions: [] }, turn: ended ? ENDED(at + turn * 60_000) : { startedAt: at + turn * 60_000 } },
			{ kind: 'message', id: `m${turn}`, text },
		];
	});
	mkdirSync(join(chats(), id, 'ai'), { recursive: true });
	writeFileSync(join(chats(), id, 'index.md'), `---\ntitle: '${title}'\ndraft: true\n---\n`);
	writeFileSync(join(chats(), id, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: blog(), slug: null, title, named: true, created: new Date(at).toISOString(), updated: new Date().toISOString(), service: null, configOptions: [], items }));
	made.push(id);
	return id;
}

/** The requests for answers the server drew, as they are made (their ids asked for: none, its latest). */
function watchRequests(page: Page): { asked: string[][]; of: (id: string) => string[][] } {
	const all: { chat: string; items: string[] }[] = [];
	page.on('request', (request: Request) => {
		const url = new URL(request.url());
		const found = /\/api\/retainnote\/conversations\/([^/]+)\/rendered-answers$/u.exec(url.pathname);
		if (found) all.push({ chat: decodeURIComponent(found[1]!), items: url.searchParams.getAll('item') });
	});
	return {
		get asked() {
			return all.map((entry) => entry.items);
		},
		of: (id: string) => all.filter((entry) => entry.chat === id).map((entry) => entry.items),
	};
}

/**
 * Opens a saved conversation in AI 问答, or in the sidebar with the fixture article visible.
 */
async function openChat(page: Page, id: string, sidebarTitle?: string): Promise<void> {
	await page.addInitScript(() => {
		(window as { RETAINNOTE_AUTOSAVE_DELAY?: number }).RETAINNOTE_AUTOSAVE_DELAY = 600_000;
	});
	const search = new URLSearchParams({ article: slug });
	if (!sidebarTitle) search.set('chat', id);
	await page.goto(`/retainnote?${search}`);
	if (sidebarTitle) {
		await expect(scienceBlock(page, 'SMILES').locator('.science-block-preview svg').first()).toBeVisible({ timeout: 20_000 });
		const panel = page.locator('#side-ai');
		await page.getByRole('tab', { name: 'AI', exact: true }).click();
		await panel.getByRole('button', { name: '对话记录' }).click();
		await page.getByRole('menuitem').filter({ hasText: sidebarTitle }).click();
		await expect(panel.locator('.ai-answer').first()).toBeVisible({ timeout: 20_000 });
	} else {
		await expect(view(page).locator('.ai-answer').first()).toBeVisible({ timeout: 20_000 });
	}
}

const view = (page: Page) => page.locator('#chat-view');
/** The server's answers' requests (not the page's module of the same name). */
const RENDERED = /\/api\/retainnote\/conversations\/[^/]+\/rendered-answers/u;
const answerOf = (page: Page, item: string) => view(page).locator(`.ai-answer[data-item="${item}"]`);
const message = (page: Page, item: string) => answerOf(page, item).locator('.ai-message').first();
/** Drawn by the server: its root says so. */
const served = (locator: Locator) => expect(locator).toHaveAttribute('data-rn-answer', '');

/** What a copy put on the clipboard (every kind it wrote), however it was made (ai-answer-copy.spec.ts's way). */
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

/** An answer settled as it is drawn: code in colours, the molecule drawn, citations checked, fonts loaded. */
async function settled(page: Page, answer: Locator): Promise<void> {
	await expect(answer.locator('.ai-code [class^="tok-"]').first()).toBeVisible();
	await answer.locator('.ai-preview').first().scrollIntoViewIfNeeded();
	await expect(answer.locator('.ai-preview svg').first()).toBeVisible();
	await expect(answer.locator('.ai-cite-unknown', { hasText: '#L9000' })).toHaveCount(1);
	await page.evaluate(() => document.fonts.ready);
	await page.mouse.move(0, 0);
	await page.waitForTimeout(300);
}

/** How many pixels of two screenshots differ (and their sizes), compared in the page. */
async function difference(page: Page, a: Buffer, b: Buffer): Promise<{ a: [number, number]; b: [number, number]; differing: number; total: number }> {
	return page.evaluate(async ([one, two]) => {
		const load = (data: string) =>
			new Promise<HTMLImageElement>((resolve, reject) => {
				const image = new Image();
				image.onload = () => resolve(image);
				image.onerror = reject;
				image.src = `data:image/png;base64,${data}`;
			});
		const [first, second] = await Promise.all([load(one), load(two)]);
		const pixels = (image: HTMLImageElement, width: number, height: number) => {
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			return context.getImageData(0, 0, width, height).data;
		};
		const width = Math.min(first.width, second.width);
		const height = Math.min(first.height, second.height);
		const p = pixels(first, width, height);
		const q = pixels(second, width, height);
		let differing = 0;
		for (let at = 0; at < p.length; at += 4) if (Math.abs(p[at]! - q[at]!) + Math.abs(p[at + 1]! - q[at + 1]!) + Math.abs(p[at + 2]! - q[at + 2]!) > 48) differing += 1;
		return { a: [first.width, first.height] as [number, number], b: [second.width, second.height] as [number, number], differing, total: width * height };
	}, [a.toString('base64'), b.toString('base64')] as const);
}

/** Each block of an answer as the panel shows it: its class, its Markdown, its words. */
const blocksOf = (answer: Locator) =>
	answer.evaluate((node) =>
		[...node.querySelectorAll<HTMLElement>(':scope > .ai-block')].map((block) => ({
			className: block.className.replace(/\s*is-picked/u, ''),
			markdown: block.dataset.markdown,
			words: (block.innerText ?? '').replace(/\s+/gu, ' ').trim(),
		})),
	);

export function renderedAnswerTests(): void {
	// Code is copied by the clipboard's API (Playwright's WebKit knows no clipboard permissions: its 已复制 only).
	test.use({ permissions: async ({ browserName }, use) => use(browserName === 'webkit' ? [] : ['clipboard-read', 'clipboard-write']) });
	test.beforeEach(() => {
		resetFixture();
		made = [];
		writeFileSync(join(blog(), 'rendered-demo.py'), 'def demo():\n    return 42\n');
	});
	test.afterEach(() => {
		rmSync(join(blog(), 'rendered-demo.py'), { force: true });
		if (!existsSync(chats())) return;
		for (const id of readdirSync(chats())) if (made.includes(id)) rmSync(join(chats(), id), { recursive: true, force: true });
	});

	test('a long conversation: words at once, the server’s drawing after (its latest unasked); older ones as they come near, 16 at most; opened again, drawn from what is kept', async ({ page }) => {
		const long = `chat-19990506-000000-${round}`;
		richConversation(long, '长对话：服务器画', 40);
		made.push(long);
		const other = seed('另一段对话', ['另一段的回答。']);
		const requests = watchRequests(page);
		// The answers' request held a moment: the words are there before it comes (never waited for).
		let release: () => void = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route(RENDERED, async (route) => {
			await held;
			await route.continue();
		});
		await openChat(page, long);
		await expect(message(page, 'm39')).toContainText('第 39 个回答');
		await expect(message(page, 'm39')).not.toHaveAttribute('data-rn-answer');
		release();
		await served(message(page, 'm39'));
		// As it was opened: its latest, unasked; nothing else before that came.
		expect(requests.of(long)[0]).toEqual([]);
		// Drawn by the server, as drawn here: its formulas, its table and its copy button, its code in colours.
		const last = message(page, 'm39');
		await expect(last.locator('.ai-math[data-tex]')).toHaveCount(1);
		await expect(last.locator('.ai-math-display .katex')).toHaveCount(1);
		await expect(last.locator('.ai-table .ai-table-copy')).toHaveCount(1);
		await expect(last.locator('.ai-code [class^="tok-"]').first()).toBeVisible();

		// Its start, scrolled to: those answers asked for by their ids as they come near.
		const transcript = view(page).locator('.ai-transcript');
		await transcript.hover();
		await expect(async () => {
			await page.mouse.wheel(0, -100_000);
			await expect(view(page).locator('.ai-user .ai-bubble').first()).toContainText('第 0 个问题', { timeout: 500 });
		}).toPass();
		await served(message(page, 'm0'));
		const byId = requests.of(long).slice(1);
		expect(byId.length).toBeGreaterThan(0);
		for (const batch of byId) {
			expect(batch.length).toBeGreaterThan(0);
			expect(batch.length).toBeLessThanOrEqual(16);
		}
		// Each asked for once, none of its latest again.
		const ids = byId.flat();
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids.filter((id) => Number(id.slice(1)) >= 32)).toEqual([]);

		// Left at its end, and known to be (reading-place.ts notes it a moment after the scrolling): opened again there.
		const placeKept = () => page.evaluate((id) => id in JSON.parse(localStorage.getItem('retainnote.ai-reading') ?? '{}'), long);
		await expect.poll(placeKept).toBe(true);
		await transcript.hover();
		await expect(async () => {
			await page.mouse.wheel(0, 100_000);
			await expect.poll(placeKept, { timeout: 2000 }).toBe(false);
		}).toPass();
		// Another opened, then this one again: drawn at once from what is kept, not asked for again.
		const row = (id: string) => page.locator(`#chat-list .chat-row[data-chat="${id}"]`);
		await row(other).click();
		await expect(message(page, 'm0')).toContainText('另一段的回答');
		const before = requests.of(long).length;
		// Watched as it comes: never its words drawn here first.
		await page.evaluate(() => {
			const w = window as { drawnHere?: boolean };
			w.drawnHere = false;
			new MutationObserver(() => {
				if (document.querySelector('#chat-view .ai-answer[data-item="m39"] .ai-message:not([data-rn-answer])')) w.drawnHere = true;
			}).observe(document.body, { childList: true, subtree: true });
		});
		await row(long).click();
		await served(message(page, 'm39'));
		await page.waitForTimeout(500);
		expect(await page.evaluate(() => (window as { drawnHere?: boolean }).drawnHere)).toBe(false);
		// Rows passed on the way to its end are asked for one request at a time, so one of theirs may go out only now (a
		// slow machine: GitHub's Mac). None of what is kept is asked for again, by its id or unasked.
		const since = requests.of(long).slice(before);
		const had = new Set([...requests.of(long).slice(0, before).flat(), ...Array.from({ length: 8 }, (_, at) => `m${32 + at}`)]);
		expect(since.filter((batch) => !batch.length || batch.some((id) => had.has(id)))).toEqual([]);
	});

	for (const mode of ['server', 'streamdown']) {
		test(`copy a single block in place, including nested Markdown and previews (${mode})`, async ({ page }) => {
			await page.setViewportSize({ width: 1280, height: 1700 });
			await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
			if (mode === 'streamdown') await page.route(RENDERED, (route) => route.abort());
			await openChat(page, seed('逐块复制', [RICH]));
			const reply = message(page, 'm0');
			if (mode === 'server') await served(reply);
			else await expect(reply).not.toHaveAttribute('data-rn-answer');
			// Copying the source doesn't depend on the external molecule renderer finishing.
			await expect(reply.locator('.ai-preview')).toBeAttached();
			await page.evaluate(() => document.fonts.ready);
			const blocks = reply.locator('.ai-block');
			expect(await blocks.count()).toBeGreaterThan(10);
			await expect(reply.locator('.ai-block-copy')).toHaveCount(await blocks.count());
			for (const marker of ['二级标题：列表', '梯度的 **RMS**', 'def rest_energy', 'CCSD(T)', '> 引用', '---', 'CC(=O)', '[x] 做完']) {
				const block = reply.locator(`.ai-block[data-markdown*="${marker}"]`).last();
				await block.scrollIntoViewIfNeeded();
				const source = await block.getAttribute('data-markdown');
				const before = await block.boundingBox();
				const button = block.getByRole('button', { name: '复制此块' });
				await block.hover();
				await expect(button).toHaveCSS('opacity', '1');
				const copied = await copiedBy(page, () => button.click());
				expect(copied['text/plain']).toBe(source);
				expect(JSON.parse(copied['application/x-retainnote-blocks+json']!).markdown).toBe(source);
				expect(copied['text/html']).not.toMatch(/<button|ai-block-copy|<iframe/u);
				await expect(block.locator('.ai-block-copy')).toHaveAttribute('aria-label', '已复制');
				expect((await block.boundingBox())!.height).toBe(before!.height);
			}
		});
	}

	test('an answer still being written is never asked for: drawn here, as it comes', async ({ page }) => {
		const before = seed('写完了的', ['第一个回答，写完了。']);
		const requests = watchRequests(page);
		await openChat(page, before);
		await served(message(page, 'm0'));
		// The stand-in AI sends 30 sentences. Check the answer while its turn is still running.
		await page.getByRole('button', { name: '新建对话' }).click();
		const input = view(page).locator('.ai-input .ProseMirror');
		await input.fill('想完再答');
		await input.press('Enter');
		const answer = view(page).locator('.ai-answer').last();
		await expect(answer.locator('.ai-message')).toContainText('第 3 句回答');
		await expect(view(page).locator('.ai-send')).not.toHaveAttribute('aria-label', '发送');
		const id = await answer.getAttribute('data-item');
		expect(requests.asked.flat()).not.toContain(id);
		await expect(answer.locator('.ai-message')).not.toHaveAttribute('data-rn-answer');
		const part = await copiedBy(page, () => answer.locator('.ai-block-copy').first().press('Enter'));
		expect(part['text/plain']).toContain('第 1 句回答');
		await expect(answer.locator('.ai-message')).toContainText('第 30 句回答', { timeout: 15_000 });
		await expect(view(page).locator('.ai-send')).toHaveAttribute('aria-label', '发送');
	});

	test('the server’s drawing not of these words (another version), or not had (its request failed): the words drawn here, as before', async ({ page }) => {
		const id = seed('对不上', ['版本对不上的回答：$a+b$。', '第二个回答。']);
		// Another version (another rule set, older words): its root and its version both say so.
		await page.route(RENDERED, async (route) => {
			const response = await route.fetch();
			const body = (await response.json()) as { answers: { id: string; html: string; htmlVersion: string }[] };
			for (const answer of body.answers) {
				answer.html = answer.html.replace(answer.htmlVersion, 'r1.rules-older.0-0');
				answer.htmlVersion = 'r1.rules-older.0-0';
			}
			await route.fulfill({ response, json: body });
		});
		const answered = page.waitForResponse(RENDERED);
		await openChat(page, id);
		await answered;
		await page.waitForTimeout(500);
		await expect(message(page, 'm0')).not.toHaveAttribute('data-rn-answer');
		await expect(message(page, 'm0').locator('.ai-math .katex')).toHaveCount(1);
		await expect(message(page, 'm1')).toContainText('第二个回答');

		// Failed (the server down, or not drawing them): the words, and not asked again and again.
		await page.unroute(RENDERED);
		let failed = 0;
		await page.route(RENDERED, (route) => {
			failed += 1;
			return route.fulfill({ status: 503, json: { error: 'AI 回答预渲染暂不可用' } });
		});
		await openChat(page, id);
		await expect(message(page, 'm0')).toContainText('版本对不上的回答');
		await expect.poll(() => failed).toBe(1);
		await page.waitForTimeout(800);
		expect(failed).toBe(1);
		await expect(message(page, 'm0')).not.toHaveAttribute('data-rn-answer');
		await expect(message(page, 'm0').locator('.ai-math .katex')).toHaveCount(1);

		// Not reached at all: the same.
		await page.unroute(RENDERED);
		await page.route(RENDERED, (route) => route.abort());
		await openChat(page, id);
		await expect(message(page, 'm1')).toContainText('第二个回答');
		await page.waitForTimeout(500);
		await expect(message(page, 'm0')).not.toHaveAttribute('data-rn-answer');
	});

	test('drawn by the server, an answer looks as drawn here: the same blocks, words and pixels', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 2600 });
		const title = `前台渲染 ${round}`;
		const id = seed(title, [RICH]);
		const reply = page.locator('#side-ai .ai-answer[data-item="m0"] .ai-message').first();
		// Drawn here (the server's not had).
		await page.route(RENDERED, (route) => route.abort());
		await openChat(page, id, title);
		const here = reply;
		await settled(page, here);
		await expect(here).not.toHaveAttribute('data-rn-answer');
		const hereBlocks = await blocksOf(here);
		const hereShot = await here.screenshot({ animations: 'disabled' });
		const hereBox = (await here.boundingBox())!;

		await page.unroute(RENDERED);
		const serverTitle = `服务端渲染 ${round}`;
		await openChat(page, seed(serverTitle, [RICH]), serverTitle);
		const served_ = reply;
		await served(served_);
		await settled(page, served_);
		const servedBlocks = await blocksOf(served_);
		const servedBox = (await served_.boundingBox())!;
		const servedShot = await served_.screenshot({ animations: 'disabled' });

		expect(servedBlocks.map(({ className, markdown }) => ({ className, markdown }))).toEqual(hereBlocks.map(({ className, markdown }) => ({ className, markdown })));
		expect(servedBlocks.map((block) => block.words)).toEqual(hereBlocks.map((block) => block.words));
		expect(Math.abs(servedBox.width - hereBox.width)).toBeLessThan(1);
		expect(Math.abs(servedBox.height - hereBox.height)).toBeLessThan(2);
		const compared = await difference(page, hereShot, servedShot);
		if (process.env.E2E_SHOTS) {
			writeFileSync(join(process.env.E2E_SHOTS, `rendered-here-${test.info().project.name}.png`), hereShot);
			writeFileSync(join(process.env.E2E_SHOTS, `rendered-served-${test.info().project.name}.png`), servedShot);
		}
		expect(compared.a).toEqual(compared.b);
		// Not one pixel in a thousand otherwise (anti-aliasing at a fraction of a pixel's offset).
		expect(compared.differing / compared.total).toBeLessThan(0.001);
	});

	test('drawn by the server, all it did drawn here works: code, tables, formulas, articles, citations, files, blocks’ handles, selections, its fold', async ({ page, browserName }) => {
		const title = `都能用 ${round}`;
		const id = seed(title, [RICH]);
		await openChat(page, id, title);
		const panel = page.locator('#side-ai');
		const row = panel.locator('.ai-answer[data-item="m0"]');
		const answer = row.locator('.ai-message').first();
		await served(answer);
		await settled(page, answer);

		// Code: in its colours, 复制 copies it.
		const code = answer.locator('.ai-code').first();
		await code.hover();
		await code.locator('.ai-copy').click();
		await expect(code.locator('.ai-copy-words')).toHaveText('已复制');
		if (browserName !== 'webkit') expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('def rest_energy(mass: float');

		// A table: its button, 复制为 Markdown.
		const table = answer.locator('.ai-table').first();
		await table.hover();
		await table.locator('.ai-table-copy').click();
		await page.getByRole('menuitem', { name: '复制为 Markdown' }).click();
		await expect(table.locator('.ai-table-copy')).toHaveAttribute('aria-label', '已复制');
		if (browserName !== 'webkit') {
			const copied = await page.evaluate(() => navigator.clipboard.readText());
			expect(copied).toContain('| 方法');
			expect(copied).toContain('CCSD(T)');
		}

		// A formula: its button on hover copies its TeX.
		await expect(page.getByRole('menu')).toHaveCount(0);
		await page.mouse.move(0, 0);
		// (Scrolled to first: a scroll hides the button, as the formula moves away under it.)
		const display = answer.locator('.ai-math-display').first();
		await display.scrollIntoViewIfNeeded();
		await page.waitForTimeout(400);
		await display.hover();
		const formula = page.locator('.ai-math-copy');
		await expect(formula).toBeVisible();
		let data = await copiedBy(page, () => formula.click());
		expect(data['text/plain']).toContain('\\int_0^\\infty e^{-x^2}');

		// A block's handle: its menu (复制, 插入到页面); picked, the block selected; 复制 gives its Markdown.
		const block = answer.locator('.ai-block', { hasText: '最后一段，收尾' });
		await block.hover();
		await block.locator('.ai-block-handle').click();
		await expect(block).toHaveClass(/is-picked/u);
		await expect(block.locator('.ai-block-handle')).toHaveAttribute('aria-expanded', 'true');
		data = await copiedBy(page, () => page.getByRole('menuitem', { name: '复制' }).click());
		expect(data['text/plain']).toBe('最后一段，收尾。**结论**：排版好了，读起来就顺。');
		// Dragged: its Markdown, the RetainNote's own kind too.
		const dragged = await block.locator('.ai-block-handle').evaluate((handle) => {
			const transfer = new DataTransfer();
			handle.dispatchEvent(new DragEvent('dragstart', { dataTransfer: transfer, bubbles: true, cancelable: true }));
			const said = { plain: transfer.getData('text/plain'), own: transfer.getData('application/x-retainnote-markdown'), draggable: handle.getAttribute('draggable'), types: [...transfer.types] };
			handle.dispatchEvent(new DragEvent('dragend', { dataTransfer: transfer, bubbles: true }));
			return said;
		});
		expect(dragged.plain).toBe('最后一段，收尾。**结论**：排版好了，读起来就顺。');
		expect(dragged.draggable).toBe('true');
		expect(dragged.types.length).toBeGreaterThan(1);
		// 插入到页面: into the article open (behind AI 问答 here).
		const heading = answer.locator('.ai-block', { hasText: '二级标题：列表' });
		await heading.hover();
		await heading.locator('.ai-block-handle').click();
		await page.getByRole('menuitem', { name: '插入到页面' }).click();
		await expect(page.locator('.retainnote-toast', { hasText: '已插入到页面' })).toBeVisible();
		await expect(editor(page).locator('h2', { hasText: '二级标题：列表' })).toHaveCount(1);

		// An article: its link, its card on hover, opened when clicked.
		const link = answer.locator('a.ai-page-link[data-page]').first();
		await expect(link).toHaveText('RetainNote 测试夹具');
		await link.hover();
		await expect(page.locator('.page-peek-title')).toHaveText('RetainNote 测试夹具');
		await page.mouse.move(0, 0);
		// Citations: its lines a chip (the card on hover); lines it has not, words.
		const chip = answer.locator('a.ai-cite').first();
		await expect(chip).toContainText('L1–3');
		await chip.hover();
		await expect(page.locator('.cite-peek .cite-peek-foot')).toContainText('L1–3');
		await page.mouse.move(0, 0);
		await expect(answer.locator('.ai-cite-unknown')).toHaveText('[retainnote-fixture#L9000]');
		// A file named: looked at beside the conversation.
		await answer.locator('code.ai-file-ref', { hasText: 'rendered-demo.py:2' }).click();
		await expect(page.locator('.ai-file-view .ai-file-name')).toHaveText('rendered-demo.py');
		await page.keyboard.press('Escape');
		await expect(page.locator('.ai-file-view')).toHaveCount(0);
		// The molecule: drawn by its plugin, as written.
		const molecule = answer.locator('.ai-preview[data-source^="```smiles"]');
		await molecule.scrollIntoViewIfNeeded();
		await expect(molecule.locator('svg').first()).toBeVisible();

		// Words selected: the bar (复制, 引用, 问问) over them.
		await answer.getByText('第二项，比较长的一项').click({ clickCount: 3 });
		await expect(page.locator('.ai-selection-bar .ai-quote-button')).toBeVisible();
		await page.locator('.ai-selection-bar .ai-quote-button').click();
		await expect(panel.locator('.ai-quote-row')).toContainText('第二项，比较长的一项');

		// Its actions under it (a slot: ai.answer.actions) as ever.
		await expect(row.locator('[data-slot="ai.answer.actions"] button').first()).toBeAttached();

	});

	test('drawn by the server, an answer worth folding: another level drawn here, back to 全文 the server’s again at once', async ({ page }) => {
		const id = seed('折叠', [FOLDED]);
		await openChat(page, id);
		const row = answerOf(page, 'm0');
		const answer = row.locator('.ai-message').first();
		await served(answer);
		// Its parts known by the server as the fold knows them.
		await expect(answer.locator('[data-fold-key="h1"]')).toContainText('能量怎么算');
		// Its level in the row under it, the bar in the level's panel.
		const level = async (n: number) => {
			await row.locator('.ai-fold-pick').click();
			await page.locator(`.ai-fold-panel .ai-fold-stop[data-level="${n}"]`).click();
			await page.keyboard.press('Escape');
		};
		await level(3);
		await expect(row.locator('.ai-fold-body')).toHaveAttribute('data-fold', '3');
		await expect(row.locator('.ai-message').first()).not.toHaveAttribute('data-rn-answer');
		const folded = row.locator('.ai-block[data-copy-original]').first();
		const data = await copiedBy(page, () => folded.locator('.ai-block-copy').press('Enter'));
		expect(data['text/plain']).toBe(await folded.getAttribute('data-markdown'));
		expect(data['text/plain']).not.toBe(await folded.innerText());
		await level(1);
		await served(row.locator('.ai-message').first());
	});
}

/**
 * Measures, not checks (PERF_OUT=file, skipped otherwise): a long conversation (40 turns) opened again from the list,
 * from the click to its last answer on the screen, and the time the page's main thread was busy meanwhile; with the
 * server's drawing kept, and with it never had (its requests refused: every answer drawn by Streamdown, as before).
 */
export function renderedAnswerTimings(): void {
	const out = process.env.PERF_OUT ?? '';
	test.skip(!out, 'PERF_OUT=file to measure');
	test.setTimeout(180_000);
	test.beforeEach(() => {
		resetFixture();
		made = [];
	});
	test.afterEach(() => {
		for (const id of made) rmSync(join(chats(), id), { recursive: true, force: true });
	});

	for (const mode of ['streamdown', 'server'] as const) {
		test(`a long conversation opened again, timed (${mode})`, async ({ page, browserName }) => {
			const long = `chat-19990507-00000${mode === 'server' ? 1 : 0}-${round}`;
			richConversation(long, `长对话 ${mode}`, 40);
			made.push(long);
			const other = seed(`另一段 ${mode}`, ['另一段的回答。']);
			if (mode === 'streamdown') await page.route(RENDERED, (route) => route.fulfill({ status: 503, json: { error: 'off' } }));
			await openChat(page, long);
			await expect(message(page, 'm39')).toContainText('第 39 个回答');
			if (mode === 'server') await served(message(page, 'm39'));
			await page.waitForTimeout(1000);
			const row = (id: string) => page.locator(`#chat-list .chat-row[data-chat="${id}"]`);
			const times: { shown: number; busy: number }[] = [];
			for (let at = 0; at < 6; at += 1) {
				await row(other).click();
				await expect(message(page, 'm0')).toContainText('另一段的回答');
				await page.waitForTimeout(400);
				await page.evaluate(() => {
					const w = window as unknown as { timing: { click: number; shown: number | null; busy: number } };
					w.timing = { click: 0, shown: null, busy: 0 };
					document.addEventListener('pointerdown', () => (w.timing.click = performance.now()), { capture: true, once: true });
					try {
						new PerformanceObserver((list) => {
							for (const entry of list.getEntries()) if (w.timing.shown === null && w.timing.click) w.timing.busy += entry.duration;
						}).observe({ type: 'longtask', buffered: false });
					} catch {
						// WebKit: no long tasks.
					}
					const look = () => {
						const answer = document.querySelector('#chat-view .ai-answer[data-item="m39"] .ai-message');
						const list = answer?.closest<HTMLElement>('[data-testid="virtuoso-item-list"]');
						if (answer && list?.style.visibility !== 'hidden' && answer.getBoundingClientRect().height > 0) w.timing.shown = performance.now();
						else requestAnimationFrame(look);
					};
					requestAnimationFrame(look);
				});
				await row(long).click();
				await expect.poll(() => page.evaluate(() => (window as unknown as { timing: { shown: number | null } }).timing.shown)).not.toBeNull();
				const timing = await page.evaluate(() => (window as unknown as { timing: { click: number; shown: number; busy: number } }).timing);
				times.push({ shown: Math.round(timing.shown - timing.click), busy: Math.round(timing.busy) });
			}
			const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
			writeFileSync(out, `${browserName}\t${mode}\tshown ${median(times.map((each) => each.shown))} ms\tlong tasks ${median(times.map((each) => each.busy))} ms\t${JSON.stringify(times)}\n`, { flag: 'a' });
		});
	}
}
