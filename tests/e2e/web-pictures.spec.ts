import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';

import { appendToFixture, editor, fixtureHas, openRetainNote, resetFixture, savedMarkdown, saveStatus } from './retainnote.ts';

// 把网络图片存到本页 (SiYuan's): the pictures a page links to on the web downloaded into its img/, the page pointed
// at them; one that cannot be had keeps its address. A site of the test's own stands for the web.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
let site: Server;
let origin = '';

test.beforeAll(async () => {
	site = createServer((request, response) => {
		if (request.url?.startsWith('/pics/')) {
			response.writeHead(200, { 'content-type': 'image/png' });
			response.end(PNG);
		} else {
			response.writeHead(404);
			response.end();
		}
	});
	await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
	origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});
test.afterAll(() => new Promise<void>((done) => site.close(() => done())));
test.beforeEach(() => resetFixture());

test('the pictures on the web are saved into the page’s img/ and linked there; one not to be had keeps its address', async ({ page }) => {
	appendToFixture(`\n![水分子](${origin}/pics/water.png)\n\n![没有](${origin}/gone.png)\n\n![又一张](${origin}/pics/render?id=3)\n`);
	await openRetainNote(page);
	await page.locator('#page-menu').click();
	await page.getByText('把网络图片存到本页').click();
	await expect(page.getByText('已存到本页 2 张，1 张没下载到，还用网上的地址')).toBeVisible();
	await expect(saveStatus(page)).toHaveText('未保存');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(saveStatus(page)).toHaveText('已保存');
	const markdown = savedMarkdown();
	expect(markdown).toContain('![水分子](./img/water.png)');
	expect(markdown).toContain('![又一张](./img/render.png)');
	expect(markdown).toContain(`![没有](${origin}/gone.png)`);
	expect(fixtureHas('img/water.png')).toBe(true);
	expect(fixtureHas('img/render.png')).toBe(true);
	await expect(editor(page).locator('img[alt="水分子"]')).toHaveJSProperty('naturalWidth', 1);
});
