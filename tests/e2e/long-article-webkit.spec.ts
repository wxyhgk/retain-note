import { existsSync } from 'node:fs';

import { expect, test, webkit } from '@playwright/test';

import { editFixture, editor, openRetainNote, removeArticle, resetFixture, slug, writeArticle } from './retainnote.ts';

// A book in one article, in WebKit (the Mac app's): the outline takes the editor to a heading far down and leaves it
// there, and scrolling up and back down comes back to where it was, though formulas are drawn on the way as they come
// near (near-screen.ts) and change the heights above. WebKit keeps nothing still by itself (scroll-anchor.ts).
// Playwright's WebKit (`npx playwright install webkit`), not the Chromium the others use (nor its executable).
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

const PAGE = (n: number) => {
	const sentence = '在过渡态理论中，反应速率由鞍点处的自由能垒决定，振动频率给出指前因子。';
	const para = `${sentence.repeat(6)}其中 $E_a = ${n}.5\\,\\mathrm{kJ/mol}$，$k = A e^{-E_a/RT}$，$\\nu_{${n}} = ${n * 3}$。`;
	return `\n## 第 ${n} 页\n\n${para}\n\n${para}\n\n${para}\n${n % 2 ? '' : `\n$$\nk(T) = \\frac{k_B T}{h} e^{-\\Delta G/RT} = ${n}\n$$\n`}`;
};

test('the outline goes to a heading far down, and scrolling up and back down comes back to it', async ({ page }) => {
	test.setTimeout(180_000);
	resetFixture();
	editFixture((markdown) => markdown + Array.from({ length: 300 }, (_, index) => PAGE(index + 1)).join(''));
	await openRetainNote(page);
	const heading = editor(page).locator('h2', { hasText: /^第 200 页$/u });
	/** How far the heading is from the top of the editor, in pixels, either way. */
	const fromTop = () => heading.evaluate((node) => Math.abs(Math.round(node.getBoundingClientRect().top - document.querySelector('.editor-scroll')!.getBoundingClientRect().top)));
	await page.locator('#editor-outline a', { hasText: /^第 200 页$/u }).evaluate((link: HTMLElement) => link.click());
	await expect.poll(fromTop).toBeLessThanOrEqual(1);
	await editor(page).hover();
	for (let step = 0; step < 8; step += 1) {
		await page.mouse.wheel(0, -250);
		await page.waitForTimeout(60);
	}
	await page.waitForTimeout(500);
	for (let step = 0; step < 8; step += 1) {
		await page.mouse.wheel(0, 250);
		await page.waitForTimeout(60);
	}
	await page.waitForTimeout(500);
	expect(await fromTop()).toBeLessThanOrEqual(2);
});

// 在旁边打开 a book (wiring/side-article.ts): a window of it in the column beside the article open, as in the middle;
// its outline goes far down, it is scrolled through, and no frame takes long.
test('a book beside the article open: a window of it, its outline goes far down, scrolled without long frames', async ({ page }) => {
	test.setTimeout(240_000);
	resetFixture();
	removeArticle('side-book');
	writeArticle('side-book', `---\ntitle: '旁边的书'\ndescription: '书'\npubDate: '2026-11-30'\ntags: []\ndraft: true\n---\n${Array.from({ length: 700 }, (_, index) => PAGE(index + 1)).join('')}`);
	try {
		await openRetainNote(page);
		const started = Date.now();
		await page.goto(`/retainnote?article=${slug}&beside=side-book`);
		const side = page.locator('.side-article .milkdown .ProseMirror');
		await expect(side.locator('h2', { hasText: /^第 1 页$/u })).toBeVisible();
		const opened = Date.now() - started;
		// A window of it: not its 2800 blocks and more.
		expect(await side.evaluate((element) => element.childElementCount)).toBeLessThan(400);

		const heading = side.locator('h2', { hasText: /^第 600 页$/u });
		await expect(heading).toHaveCount(0);
		const links = page.locator('.side-article-outline a');
		await expect.poll(() => links.count()).toBeGreaterThanOrEqual(700);
		await links.filter({ hasText: /^第 600 页$/u }).evaluate((link: HTMLElement) => link.click());
		await expect(heading).toHaveCount(1);
		const fromTop = () => heading.evaluate((node) => Math.abs(Math.round(node.getBoundingClientRect().top - node.closest('.editor-scroll')!.getBoundingClientRect().top)));
		await expect.poll(fromTop).toBeLessThanOrEqual(4);

		// Scrolled through, a wheel at a time: the frames as they go.
		await page.evaluate(() => {
			const frames: number[] = [];
			let last = performance.now();
			const tick = (now: number) => {
				frames.push(now - last);
				last = now;
				(window as { sideFrames?: number[] }).sideFrames = frames;
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		await side.hover();
		for (let step = 0; step < 40; step += 1) {
			await page.mouse.wheel(0, step < 20 ? 900 : -900);
			await page.waitForTimeout(40);
		}
		await page.waitForTimeout(600);
		const frames = await page.evaluate(() => (window as { sideFrames?: number[] }).sideFrames ?? []);
		const long = frames.filter((frame) => frame > 100).length;
		const longest = Math.max(...frames);
		test.info().annotations.push({ type: 'side book', description: `opened ${opened} ms; frames ${frames.length}, over 100 ms ${long}, longest ${Math.round(longest)} ms` });
		console.log(`side book: opened ${opened} ms; frames ${frames.length}, over 100 ms ${long}, longest ${Math.round(longest)} ms`);
		expect(await side.evaluate((element) => element.childElementCount)).toBeLessThan(600);
		// The article open is as it was, its own.
		await expect(editor(page)).toContainText('开头段落');
		expect(long).toBeLessThan(frames.length / 4);
	} finally {
		removeArticle('side-book');
	}
});
