import { t } from '@blog/i18n/index.mjs';
import { isBlockedHost, WebError } from './web-fetch.mjs';

/**
 * A page made by its JavaScript, shown as a browser shows it and read then: in a browser without a window (Playwright's
 * Chromium, else this Mac's Chrome, as check_widgets runs widgets), a page of its own each time, closed after. Every
 * request the page makes looked at as a page read is (web-fetch.mjs): none to this machine or its network. Its HTML
 * once there are words in it (or after 12 seconds), within 35 seconds in all.
 *
 * ReinAgent read such pages in its own window, gone to the page first: a page read before it had gone there was the
 * page before (its clip of one article was another's). A page of its own each time is never another's.
 */

const ALL = 35_000;
const WORDS = 200;

/** A browser to show it in: Playwright's Chromium, else this machine's Chrome. */
export async function launchWebBrowser() {
	let chromium;
	try {
		({ chromium } = await import('playwright-core'));
	} catch {
		throw new WebError(t('没有 Playwright（在 RetainNote 的文件夹里运行 npm install）'));
	}
	try {
		return await chromium.launch();
	} catch {
		try {
			return await chromium.launch({ channel: 'chrome' });
		} catch {
			throw new WebError(t('找不到能用的浏览器：装 Chrome，或者在 RetainNote 的文件夹里运行 npx playwright install chromium'));
		}
	}
}

/**
 * The HTML of the page at `url` as a browser shows it, its JavaScript run.
 * @param {string} url
 * @param {{ allowLocal?: boolean }} [options]
 */
export async function renderInBrowser(url, { allowLocal = false } = {}) {
	const browser = await launchWebBrowser();
	const timer = new Promise((_resolve, reject) => setTimeout(() => reject(new WebError(t('浏览器 {seconds} 秒还没打开它', { seconds: ALL / 1000 }))), ALL).unref());
	try {
		return await Promise.race([timer, (async () => {
			const context = await browser.newContext({ javaScriptEnabled: true, serviceWorkers: 'block' });
			await context.route('**/*', (route) => {
				let host = '';
				try {
					const address = new URL(route.request().url());
					if (address.protocol === 'data:' || address.protocol === 'blob:') return route.continue();
					if (address.protocol !== 'http:' && address.protocol !== 'https:') return route.abort();
					host = address.hostname;
				} catch {
					return route.abort();
				}
				return !allowLocal && isBlockedHost(host) ? route.abort() : route.continue();
			});
			const page = await context.newPage();
			await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
			await page.waitForFunction((least) => (document.body?.innerText ?? '').replace(/\s+/gu, ' ').length >= least, WORDS, { timeout: 12_000, polling: 300 }).catch(() => {});
			// Settled a little: what comes after the first words (the rest of a list, pictures' addresses).
			await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
			return page.content();
		})()]);
	} finally {
		// Not waited for: this Mac's Chrome takes half a minute to close (its updater holding on), the page read by then.
		void browser.close().catch(() => {});
	}
}
