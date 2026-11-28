import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';

import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';

import * as buildQc from '../../plugins/qc/build.mjs';
import { appendToFixture, editor, openRetainNote, resetFixture, writeFixtureFile } from './retainnote.ts';

const outputs = new URL('../../packages/compute/test/fixtures/qc/', import.meta.url);
const output = (name: string) => readFileSync(new URL(name, outputs), 'utf8');

test.beforeEach(() => resetFixture());

async function openResult(page: Page, name: string, text = output(name)) {
	writeFixtureFile(`assets/${name}`, text);
	appendToFixture(`\n\`\`\`qc\n@file ./assets/${name}\n\`\`\`\n`);
	await openRetainNote(page);
	const card = editor(page).locator('.qc-block .job-card');
	await expect(card.locator('.job-state')).toHaveText('正常结束');
	await card.dblclick();
	return page.getByRole('tabpanel', { includeHidden: false });
}

test('the strongest IR peak animates its mode and changing the width or scale redraws the spectrum', async ({ page }, info) => {
	await page.emulateMedia({ colorScheme: 'light' });
	const result = await openResult(page, 'hcn-ts-orca.out');
	const chart = result.getByRole('img', { name: '红外光谱', exact: true });
	const wave = chart.locator('polyline');
	const canvas = result.locator('.job-vibration-view canvas');
	await expect(canvas).toBeVisible();
	const peak = chart.locator('[data-line="2"]');
	await expect(peak.locator('title')).toHaveText('2627.0 cm⁻¹ · 150.8 km/mol');
	await expect(chart.locator('[data-line="0"]')).toHaveCount(0);
	await expect(result.locator('.job-mode-lists .is-imaginary button')).toHaveText('-1121.8');
	const before = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
	const position = await peak.evaluate((node) => {
		const line = node as SVGLineElement;
		const middle = (line.y1.baseVal.value + line.y2.baseVal.value) / 2;
		return new DOMPoint(line.x1.baseVal.value, middle).matrixTransform(line.getScreenCTM()!).toJSON();
	});
	await page.mouse.click(position.x + 3, position.y);
	await expect(peak).toHaveClass(/is-selected/u);
	await expect(result.getByRole('button', { name: '2627.0' })).toHaveAttribute('aria-pressed', 'true');
	await expect(result.locator('.job-mode-label')).toContainText('第 3 个振动');
	await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL())).not.toBe(before);

	const curve = await wave.getAttribute('points');
	const width = result.getByRole('spinbutton', { name: '半峰宽（cm⁻¹）' });
	await expect(width).toHaveValue('10');
	await width.fill('45');
	await width.press('Tab');
	await expect(wave).not.toHaveAttribute('points', curve!);

	const scale = result.getByRole('spinbutton', { name: '频率校正因子' });
	await scale.fill('0.95');
	await scale.press('Tab');
	await expect(peak.locator('title')).toHaveText('2495.7 cm⁻¹ · 150.8 km/mol');
	await expect(peak).toHaveClass(/is-selected/u);
	await expect(result.locator('.job-mode-lists .is-imaginary button')).toHaveText('-1121.8');

	const dialog = page.locator('.block-sheet');
	await dialog.screenshot({ path: info.outputPath('ir-light.png') });
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await dialog.screenshot({ path: info.outputPath('ir-dark.png') });
});

test('the UV–Vis axis switches between wavelength and energy with Gaussian broadening', async ({ page }) => {
	// The real fixture has only zero oscillator strengths. Give one printed transition a nonzero strength for this view test.
	const text = output('co2-td-g16.log').replace(/(Excited State\s+1:[^\n]* f=)0\.0000/u, (_, transition: string) => transition + '0.1260');
	const result = await openResult(page, 'co2-td-g16.log', text);
	const section = result.locator('.job-section', { has: page.getByText('紫外–可见光谱', { exact: true }) });
	const chart = section.getByRole('img');
	await expect(chart).toHaveAccessibleName('紫外–可见光谱（nm）');
	await expect(chart.locator('.job-stick')).toHaveCount(1);
	await expect(chart.locator('.job-stick title')).toContainText('f = 0.1260');
	const before = await chart.locator('polyline').getAttribute('points');
	await section.getByRole('combobox', { name: '横轴' }).selectOption('eV');
	await expect(chart).toHaveAccessibleName('紫外–可见光谱（eV）');
	await expect(chart.locator('polyline')).not.toHaveAttribute('points', before!);
	await expect(result.locator('.qc-excited tr')).toHaveCount(7);
});

test('a UV–Vis result with only forbidden transitions reports their zero strengths', async ({ page }) => {
	const result = await openResult(page, 'co2-td-g16.log');
	await expect(result.getByText('没有振子强度大于零的跃迁')).toBeVisible();
	await expect(result.locator('.qc-excited tr')).toHaveCount(7);
});

test('the blog card opens the same interactive spectrum from its published output', async ({ page }) => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(buildQc) });
	const article = await unified()
		.use(remarkParse)
		.use(remarkPlugins as never)
		.use(remarkRehype)
		.use(rehypePlugins as never)
		.use(rehypeStringify)
		.process(new VFile({ value: '\`\`\`qc\n@file ./assets/hcn-ts-orca.out\n\`\`\`' }));
	await page.route('**/article-assets/spectra/assets/hcn-ts-orca.out', (route) =>
		route.fulfill({ contentType: 'text/plain', body: output('hcn-ts-orca.out') }));
	await page.route('**/qc-blog-fixture', (route) => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html><html lang="zh"><head><meta charset="utf-8"></head><body>${article}
			<script type="module">
				import { startPage } from '/packages/kernel/page.ts';
				import * as qc from '/plugins/qc/page.ts';
				startPage({ '/plugins/qc/page.ts': qc }, 'spectra');
			</script>
		</body></html>`,
	}));
	await page.goto('/qc-blog-fixture');
	await page.getByRole('button', { name: 'hcn-ts-orca.out：打开结果' }).click();
	const chart = page.getByRole('img', { name: '红外光谱' });
	await expect(chart.locator('.job-stick')).toHaveCount(2);
	await page.getByRole('button', { name: '2627.0' }).click();
	await expect(chart.locator('[data-line="2"]')).toHaveClass(/is-selected/u);
});
