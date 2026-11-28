import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { VFile } from 'vfile';

import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';
import * as qc from '../../plugins/qc/build.mjs';
import { appendToFixture, editor, openRetainNote, resetFixture, slug, writeFixtureFile } from './retainnote.ts';

const fixtures = new URL('../../packages/compute/test/fixtures/qc/', import.meta.url);
const gaussian = 'hcn-irc-g16.log';
const orca = 'hcn-irc-orca.out';
const orcaTrajectory = 'hcn-irc-orca_IRC_Full_trj.xyz';
const qcFence = (output: string) => '\n```qc\n@file ./assets/' + output + '\n```\n';
const sheet = (page: Page) => page.locator('dialog.block-sheet');

test.beforeEach(() => resetFixture());

function putOutput(output: string, ...companions: string[]) {
	for (const name of [output, ...companions]) writeFixtureFile('assets/' + name, readFileSync(new URL(name, fixtures)));
	appendToFixture(qcFence(output));
}

const pixels = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());

async function checkPlayer(page: Page) {
	await expect(sheet(page).locator('.qc-path-geometry canvas')).toHaveCount(0);
	await sheet(page).getByRole('tab', { name: '路径' }).click();
	const play = sheet(page).getByRole('button', { name: '播放', exact: true });
	const scrub = sheet(page).getByRole('slider', { name: '结构帧' });
	const canvas = sheet(page).locator('.qc-path-geometry canvas');
	await expect(play).toBeEnabled();
	await expect(canvas).toBeVisible();
	const start = await pixels(canvas);
	const second = sheet(page).locator('.qc-path-chart .job-dot').nth(1);
	const box = (await second.boundingBox())!;
	const first = (await sheet(page).locator('.qc-path-chart .job-dot').first().boundingBox())!;
	await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
	await page.mouse.down();
	try {
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
	} finally {
		await page.mouse.up();
	}
	await expect(scrub).toHaveValue('2');
	expect(await pixels(canvas)).not.toBe(start);

	await scrub.press('Home');
	await expect(scrub).toHaveValue('1');
	await play.click();
	await expect(play).toBeVisible();
	await expect(scrub).toHaveValue((await scrub.getAttribute('max'))!);
	const marker = sheet(page).locator('.qc-path-marker');
	await expect(marker).toHaveAttribute('cx', await sheet(page).locator('.qc-path-chart .job-dot').last().getAttribute('cx') ?? '');
	await page.keyboard.press('Escape');
	await expect(canvas).toHaveCount(0);
}

test('scrubs and plays an IRC in the RetainNote calculation sheet', async ({ page }) => {
	putOutput(gaussian);
	await openRetainNote(page);
	const card = editor(page).locator('figure.note-qc');
	await expect(card.locator('.job-kind')).toHaveText('Gaussian 16');
	await card.dblclick();
	await checkPlayer(page);
});

test('reads the ORCA IRC companion after it is placed next to the output', async ({ page }) => {
	putOutput(orca);
	await openRetainNote(page);
	const card = editor(page).locator('figure.note-qc');
	await expect(card.locator('.job-kind')).toHaveText('ORCA 6.1.1');
	await card.dblclick();
	await expect(sheet(page).getByRole('tab', { name: '路径' })).toHaveCount(0);
	writeFixtureFile('assets/' + orcaTrajectory, readFileSync(new URL(orcaTrajectory, fixtures)));
	await checkPlayer(page);
});

test('opens and plays the ORCA trajectory serialized in a published calculation card', async ({ page }) => {
	putOutput(orca, orcaTrajectory);
	const article = join(process.env.RETAINNOTE_BLOG_DIR!, slug, 'index.md');
	expect(existsSync(article)).toBe(true);
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(qc) });
	const html = String(await unified().use(remarkParse).use(remarkPlugins as never).use(remarkRehype, { allowDangerousHtml: true }).use(rehypePlugins as never).use(rehypeStringify).process(new VFile({ value: qcFence(orca), path: article })));
	expect(html).toContain('class="qc-path-data" data-frames=');
	expect(html).toContain('class="qc-path-chart"');
	await page.route('**/test-published-qc', (route) => route.fulfill({
		contentType: 'text/html; charset=utf-8',
		body: `<!doctype html><html><body>${html}<script type="module">
			import * as qc from '/plugins/qc/page.ts';
			import { startPage } from '/packages/kernel/page.ts';
			await startPage({ '/plugins/qc/page.ts': qc }, '${slug}');
		</script></body></html>`,
	}));
	await page.route('**/article-assets/**/' + orca, (route) => route.fulfill({ status: 404 }));
	await page.goto('/test-published-qc');
	await page.locator('figure.note-qc.is-openable').click();
	await checkPlayer(page);
});
