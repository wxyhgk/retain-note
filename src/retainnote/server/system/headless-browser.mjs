import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * A browser without a window, for what RetainNote runs in one (check_widgets, a page read as a browser shows it):
 * Playwright's own Chromium; when the one this Playwright asks for is not installed (Playwright updated, its browser
 * not downloaded again), the nearest one in Playwright's cache; else this machine's Chrome. Nothing is downloaded.
 *
 * The cache stands in before Chrome: Google Chrome is whatever version it updated itself to, newer than this Playwright
 * knows, and its updater and crash reporter linger after it is closed. (Chrome 158 with Playwright 1.59 stopped dead on
 * a sandboxed srcdoc frame in a page set with setContent: every widget check said only "browser has been closed".)
 */

/** Where Playwright keeps its browsers. */
function playwrightCache({ env = process.env, platform = process.platform, home = homedir() } = {}) {
	if (env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0') return env.PLAYWRIGHT_BROWSERS_PATH;
	if (platform === 'darwin') return join(home, 'Library', 'Caches', 'ms-playwright');
	if (platform === 'win32') return join(env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'ms-playwright');
	return join(env.XDG_CACHE_HOME ?? join(home, '.cache'), 'ms-playwright');
}

/** The headless shell revision this Playwright asks for (its browsers.json), or NaN. */
function wantedRevision() {
	try {
		const folder = dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
		const browsers = JSON.parse(readFileSync(join(folder, 'browsers.json'), 'utf8'));
		return Number(browsers.browsers.find((browser) => browser.name === 'chromium-headless-shell')?.revision);
	} catch {
		return Number.NaN;
	}
}

/**
 * The executable of the headless shell in Playwright's cache nearest the one it asks for, when that one is not there
 * (undefined when it is, or there is none: Playwright finds its own).
 * @param {{ cache?: string, wanted?: number }} [options]
 */
export function nearestHeadlessShell({ cache = playwrightCache(), wanted = wantedRevision() } = {}) {
	let names;
	try {
		names = readdirSync(cache);
	} catch {
		return undefined;
	}
	const cached = names.flatMap((name) => /^chromium_headless_shell-(\d+)$/u.exec(name)?.[1] ?? []).map(Number);
	if (!cached.length || cached.includes(wanted)) return undefined;
	const nearest = Number.isFinite(wanted) ? cached.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted)) : cached.sort((a, b) => b - a);
	for (const revision of nearest) {
		const folder = join(cache, `chromium_headless_shell-${revision}`);
		let builds = [];
		try {
			builds = readdirSync(folder);
		} catch {
			continue;
		}
		for (const build of builds) {
			for (const name of ['chrome-headless-shell', 'chrome-headless-shell.exe', 'headless_shell']) {
				const executable = join(folder, build, name);
				if (existsSync(executable)) return executable;
			}
		}
	}
	return undefined;
}

/**
 * Launches the browser: Playwright's own, the nearest cached, this machine's Chrome, the first that starts.
 * @param {(why: 'playwright' | 'browser') => Error} fail what to throw when there is no Playwright, or no browser starts
 */
export async function launchHeadless(fail) {
	let chromium;
	try {
		({ chromium } = await import('playwright-core'));
	} catch {
		throw fail('playwright');
	}
	const cached = nearestHeadlessShell();
	const tries = [{}, ...(cached ? [{ executablePath: cached }] : []), { channel: 'chrome' }];
	for (const options of tries) {
		try {
			return await chromium.launch(options);
		} catch {
			// The next one.
		}
	}
	throw fail('browser');
}
