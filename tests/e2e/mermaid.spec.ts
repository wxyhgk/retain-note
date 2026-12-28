import { expect, test, type Locator, type Page } from '@playwright/test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';

import * as mermaid from '../../plugins/mermaid/build.mjs';
import { appendToFixture, editor, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// Diagrams in an article (```mermaid, plugins/mermaid): shown as their picture, their code, or both, redrawn as they change.

test.beforeEach(() => resetFixture());

const block = (page: Page) => editor(page).locator('.milkdown-code-block[data-diagram]');
const picture = (where: Locator) => where.locator('img.note-mermaid-picture');
const mistake = (where: Locator) => where.locator('.note-mermaid-mistake');
const drawnSource = async (where: Locator) => decodeURIComponent((await picture(where).getAttribute('src')) ?? '');
const view = (where: Locator, name: '只看图' | '代码和图' | '只看代码') => where.getByRole('button', { name, exact: true });

async function save(page: Page): Promise<string> {
	await page.waitForTimeout(300);
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	return savedMarkdown();
}

test('/mermaid puts in a small diagram with its code open; it follows the code, and a mistake is told over the last good one', async ({ page }) => {
	await openRetainNote(page);
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/mermaid');
	await expect(page.locator('.milkdown-slash-menu .menu-groups [data-index] .menu-item-label')).toHaveText(['Mermaid 图']);
	await page.waitForTimeout(100);
	await page.keyboard.press('Enter');

	const diagram = block(page);
	await expect(picture(diagram)).toBeVisible();
	await expect(diagram).toHaveAttribute('data-diagram', 'both');
	await expect(diagram.locator('.cm-content')).toBeFocused();
	expect(await drawnSource(diagram)).toContain('结束');

	// Typed on at once, at the end of the example.
	await page.keyboard.type('\nB --> C[归档]');
	await expect.poll(() => drawnSource(diagram)).toContain('归档');
	await expect(mistake(diagram)).toBeHidden();

	// Never empty while it is drawn again, nor when it cannot be.
	await diagram.evaluate((element) => {
		const seen = { without: 0 };
		Object.assign(window, { seen });
		const look = () => {
			if (!element.querySelector('img.note-mermaid-picture')) seen.without += 1;
			requestAnimationFrame(look);
		};
		look();
	});
	await page.keyboard.type('\nC -> D');
	await expect(mistake(diagram)).toHaveText('第 4 行读不懂：C -> D');
	expect(await drawnSource(diagram)).toContain('归档');
	await page.keyboard.press('Backspace');
	await page.keyboard.press('Backspace');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('-> D[复查]');
	await expect.poll(() => drawnSource(diagram)).toContain('复查');
	await expect(mistake(diagram)).toBeHidden();
	expect(await page.evaluate(() => (window as unknown as { seen: { without: number } }).seen.without)).toBe(0);

	// Only looked at: nothing said of it in the file.
	await view(diagram, '只看图').click();
	await expect(diagram.locator('.codemirror-host')).toBeHidden();
	expect(await save(page)).toContain('```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n');
});

test('an article’s diagram opens as its picture; the view chosen is kept in its fence, undone in one step', async ({ page }) => {
	appendToFixture('\n```mermaid title="a b"\nflowchart LR\n  A[甲] --> B[乙]\n```\n');
	await openRetainNote(page);
	const diagram = block(page);
	await expect(picture(diagram)).toBeVisible();
	await expect(diagram).toHaveAttribute('data-diagram', 'picture');
	await expect(diagram.locator('.codemirror-host')).toBeHidden();

	await view(diagram, '代码和图').click();
	await expect(diagram.locator('.cm-content')).toBeVisible();
	await expect(picture(diagram)).toBeVisible();
	expect(await save(page)).toContain('```mermaid title="a b" view=both\n');
	await view(diagram, '只看代码').click();
	await expect(picture(diagram)).toBeHidden();
	await expect(diagram.locator('.cm-content')).toBeVisible();
	expect(await save(page)).toContain('```mermaid title="a b" view=code\n');
	await editor(page).locator('p', { hasText: '结尾段落' }).click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(diagram).toHaveAttribute('data-diagram', 'both');
	await expect(view(diagram, '代码和图')).toHaveAttribute('aria-pressed', 'true');

	await page.reload();
	await expect(diagram.locator('.cm-content')).toBeVisible();
	await view(diagram, '只看图').click();
	expect(await save(page)).toContain('```mermaid title="a b"\nflowchart LR\n  A[甲] --> B[乙]\n```');
});

test('the caret does not go into code that is not shown: the diagram is selected, as a picture is', async ({ page }) => {
	appendToFixture('\n上一行。\n\n```mermaid\nflowchart LR\n  A[甲] --> B[乙]\n```\n\n下一行。\n');
	await openRetainNote(page);
	const diagram = block(page);
	await expect(picture(diagram)).toBeVisible();
	await editor(page).locator('p', { hasText: '下一行' }).click();
	await page.keyboard.press('Home');
	await page.keyboard.press('Backspace');
	await expect(diagram).toHaveClass(/selected/u);
	await page.keyboard.press('ArrowUp');
	await page.keyboard.type('接着');
	await expect(editor(page).locator('p', { hasText: '接着' })).toHaveText(/^(?=.*上).*行。/u);
	expect(await save(page)).toContain('```mermaid\nflowchart LR\n  A[甲] --> B[乙]\n```\n\n下一行。');
	await picture(diagram).click();
	await expect(diagram).toHaveClass(/selected/u);
	await page.keyboard.press('Backspace');
	await expect(diagram).toHaveCount(0);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(picture(diagram)).toBeVisible();
});

test('one that cannot be drawn says where, and shows its code; a code block turned into Mermaid keeps its code in sight', async ({ page }) => {
	appendToFixture('\n```mermaid\n%% 说明\nflowchart LR\n  A -> B\n```\n\n```text\nflowchart LR\n  A[甲] --> B[乙]\n```\n');
	await openRetainNote(page);
	const broken = block(page).first();
	await expect(mistake(broken)).toHaveText('第 3 行读不懂：A -> B');
	await expect(broken.locator('.cm-content')).toBeVisible();

	const plain = editor(page).locator('.milkdown-code-block', { hasText: '甲' });
	await plain.locator('.language-button').click();
	await plain.locator('.search-input').fill('mermaid');
	await plain.locator('.language-list-item', { hasText: 'mermaid' }).click();
	await expect(picture(plain)).toBeVisible();
	await expect(plain.locator('.cm-content')).toBeVisible();
	expect(await save(page)).toContain('```mermaid\nflowchart LR\n  A[甲] --> B[乙]\n```');
	// Another language again: a code block as the others.
	await plain.locator('.language-button').click();
	await plain.locator('.search-input').fill('yaml');
	await plain.locator('.language-list-item', { hasText: /^YAML$/iu }).click();
	await expect(plain.locator('.note-mermaid-views')).toHaveCount(0);
	await expect(plain.locator('.cm-content')).toBeVisible();
});

test('it follows light and dark, and a wide one is shown whole and large', async ({ page }) => {
	appendToFixture(`\n\`\`\`mermaid\nflowchart LR\n  accTitle: 长流程\n${Array.from({ length: 16 }, (_, at) => `  N${at}[第 ${at} 步要做的事] --> N${at + 1}[第 ${at + 1} 步要做的事]`).join('\n')}\n\`\`\`\n`);
	await openRetainNote(page);
	const diagram = block(page);
	await expect(picture(diagram)).toBeVisible();
	await expect(picture(diagram)).toHaveAttribute('alt', '长流程');
	const light = await picture(diagram).getAttribute('src');
	await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
	await expect.poll(() => picture(diagram).getAttribute('src')).not.toBe(light);

	const [whole, text] = [await picture(diagram).boundingBox(), await editor(page).boundingBox()];
	expect(whole!.width).toBeLessThanOrEqual(text!.width);
	await diagram.hover();
	await diagram.getByRole('button', { name: '放大看' }).click();
	const large = page.getByRole('dialog', { name: '长流程' });
	const image = large.getByRole('img');
	await expect(image).toBeVisible();
	const fitted = (await image.boundingBox())!.width;
	expect(fitted).toBeGreaterThan(whole!.width);
	await large.getByRole('button', { name: '原大' }).click();
	await expect.poll(async () => (await image.boundingBox())!.width).toBeGreaterThan(fitted * 1.2);
	await page.keyboard.press('Escape');
	await expect(large).toHaveCount(0);
});

test('Mermaid is asked for by a diagram near the screen, not by an article without one, nor for one far below', async ({ page }) => {
	const asked: string[] = [];
	page.on('request', (request) => {
		if (/mermaid/u.test(request.url().split('/node_modules/')[1] ?? '')) asked.push(request.url());
	});
	appendToFixture(`\n${Array.from({ length: 120 }, (_, at) => `第 ${at} 段。`).join('\n\n')}\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n`);
	await openRetainNote(page);
	await page.waitForTimeout(800);
	expect(asked).toEqual([]);
	await editor(page).locator('.milkdown-code-block').last().scrollIntoViewIfNeeded();
	await expect(picture(block(page))).toBeVisible();
	expect(asked.length).toBeGreaterThan(0);
});

test('the published page draws it from its code, as its fence says; one it cannot draw stays as code', async ({ page }) => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(mermaid) });
	const html = String(await unified()
		.use(remarkParse)
		.use(remarkPlugins as never)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypePlugins as never)
		.use(rehypeStringify)
		.process('```mermaid\nflowchart LR\n  A[甲] --> B[乙]\n```\n\n```mermaid view=both\nflowchart LR\n  C --> D\n```\n\n```mermaid view=code\nflowchart LR\n  E --> F\n```\n\n```mermaid\nflowchart LR\n  G -> H\n```'));
	await page.route('**/published-mermaid-fixture', (route) => route.fulfill({
		contentType: 'text/html; charset=utf-8',
		body: `<!doctype html><meta charset="utf-8">${html}<script type="module">
			import { startPage } from '/packages/kernel/page.ts';
			import * as mermaid from '/plugins/mermaid/page.ts';
			await startPage({ '/plugins/mermaid/page.ts': mermaid }, 'mermaid-fixture');
		</script>`,
	}));
	await page.goto('/published-mermaid-fixture');
	await expect(page.locator('img.note-mermaid-picture')).toHaveCount(2);
	const codes = page.locator('pre');
	await expect(codes.nth(0)).toBeHidden();
	await expect(codes.nth(1)).toBeVisible();
	await expect(codes.nth(2)).toBeVisible();
	await expect(codes.nth(3)).toBeVisible();
	await page.locator('img.note-mermaid-picture').first().click();
	await expect(page.getByRole('dialog')).toBeVisible();
});
