import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';
import { buildBlocks } from '@blog/kernel/testing.mjs';

import * as chemistry from '../../plugins/chemistry/build.mjs';
import { appendToFixture, editor, openRetainNote, removeArticle, resetFixture, slug, writeArticle, writeFixtureFile } from './retainnote.ts';

// A structure file of the article (```xyz with `@file ./assets/water.xyz`) is drawn as if its text were in the block,
// in the editor and on the published page; what cannot be drawn says why, in that block alone.

const WATER = '3\nwater\nO 0 0 0.1173\nH 0 0.7572 -0.4692\nH 0 -0.7572 -0.4692\n';
/** Ethanol without its hydrogens, its name line empty. */
const molfile = (z: string) => ['', '  made', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
	`   -1.2990    0.7500${z.padStart(10)} C   0  0  0  0  0  0  0  0  0  0  0  0`,
	'    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
	'    1.2990    0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
	'  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', 'M  END', ''].join('\n');

const FILES: Record<string, string | Buffer> = {
	'water.xyz': `\ufeff${WATER.replaceAll('\n', '\r\n')}`,
	'path.xyz': WATER + WATER.replace('0.1173', '0.3000'),
	'mol.smi': 'CC(=O)Oc1ccccc1C(=O)O aspirin\nCCO ethanol\n',
	'flat.sdf': molfile('0.0000'),
	'space.mol': molfile('0.9000'),
	'water.gjf': '%chk=a.chk\r\n# hf\r\n\r\nwater\r\n\r\n0 1\r\nO 0 0 0.1173\r\nH 0 0.7572 -0.4692\r\nH 0 -0.7572 -0.4692\r\n\r\n',
	'empty.xyz': '',
	'page.xyz': '<!doctype html>\n<p>',
	'page.sdf': '%PDF-1.7\n',
	'binary.mol': Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0]),
	'crowd.xyz': `4001\ncrowd\n${Array.from({ length: 4001 }, (_, index) => `C ${index % 20} ${Math.floor(index / 20) % 20} ${Math.floor(index / 400)}`).join('\n')}\n`,
	'large.xyz': `1\n${'x'.repeat(8 * 1024 * 1024)}\nH 0 0 0\n`,
};
const DRAWN = [
	['xyz height=300 width=60%', 'water.xyz', '3d'],
	['xyz', 'path.xyz', '3d'],
	['smiles', 'mol.smi', '2d'],
	['sdf', 'flat.sdf', '2d'],
	['mol height=280', 'space.mol', '3d'],
	['gjf', 'water.gjf', '3d'],
] as const;
const REFUSED = [
	['xyz', 'gone.xyz', '找不到文件 ./assets/gone.xyz'],
	['xyz', 'empty.xyz', '文件是空的'],
	['xyz', 'page.xyz', '画不出来：第 1 行，应该是原子个数'],
	['sdf', 'page.sdf', '文件里没有 SDF / MOL 结构'],
	['mol', 'binary.mol', '这不是文本文件'],
	['xyz', 'large.xyz', '文件超过 8 MB'],
	['xyz', 'crowd.xyz', '画不出来：有 4001 个原子'],
] as const;
const fences = (blocks: ReadonlyArray<readonly [string, string, string]>) => blocks.map(([info, file]) => `\`\`\`${info}\n@file ./assets/${file}\n\`\`\``).join('\n\n');

const shots = process.env.MOLECULE_SHOTS;
async function shoot(figure: Locator, name: string): Promise<void> {
	if (!shots) return;
	mkdirSync(shots, { recursive: true });
	await figure.screenshot({ path: join(shots, `${name}.png`) });
}

const figureOf = (page: Page, file: string) => page.locator('.chem-viewer').filter({ has: page.locator('figcaption', { hasText: `./assets/${file}` }) });

/** How many pixels of a 3D picture are not its background's. */
const inked = (figure: Locator) => figure.locator('.chem-stage canvas').evaluate((canvas: HTMLCanvasElement) => {
	const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
	let count = 0;
	for (let at = 0; at < data.length; at += 4) if (Math.abs(data[at] - data[0]) + Math.abs(data[at + 1] - data[1]) + Math.abs(data[at + 2] - data[2]) > 60) count += 1;
	return count;
});

async function checkDrawn(page: Page, where: string): Promise<void> {
	for (const [, file, kind] of DRAWN) {
		const figure = figureOf(page, file);
		await figure.scrollIntoViewIfNeeded();
		await expect(figure).toHaveClass(new RegExp(`chem-${kind}`, 'u'));
		if (kind === '2d') await expect(figure.locator('.chem-stage svg path').first()).toBeVisible();
		else await expect.poll(() => inked(figure)).toBeGreaterThan(500);
		await expect(figure).not.toHaveClass(/chem-error/u);
		await shoot(figure, `${where}-${file.replace('.', '-')}`);
	}
	await expect(figureOf(page, 'mol.smi').locator('.chem-warning')).toHaveText('文件里有 2 个结构，只画第一个');
	await expect(figureOf(page, 'path.xyz').locator('.chem-frames-at')).toHaveText('第 1 / 2 帧');
	await expect(figureOf(page, 'water.xyz').locator('.chem-frames')).toHaveCount(0);
	// The size on the fence, the one known to be in space only once read too.
	expect((await figureOf(page, 'water.xyz').locator('.chem-stage').boundingBox())!.height).toBe(300);
	expect((await figureOf(page, 'space.mol').locator('.chem-stage').boundingBox())!.height).toBe(280);
}

async function checkRefused(page: Page, where: string): Promise<void> {
	for (const [, file, says] of REFUSED) {
		const figure = figureOf(page, file);
		await figure.scrollIntoViewIfNeeded();
		await expect(figure).toHaveClass(/chem-error/u);
		await expect(figure.locator('.chem-stage')).toContainText(says);
		await shoot(figure, `${where}-${file.replace('.', '-')}`);
	}
}

const theme = (page: Page, name: 'light' | 'dark') => page.evaluate((next) => {
	document.documentElement.dataset.theme = next;
	window.dispatchEvent(new Event('themechange'));
}, name);

test.beforeEach(() => {
	resetFixture();
	for (const [name, text] of Object.entries(FILES)) writeFixtureFile(`assets/${name}`, text);
});

test('structure files are drawn in the editor as if written in the block, light and dark', async ({ page }) => {
	appendToFixture(`\n${fences(DRAWN)}\n`);
	await openRetainNote(page);
	await checkDrawn(page, 'editor-light');
	await theme(page, 'dark');
	await checkDrawn(page, 'editor-dark');
	// One known to be in space only once read is let in and turned like the others.
	await expect(figureOf(page, 'space.mol')).toHaveClass(/has-block-stage/u);
});

test('a file’s trajectory is the picture its text in the block is', async ({ page }) => {
	appendToFixture(`\n\`\`\`xyz\n@file ./assets/path.xyz\n\`\`\`\n\n\`\`\`xyz\n${FILES['path.xyz']}\`\`\`\n`);
	await openRetainNote(page);
	const blocks = editor(page).locator('.science-block');
	const pictures: string[] = [];
	for (const figure of [blocks.nth(-2), blocks.nth(-1)]) {
		await figure.scrollIntoViewIfNeeded();
		await expect.poll(() => inked(figure)).toBeGreaterThan(500);
		pictures.push(await figure.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL()));
	}
	expect(pictures[0]).toBe(pictures[1]);
});

test('a structure file that cannot be drawn says why, and the page opens', async ({ page }) => {
	appendToFixture(`\n${fences(REFUSED)}\n\n最后一段。\n`);
	await openRetainNote(page);
	await checkRefused(page, 'editor');
	await expect(editor(page).getByText('最后一段。', { exact: true })).toBeVisible();
});

test('a view turned to is saved by the file’s path, and shown again', async ({ page }) => {
	appendToFixture('\n```mol\n@file ./assets/space.mol\n```\n');
	await openRetainNote(page);
	const figure = figureOf(page, 'space.mol');
	await figure.scrollIntoViewIfNeeded();
	await figure.getByRole('button', { name: '保存视角到页面' }).click();
	await expect(figure.locator('.chem-view-controls span')).toHaveText('视角已写入页面配置');
	// Another molecule in the file: the view is the path's.
	writeFixtureFile('assets/space.mol', molfile('1.5000'));
	await page.reload();
	await figure.scrollIntoViewIfNeeded();
	await expect(figure.locator('.chem-view-controls span')).toHaveText('已载入页面视角');
});

test('a file read late is not drawn in the block changed meanwhile', async ({ page }) => {
	appendToFixture('\n```xyz\n@file ./assets/water.xyz\n```\n');
	let release = () => {};
	const held = new Promise<void>((resolve) => { release = resolve; });
	await page.route('**/files/assets/water.xyz', async (route) => {
		await held;
		await route.continue();
	});
	await openRetainNote(page);
	const late = figureOf(page, 'water.xyz');
	await late.scrollIntoViewIfNeeded();
	await expect(late.locator('.chem-stage')).toHaveText('正在读取结构文件…');
	const block = editor(page).locator('.science-block').last();
	await block.hover();
	await block.locator('.science-block-edit').click();
	await page.getByRole('tab', { name: '源码' }).click();
	await page.locator('.science-sheet-source').fill('@file ./assets/gone.xyz');
	await expect(block.locator('.chem-stage')).toContainText('找不到文件');
	release();
	await page.waitForTimeout(500);
	await expect(block.locator('.chem-stage')).toContainText('找不到文件');
	await expect(block.locator('canvas')).toHaveCount(0);
});

test('a page beside the one open draws its own files, scrolled to later too', async ({ page }) => {
	const other = 'molecule-files-other';
	const text = Array.from({ length: 80 }, (_, index) => `第 ${index} 段。`).join('\n\n');
	try {
		writeArticle(other, `---\ntitle: '旁边的分子'\ndescription: ''\npubDate: '2026-12-28'\ntags: []\ndraft: true\n---\n\n${text}\n\n\`\`\`xyz\n@file ./assets/only-here.xyz\n\`\`\`\n`);
		mkdirSync(join(process.env.RETAINNOTE_BLOG_DIR!, other, 'assets'), { recursive: true });
		writeFileSync(join(process.env.RETAINNOTE_BLOG_DIR!, other, 'assets', 'only-here.xyz'), WATER);
		await openRetainNote(page);
		await page.locator('.page-item', { has: page.locator('.page-title', { hasText: '旁边的分子' }) }).locator('.page-row').click({ button: 'right' });
		await page.getByRole('menuitem', { name: '在旁边打开' }).click();
		const figure = figureOf(page, 'only-here.xyz');
		await figure.scrollIntoViewIfNeeded();
		await expect.poll(() => inked(figure)).toBeGreaterThan(500);
	} finally {
		removeArticle(other);
	}
});

test('a .smi dropped on the editor becomes a SMILES block of the file', async ({ page }) => {
	await openRetainNote(page);
	const text = editor(page).getByText('结尾段落。', { exact: true });
	await text.scrollIntoViewIfNeeded();
	const box = (await text.boundingBox())!;
	await page.evaluate(({ x, y }) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File(['CCO ethanol\n'], 'ethanol.smi'));
		document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, clientX: x, clientY: y, bubbles: true, cancelable: true }));
	}, { x: box.x + box.width - 2, y: box.y + box.height / 2 });
	await expect(figureOf(page, 'ethanol.smi').locator('.chem-stage svg path').first()).toBeVisible();
});

test('structure files are drawn on the published page, light and dark; what cannot be says why', async ({ page }) => {
	const article = join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'index.md');
	expect(existsSync(article)).toBe(true);
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(chemistry) });
	const value = `${fences(DRAWN)}\n\n${fences(REFUSED)}\n\n最后一段。\n`;
	const html = String(await unified().use(remarkParse).use(remarkPlugins as never).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins as never).use(rehypeStringify).process(new VFile({ value, path: article })));
	const css = readFileSync(new URL('../../src/retainnote/design.css', import.meta.url), 'utf8').replace(/@(?:import|theme|source|plugin)[^;{]*;/gu, '');
	await page.route('**/test-published-molecules', (route) => route.fulfill({
		contentType: 'text/html; charset=utf-8',
		body: `<!doctype html><html data-theme="light"><head><style>${css}</style><style>body { background: var(--surface); width: 720px; margin: auto }</style></head><body>${html}<script type="module">
			import * as chemistry from '/plugins/chemistry/page.ts';
			import { startPage } from '/packages/kernel/page.ts';
			await startPage({ '/plugins/chemistry/page.ts': chemistry }, '${slug}');
		</script></body></html>`,
	}));
	await page.goto('/test-published-molecules');
	await checkDrawn(page, 'blog-light');
	await checkRefused(page, 'blog');
	await expect(page.getByText('最后一段。')).toBeVisible();
	await theme(page, 'dark');
	await checkDrawn(page, 'blog-dark');
});
