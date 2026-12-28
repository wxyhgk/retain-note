import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { appendToFixture, editor, fixtureHas, openRetainNote, removeArticle, resetFixture, savedMarkdown, saveStatus, writeArticle, writeFixtureFile } from './retainnote.ts';

// Blocks copied and pasted from one place to another (docs/features/editor.md 复制和粘贴): what each copy puts on the
// clipboard, and what a paste becomes where it lands (a table's cell, a heading, the middle of a line), as the matrix of
// places and blocks was tried.

test.beforeEach(() => resetFixture());

const F = '```';
const BLOCKS = `
源段落：**源粗体** 和公式 $x^2$。

## 源标题

> 源引用第一段
>
> 源引用第二段

<details>
<summary>源折叠标题</summary>

源折叠内容。

</details>

[源论文](./assets/paper.pdf)

| 源表头甲 | 源表头乙 |
| --- | --- |
| 源格一 | 源格二 |
| 源格三 | 源格四 |

${F}energy
源反应物 0
TS1 12.3
${F}

视频上面一段。

${F}video
https://youtu.be/dQw4w9WgXcQ
${F}

<div class="columns">
<div>

源左栏

</div>
<div>

源右栏

</div>
</div>

目标段落左边右边。

| 目标甲 | 目标乙 |
| --- | --- |
| 目标格左边右边 | 目标丁 |

## 目标标题左边右边

目标结尾。
`;

async function save(page: Page): Promise<string> {
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown().replaceAll('\r\n', '\n');
}

/** What a copy (or a cut) put on the clipboard, every kind of it: ⌘C pressed (or `key`). */
async function copied(page: Page, key = 'ControlOrMeta+c'): Promise<Record<string, string>> {
	await page.evaluate(() => {
		(window as { taken?: Record<string, string> | null }).taken = null;
		const take = (event: Event) => {
			const data = (event as ClipboardEvent).clipboardData!;
			(window as { taken?: Record<string, string> | null }).taken = Object.fromEntries(data.types.map((type) => [type, data.getData(type)]));
		};
		window.addEventListener('copy', take, { once: true });
		window.addEventListener('cut', take, { once: true });
	});
	await page.keyboard.press(key);
	await expect.poll(() => page.evaluate(() => (window as { taken?: unknown }).taken != null)).toBe(true);
	return page.evaluate(() => (window as { taken?: Record<string, string> }).taken!);
}

/** A paste as a browser makes one, of these kinds, where the focus is. */
async function pasteHere(page: Page, data: Record<string, string>): Promise<void> {
	await page.evaluate((data) => {
		const clipboard = new DataTransfer();
		for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
		(document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
}

// The video's player is a page of its own, not fetched from outside.
test.beforeEach(({ page }) => page.route(/^https:\/\/www\.youtube/u, (route) => route.fulfill({ contentType: 'text/html', body: '' })));

/** The caret between the two halves of `before` + `after` (one run of text). */
async function caretBetween(page: Page, before: string, after: string): Promise<void> {
	// The page still moves as its blocks load: a press may come down on the video instead, whose frame then has the keys.
	await expect(async () => {
		await editor(page).getByText(before + after).first().click();
		await expect(editor(page)).toBeFocused({ timeout: 500 });
	}).toPass({ timeout: 10_000 });
	await page.keyboard.press('End');
	for (let i = 0; i < after.length; i++) await page.keyboard.press('ArrowLeft');
}

/** The block a handle is on selected by it (as one does to copy it), its menu closed. */
async function selectByHandle(page: Page, block: ReturnType<Page['locator']>, at?: { x: number; y: number }): Promise<void> {
	await block.scrollIntoViewIfNeeded();
	await block.hover(at ? { position: at } : undefined);
	// (Forced: over a video's player the handle is still the one pressed.)
	await page.locator('.milkdown-block-handle .operation-item').last().click({ force: true });
	await page.keyboard.press('Escape');
}

test.describe('copied', () => {
	test.beforeEach(() => appendToFixture(BLOCKS));

	test('a chart selected by its handle is what ⌘C copies, not the first line of the page', async ({ page }) => {
		await openRetainNote(page);
		await selectByHandle(page, editor(page).locator('.milkdown-code-block').filter({ hasText: '源反应物' }));
		const data = await copied(page);
		expect(data['text/plain']).toBe(`${F}energy\n源反应物 0\nTS1 12.3\n${F}\n`);
		expect(data['text/plain']).not.toContain('开头段落');
	});

	test('a block copied whole is its Markdown as plain text; words from inside it are words', async ({ page }) => {
		await openRetainNote(page);
		await editor(page).getByText('源标题', { exact: true }).click();
		await page.keyboard.press('Escape');
		expect((await copied(page))['text/plain']).toBe('## 源标题\n');
		await selectByHandle(page, editor(page).locator('p', { hasText: '源论文' }));
		expect((await copied(page))['text/plain']).toBe('[源论文](./assets/paper.pdf)\n');
		// Words from inside a heading: the words.
		await editor(page).getByText('源标题', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Shift+ArrowLeft');
		await page.keyboard.press('Shift+ArrowLeft');
		expect((await copied(page))['text/plain']).toBe('标题');
	});

	test('cells selected as cells are lines of cells between tabs, as a sheet takes them', async ({ page }) => {
		await openRetainNote(page);
		await editor(page).getByText('源格一', { exact: true }).click();
		await editor(page).getByText('源格四', { exact: true }).click({ modifiers: ['Shift'] });
		await expect(editor(page).locator('.selectedCell')).toHaveCount(4);
		const cells = await copied(page);
		expect(cells['text/plain']).toBe('源格一\t源格二\n源格三\t源格四');
		// Pasted on a line of their own: a table of them.
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, cells);
		expect(await save(page)).toMatch(/目标结尾。\n\n\| 源格一 \| 源格二 \|\n\| [-: ]+ \| [-: ]+ \|\n\| 源格三 \| 源格四 \|\n/u);
		// Words from inside a cell are words, in the RetainNote's own kind too (not a table of one cell).
		await editor(page).getByText('源格二', { exact: true }).first().click();
		await page.keyboard.press('End');
		await page.keyboard.press('Shift+ArrowLeft');
		await page.keyboard.press('Shift+ArrowLeft');
		expect(JSON.parse((await copied(page))['application/x-retainnote-blocks+json']!).markdown.trim()).toBe('格二');
	});

	test('a picture pasted into a table’s cell goes in its line; the table is not split', async ({ page }) => {
		await openRetainNote(page);
		await caretBetween(page, '目标格左边', '右边');
		const png = readFileSync(new URL('./fixtures/plot.png', import.meta.url)).toString('base64');
		await page.evaluate((png) => {
			const clipboard = new DataTransfer();
			clipboard.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
			document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
		}, png);
		await expect(editor(page).locator('td img')).toHaveCount(1);
		expect(await save(page)).toContain('| 目标甲 | 目标乙 |\n| --- | --- |\n| 目标格左边![image](./img/image.png)右边 | 目标丁 |');
	});

	test('a quote by the handle of its first line is the quote whole', async ({ page }) => {
		await openRetainNote(page);
		await selectByHandle(page, editor(page).getByText('源引用第一段', { exact: true }));
		expect((await copied(page))['text/plain']).toBe('> 源引用第一段\n>\n> 源引用第二段\n');
	});
});

test.describe('pasted', () => {
	test.beforeEach(() => appendToFixture(BLOCKS));

	test('a video copied and pasted is a video again, not a link to it', async ({ page }) => {
		await openRetainNote(page);
		// The line above it and it, selected as blocks (⇧↓ to the line's end, then the blocks): the video copied as its fence.
		await editor(page).getByText('视频上面一段。', { exact: true }).click();
		await page.keyboard.press('End');
		for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
		expect((await copied(page))['text/plain']).toContain(`${F}video\nhttps://youtu.be/dQw4w9WgXcQ\n${F}`);
		// The video alone, as the editor copies it (its line its address): pasted, a video, not a link to that address.
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, {
			'text/html': '<pre data-fenced-block="video_block" data-language="video" data-fence="`" data-pm-slice="0 0 []"><code>https://youtu.be/dQw4w9WgXcQ</code></pre>',
			'text/plain': 'https://youtu.be/dQw4w9WgXcQ',
		});
		expect((await save(page)).match(/```video\nhttps:\/\/youtu\.be\/dQw4w9WgXcQ\n```/gu)).toHaveLength(2);
	});

	test('blocks pasted into a table’s cell are one line of words in it; the table is not split', async ({ page }) => {
		await openRetainNote(page);
		// A molecule (its source as code), a formula block (a formula in the line), two paragraphs (one under the other).
		await caretBetween(page, '目标格左边', '右边');
		await pasteHere(page, { 'text/plain': `${F}smiles\nCCO\n${F}\n\n$$\nE=mc^2\n$$\n\n第一段\n\n第二段` });
		const saved = await save(page);
		expect(saved).toContain('| 目标甲 | 目标乙 |\n| --- | --- |\n| 目标格左边`CCO`<br>$E=mc^2$<br>第一段<br>第二段右边 | 目标丁 |');
		expect(saved).not.toMatch(/^\| +\| +\|$/mu);
	});

	test('blocks pasted in a heading go under it, the heading whole; words go into it', async ({ page }) => {
		await openRetainNote(page);
		await caretBetween(page, '目标标题左边', '右边');
		await pasteHere(page, { 'text/plain': '第一段\n\n- 一项' });
		let saved = await save(page);
		expect(saved).toContain('## 目标标题左边右边\n\n第一段\n\n- 一项\n');
		await caretBetween(page, '目标标题左边', '右边');
		await pasteHere(page, { 'text/plain': '插进来的字' });
		saved = await save(page);
		expect(saved).toContain('## 目标标题左边插进来的字右边\n');
	});

	test('Markdown pasted in the middle of a line: its heading stays a heading, the rest of the line is not in its formula', async ({ page }) => {
		await openRetainNote(page);
		await caretBetween(page, '目标段落左边', '右边。');
		await pasteHere(page, { 'text/plain': '## 贴进来的标题\n\n$$\nE=mc^2\n$$' });
		expect(await save(page)).toContain('目标段落左边\n\n## 贴进来的标题\n\n$$\nE=mc^2\n$$\n\n右边。\n');
	});

	test('a page’s HTML beginning with code pasted in a line: the code stays a code block', async ({ page }) => {
		await openRetainNote(page);
		await caretBetween(page, '目标段落左边', '右边。');
		await pasteHere(page, { 'text/html': '<div><pre><code>print(1)</code></pre></div><p>说明文字</p>', 'text/plain': 'print(1)\n说明文字' });
		const saved = await save(page);
		expect(saved).toMatch(/目标段落左边\n\n```\nprint\(1\)\n```\n\n说明文字右边。\n/u);
	});

	test('a block of a column copied and pasted on a line of its own: its words, nothing broken', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await openRetainNote(page);
		await selectByHandle(page, editor(page).getByText('源左栏', { exact: true }));
		const data = await copied(page);
		expect(data['text/html']).toContain('class="column"');
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		expect(await save(page)).toMatch(/目标结尾。\n\n源左栏\n$/u);
		expect(errors).toEqual([]);
	});

	test('a table copied and pasted is written as it was: no alignment added, not padded', async ({ page }) => {
		await openRetainNote(page);
		await editor(page).getByText('源格一', { exact: true }).click();
		const data = await copied(page);
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		expect(await save(page)).toMatch(/目标结尾。\n\n\| 源表头甲 \| 源表头乙 \|\n\| --- \| --- \|\n\| 源格一 \| 源格二 \|\n\| 源格三 \| 源格四 \|\n$/u);
	});
});

test('cells from a sheet pasted into the AI’s input: a table, not also the picture the sheet gives with them', async ({ page }) => {
	await openRetainNote(page);
	await page.locator('#side-tab-ai').click();
	const input = page.locator('#side-ai .ai-input .ProseMirror');
	await input.click();
	await page.evaluate(() => {
		const clipboard = new DataTransfer();
		clipboard.setData('text/html', '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table><tr><td>E甲</td><td>E乙</td></tr><tr><td>E丙</td><td>E丁</td></tr></table></body></html>');
		clipboard.setData('text/plain', 'E甲\tE乙\nE丙\tE丁\n');
		clipboard.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' }));
		document.querySelector('#side-ai .ai-input .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	});
	await expect(input.locator('table')).toHaveCount(1);
	await page.waitForTimeout(500);
	await expect(page.locator('#side-ai .ai-picture-chip')).toHaveCount(0);
});

test.describe('the RetainNote’s own kind on the clipboard', () => {
	const OTHER = 'clip-other';
	const other = () => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'index.md'), 'utf8');
	test.afterEach(() => removeArticle(OTHER));

	test('a cropped picture pasted in another page takes along what it was cut from, named beside what is there', async ({ page }) => {
		writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
		mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'img'), { recursive: true });
		writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'img', 'plot.png'), 'another');
		const plot = readFileSync(new URL('./fixtures/plot.png', import.meta.url));
		for (const name of ['plot', 'plot-crop']) writeFixtureFile(`img/${name}.png`, plot);
		appendToFixture('\n![裁过的图](./img/plot-crop.png){original="./img/plot.png" crop=0,0,480,280}\n');
		await openRetainNote(page);
		await selectByHandle(page, editor(page).locator('figure.pm-figure').first());
		const data = await copied(page);
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await editor(page).getByText('另一页的正文。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		await expect(editor(page).locator('.pm-figure')).toHaveCount(1);
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(other).toContain('![裁过的图](./img/plot-crop.png){original="./img/plot-1.png" crop=0,0,480,280}');
		expect(readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'img', 'plot-1.png')).equals(plot)).toBe(true);
	});

	test('attachment clipboard retains the source page and file list on cut', async ({ page }) => {
		writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
		writeFixtureFile('assets/paper.pdf', '%PDF-1.4\n');
		appendToFixture('\n\n剪切起点 [论文](./assets/paper.pdf) 剪切终点\n');
		await openRetainNote(page);
		const line = editor(page).locator('p').filter({ hasText: '剪切起点' });
		await line.click({ position: { x: 8, y: 8 } });
		await page.keyboard.press('Home');
		await page.keyboard.press('Shift+End');
		const data = await copied(page, 'ControlOrMeta+x');
		await expect(line).toHaveCount(0);
		expect(data['text/html']).toContain('data-retainnote-blocks=');
		expect(JSON.parse(data['application/x-retainnote-blocks+json']!)).toMatchObject({ from: 'retainnote-fixture', files: ['assets/paper.pdf'] });
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await editor(page).getByText('另一页的正文。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		await expect(editor(page)).toContainText('剪切起点');
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(other).toContain('[论文](./assets/paper.pdf)');
		expect(readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets', 'paper.pdf'), 'utf8')).toBe('%PDF-1.4\n');
	});

	async function pendingPaste(page: Page) {
		appendToFixture('\n\n粘贴起点\n\n保留文字\n');
		writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
		await openRetainNote(page);
		let release!: () => void;
		const waiting = new Promise<void>((resolve) => { release = resolve; });
		await page.route('**/copy-files', async (route) => {
			await waiting;
			await route.fulfill({ json: { placed: {} } });
		});
		await editor(page).getByText('粘贴起点', { exact: true }).click();
		await page.keyboard.press('End');
		const request = page.waitForRequest('**/copy-files');
		await pasteHere(page, {
			'application/x-retainnote-blocks+json': JSON.stringify({ v: 1, from: OTHER, markdown: '等待中的内容', files: ['assets/paper.pdf'] }),
		});
		await request;
		return release;
	}

	test('attachment clipboard keeps the original insertion point when the selection moves', async ({ page }) => {
		const release = await pendingPaste(page);
		await editor(page).getByText('保留文字', { exact: true }).click();
		await page.keyboard.press('Home');
		await page.keyboard.press('Shift+End');
		release();
		await expect(editor(page)).toContainText('粘贴起点等待中的内容');
		await expect(editor(page)).toContainText('保留文字');
	});

	test('attachment clipboard cancels the paste after a page switch', async ({ page }) => {
		const release = await pendingPaste(page);
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(editor(page)).toContainText('另一页的正文。');
		release();
		await expect(page.getByText('页面或正文已变化，已取消粘贴，请重新粘贴。')).toBeVisible();
		await expect(editor(page)).not.toContainText('等待中的内容');
	});

	test('blocks copied carry it, in the HTML too: pasted in another page from the HTML alone (as WebKit may leave it), their files come along', async ({ page }) => {
		writeFixtureFile('assets/paper.pdf', `%PDF-1.4\n${'x'.repeat(2000)}`);
		writeFixtureFile('assets/water.xyz', '3\nwater\nO 0 0 0\nH 0 0.757 0.586\nH 0 -0.757 0.586\n');
		appendToFixture('\n前一段。\n\n[论文](./assets/paper.pdf)\n\n```xyz\n@file ./assets/water.xyz\n```\n\n后一段。\n');
		writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
		await openRetainNote(page);
		await editor(page).getByText('前一段。', { exact: true }).click();
		await page.keyboard.press('End');
		for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowDown');
		const data = await copied(page);
		expect(Object.keys(data)).toContain('application/x-retainnote-blocks+json');
		expect(data['text/html']).toContain('data-retainnote-blocks=');
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(page.locator('#breadcrumb-title')).toHaveText('另一页');
		await editor(page).getByText('另一页的正文。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, { 'text/html': data['text/html']!, 'text/plain': data['text/plain']! });
		await expect(editor(page).locator('.science-block')).toHaveCount(1);
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(other).toContain('[论文](./assets/paper.pdf)\n\n```xyz\n@file ./assets/water.xyz\n```');
		expect(existsSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets', 'paper.pdf'))).toBe(true);
		expect(existsSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets', 'water.xyz'))).toBe(true);
	});
});

test.describe('an AI’s answer copied', () => {
	const pane = (page: Page) => page.locator('#side-ai');
	const input = (page: Page) => pane(page).locator('.ai-input .ProseMirror');

	/** Asked (the stand-in AI answers as fake-acp.mjs says), the whole answer selected and copied. */
	async function copyAnswer(page: Page, ask: string, ends: string, shows?: string): Promise<Record<string, string>> {
		await page.locator('#side-tab-ai').click();
		await input(page).fill(ask);
		await input(page).press('Enter');
		await expect(pane(page).locator('.ai-answer').last()).toContainText(ends);
		if (shows) await expect(pane(page).locator('.ai-answer').last().locator(shows).first()).toBeVisible();
		// Whole: a picture still being written has no address yet.
		await expect(pane(page).locator('.ai-stop')).toHaveCount(0);
		await page.evaluate(() => {
			const message = [...document.querySelectorAll('#side-ai .ai-answer')].at(-1)!.querySelector('.ai-message')!;
			const range = document.createRange();
			range.selectNodeContents(message);
			getSelection()!.removeAllRanges();
			getSelection()!.addRange(range);
		});
		return copied(page);
	}

	test('pasted in the middle of a line: its code a code block in its language, its formula a formula', async ({ page }) => {
		appendToFixture('\n目标段落左边右边。\n');
		await openRetainNote(page);
		const data = await copyAnswer(page, '代码', 'E');
		await caretBetween(page, '目标段落左边', '右边。');
		await pasteHere(page, data);
		expect(await save(page)).toContain('目标段落左边\n\n```python\nprint(1)\n```\n\n行内 $a+b$ 和\n\n$$\nE = mc^2\n$$\n\n右边。\n');
	});

	test('pasted into the AI’s input: its code in its language', async ({ page }) => {
		await openRetainNote(page);
		const data = await copyAnswer(page, '代码', 'E');
		await pane(page).getByRole('button', { name: '新对话' }).click();
		await input(page).click();
		await page.evaluate((data) => {
			const clipboard = new DataTransfer();
			for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
			document.querySelector('#side-ai .ai-input .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
		}, data);
		const told = page.waitForRequest((request) => request.url().endsWith('/prompt') && request.method() === 'POST');
		await pane(page).getByRole('button', { name: '发送' }).click();
		expect((JSON.parse((await told).postData() ?? '{}') as { text: string }).text).toContain('```python\nprint(1)\n```');
	});

	test('a picture it shows from this machine, pasted in the article, is put in the page’s img/', async ({ page }) => {
		appendToFixture('\n目标结尾。\n');
		await openRetainNote(page);
		const data = await copyAnswer(page, '画图', '图画好了', 'img[alt="势能曲线"]');
		expect(data['text/plain']).toContain('plot.png');
		await expect.poll(() => pane(page).locator('.ai-answer img[alt="势能曲线"]').last().evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		await expect.poll(() => fixtureHas('img/plot.png')).toBe(true);
		expect(await save(page)).toContain('![势能曲线](./img/plot.png)');
	});

	test('Windows drive paths in an answer use only the local picture route', async ({ page }) => {
		await openRetainNote(page);
		const requested: string[] = [];
		await page.route('**/api/retainnote/conversations/picture?**', async (route) => {
			const path = new URL(route.request().url()).searchParams.get('path')!;
			if (route.request().resourceType() === 'fetch') requested.push(path);
			await route.fulfill({ path: 'tests/e2e/fixtures/plot.png', contentType: 'image/png' });
		});
		const link = (path: string) => '![](/api/retainnote/conversations/picture?path=' + encodeURIComponent(path) + ')';
		const markdown = [
			link('//share/never.png'), link('../outside.png'), link('not-a-picture.txt'),
			'![原图](/Z:/work%20dir/first.png)', link('/Z:/work dir/second.png'),
		].join('\n\n');
		await editor(page).getByText('结尾段落。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, { 'application/x-retainnote-blocks+json': JSON.stringify({ v: 1, from: null, markdown }) });
		await expect.poll(() => fixtureHas('img/second.png')).toBe(true);
		expect(requested).toEqual(['Z:/work dir/first.png', 'Z:/work dir/second.png']);
		expect(fixtureHas('img/first.png')).toBe(true);
	});
});

test.describe('the plugins’ blocks on the clipboard', () => {
	const OTHER = 'clip-plugins-other';
	const other = () => readFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'index.md'), 'utf8');
	test.afterEach(() => removeArticle(OTHER));

	test('a molecule copied: for other programs its picture and its source; pasted from that HTML alone, a molecule again and no picture', async ({ page }) => {
		appendToFixture('\n目标结尾。\n');
		await openRetainNote(page);
		await editor(page).locator('.science-block').first().click();
		const data = await copied(page);
		expect(data['text/plain']).toBe('```smiles\nCC(=O)Oc1ccccc1C(=O)O\n```\n');
		expect(data['text/html']).toMatch(/data-retainnote-for-others=""><figure><img src="data:image\/svg\+xml;base64,[^"]+" alt="SMILES · CC\(=O\)Oc1ccccc1C\(=O\)O"/u);
		expect(data['text/html']).toContain('<code>CC(=O)Oc1ccccc1C(=O)O</code>');
		const molecules = await editor(page).locator('.science-block').count();
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		// Its own kind gone (another program's copy of it, say): the HTML read, what is for others left out.
		await pasteHere(page, { 'text/html': data['text/html']!.replace(/ data-retainnote-blocks="[^"]*"/u, ''), 'text/plain': data['text/plain']! });
		await expect(editor(page).locator('.science-block')).toHaveCount(molecules + 1);
		const saved = await save(page);
		expect(saved).toMatch(/目标结尾。\n\n```smiles\nCC\(=O\)Oc1ccccc1C\(=O\)O\n```\n$/u);
		expect(saved).not.toContain('data:image');
	});

	test('a chart’s outputs go with it to another page; in a table’s cell it is its title', async ({ page }) => {
		writeFixtureFile('assets/ts.out', 'not really an output\n');
		appendToFixture('\n```energy\ntitle: 源反应\n反应物 0\nTS 12.3 @./assets/ts.out\n```\n\n| 甲 | 乙 |\n| --- | --- |\n| 格左右 | 丁 |\n');
		writeArticle(OTHER, '---\ntitle: 另一页\npubDate: 2026-10-01\ndraft: true\n---\n\n另一页的正文。\n');
		await openRetainNote(page);
		await selectByHandle(page, editor(page).locator('.milkdown-code-block').filter({ hasText: '源反应' }));
		const data = await copied(page);
		expect(data['text/html']).toMatch(/data-retainnote-for-others=""><figure><img src="data:image\/svg\+xml/u);
		expect(JSON.parse(data['application/x-retainnote-blocks+json']!).files).toEqual(['assets/ts.out']);
		// In a cell: its title, as code.
		await caretBetween(page, '格左', '右');
		await pasteHere(page, data);
		expect(await save(page)).toContain('| 格左`源反应`右 | 丁 |');
		// In another page: its output with it.
		await page.locator('#article-list .page-row', { hasText: '另一页' }).click();
		await expect(page.locator('#breadcrumb-title')).toHaveText('另一页');
		await editor(page).getByText('另一页的正文。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		// In once its output is in the page (the files are copied first).
		await expect(editor(page).locator('.milkdown-code-block').filter({ hasText: '源反应' })).toHaveCount(1);
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(other).toContain('TS 12.3 @./assets/ts.out\n```');
		expect(existsSync(join(process.env.RETAINNOTE_BLOG_DIR!, OTHER, 'assets', 'ts.out'))).toBe(true);
	});

	test('a calculation pasted is one of its own: another id, none of the copied one’s runs', async ({ page }) => {
		appendToFixture('\n```job id=water-opt program=xtb args="--opt" host=local title=水 run=20261019-153012\n3\nwater\nO 0 0 0.1173\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n```\n\n目标结尾。\n');
		await openRetainNote(page);
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('Home');
		for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp');
		const data = await copied(page);
		expect(data['text/plain']).toContain('```job id=water-opt');
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, data);
		const saved = await save(page);
		const ids = [...saved.matchAll(/```job id=([a-z0-9-]+)([^\n]*)/gu)];
		expect(ids).toHaveLength(2);
		expect(ids[0]![1]).toBe('water-opt');
		expect(ids[1]![1]).toMatch(/^job-[a-z0-9]{6}$/u);
		expect(ids[1]![2]).not.toContain('run=');
		expect(ids[1]![2]).toContain('title=水');
	});
});

// Where a paste goes, what it becomes there: one test a rule (docs/features/editor.md, 粘贴到哪里变成什么).
test.describe('the rules of where a paste goes', () => {
	test('on a line of its own: the line becomes the blocks', async ({ page }) => {
		appendToFixture('\n目标结尾。\n\n最后一段。\n');
		await openRetainNote(page);
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await pasteHere(page, { 'text/plain': '## 贴进来的标题\n\n一段' });
		expect(await save(page)).toContain('目标结尾。\n\n## 贴进来的标题\n\n一段\n\n最后一段。\n');
	});

	test('in a list item, a quote, a callout: the blocks go in it, it is not split', async ({ page }) => {
		appendToFixture('\n- 目标列表左边右边\n\n> [!NOTE]\n> 目标提示左边右边\n');
		await openRetainNote(page);
		await caretBetween(page, '目标列表左边', '右边');
		await pasteHere(page, { 'text/plain': `${F}smiles\nCCO\n${F}\n\n一段` });
		await caretBetween(page, '目标提示左边', '右边');
		await pasteHere(page, { 'text/plain': `${F}smiles\nCCN\n${F}\n\n二段` });
		const saved = await save(page);
		// The line split round them, both halves still in it.
		expect(saved).toContain('- 目标列表左边\n  ```smiles\n  CCO\n  ```\n  一段\n\n  右边\n');
		expect(saved).toMatch(/> \[!NOTE\]\n> 目标提示左边\n>\n> ```smiles\n> CCN\n> ```\n>\n> 二段\n>\n> 右边\n/u);
	});

	test('in code: a block of code copied whole is its code, not its fence; anything else its Markdown', async ({ page }) => {
		appendToFixture('\n```python\nprint("源代码")\n```\n\n```text\n目标代码\n```\n');
		await openRetainNote(page);
		await selectByHandle(page, editor(page).locator('.milkdown-code-block').filter({ hasText: '源代码' }));
		const data = await copied(page);
		expect(data['text/plain']).toBe('```python\nprint("源代码")\n```\n');
		await editor(page).locator('.cm-line', { hasText: '目标代码' }).click();
		await page.keyboard.press('End');
		await pasteHere(page, data);
		expect(await save(page)).toContain('```text\n目标代码print("源代码")\n```');
	});

	test('in a formula’s source: a formula copied whole is its TeX, not its $$', async ({ page }) => {
		appendToFixture('\n$$\ny = z\n$$\n');
		await openRetainNote(page);
		await pasteSourceOf(page);
		expect(await save(page)).toContain('$$\ny = z\\sum_i x_i\n$$');
	});

	test('in the AI’s input: a molecule drawn as in an article, a calculation its fence; what is said is Markdown', async ({ page }) => {
		appendToFixture('\n```job id=water-opt program=xtb args="--opt" host=local title=水\n@file ./assets/water.xyz\n```\n\n目标结尾。\n');
		await openRetainNote(page);
		await editor(page).locator('.science-block').first().click();
		const molecule = await copied(page);
		await editor(page).getByText('目标结尾。', { exact: true }).click();
		await page.keyboard.press('Home');
		for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp');
		const job = await copied(page);
		await page.locator('#side-tab-ai').click();
		const input = page.locator('#side-ai .ai-input .ProseMirror');
		await input.click();
		for (const data of [molecule, job]) {
			await page.evaluate((data) => {
				const clipboard = new DataTransfer();
				for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
				document.querySelector('#side-ai .ai-input .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
			}, data);
		}
		await expect(input.locator('.science-block')).toHaveCount(1);
		const told = page.waitForRequest((request) => request.url().endsWith('/prompt') && request.method() === 'POST');
		await page.locator('#side-ai').getByRole('button', { name: '发送' }).click();
		const said = (JSON.parse((await told).postData() ?? '{}') as { text: string }).text;
		expect(said).toContain('```smiles\nCC(=O)Oc1ccccc1C(=O)O\n```');
		expect(said).toMatch(/```job id=[a-z0-9-]+ program=xtb args="--opt" host=local title=水\n@file \.\/assets\/water\.xyz\n```/u);
	});
});

test('a picture copied from an article, pasted into the AI’s input: the picture, nothing broken', async ({ page }) => {
	writeFixtureFile('img/plot.png', readFileSync(new URL('./fixtures/plot.png', import.meta.url)));
	appendToFixture('\n![图](./img/plot.png)\n');
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await openRetainNote(page);
	await selectByHandle(page, editor(page).locator('figure').filter({ has: page.locator('img[alt="图"]') }).first());
	const data = await copied(page);
	await page.locator('#side-tab-ai').click();
	const input = page.locator('#side-ai .ai-input .ProseMirror');
	await input.click();
	await page.evaluate((data) => {
		const clipboard = new DataTransfer();
		for (const [type, value] of Object.entries(data)) clipboard.setData(type, value);
		document.querySelector('#side-ai .ai-input .ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
	}, data);
	// Its Markdown has no title: read before as null, which the picture does not take (the paste failed).
	await expect(input.locator('img[alt="图"]')).toHaveCount(1);
	expect(errors).toEqual([]);
});

/** A formula block copied whole (its handle), pasted into the source of the last formula block (opened by a click). */
async function pasteSourceOf(page: Page): Promise<void> {
	await selectByHandle(page, editor(page).locator('.pm-display-math').first());
	const data = await copied(page);
	expect(data['text/plain']).toBe('$$\n\\sum_i x_i\n$$\n');
	await editor(page).locator('.pm-display-math').last().click();
	const source = page.locator('.pm-source-popup-input');
	await expect(source).toBeFocused();
	await page.keyboard.press('End');
	await pasteHere(page, data);
	await page.keyboard.press('Escape');
}
