import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Menu, MenuItemConstructorOptions } from 'electron';
import sharp from 'sharp';
import { createTray, revealSteps, SOURCE_WORDS, trayLook, trayMenu, trayWords, type TrayPort } from '../tools/retainnote-electron/src/tray.ts';

const asset = (name: string) => readFile(new URL('../tools/retainnote-electron/static/' + name, import.meta.url));

function stage(platform: string, broken?: 'make' | 'menu') {
	const log: string[] = [];
	const warnings: unknown[] = [];
	const menus: MenuItemConstructorOptions[][] = [];
	let click: (() => void) | null = null;
	let destroyed = false;
	const port: TrayPort = {
		setToolTip: () => {},
		setContextMenu: () => {},
		on: (_event, listener) => { click = listener; },
		isDestroyed: () => destroyed,
		destroy: () => { destroyed = true; log.push('destroy'); },
	};
	const tray = createTray(platform, {
		make: (icon) => {
			if (broken === 'make') throw new Error('refused');
			log.push('make ' + icon);
			return port;
		},
		menu: (template) => {
			if (broken === 'menu') throw new Error('refused');
			menus.push(template);
			return {} as Menu;
		},
		act: { open: () => log.push('open'), newPage: () => log.push('new'), quit: () => log.push('quit') },
		warn: (error) => warnings.push(error),
	});
	return { tray, log, warnings, menus, click: () => click?.(), clickable: () => click !== null };
}

test('Windows: a click opens the app; macOS: the menu is what a click opens; Linux: no tray', () => {
	const windows = stage('win32');
	windows.click();
	assert.deepEqual(windows.log, ['make tray.ico', 'open']);
	const mac = stage('darwin');
	assert.equal(mac.clickable(), false);
	assert.deepEqual(mac.log, ['make trayTemplate.png']);
	const linux = stage('linux');
	assert.equal(linux.tray, null);
	assert.deepEqual([linux.log, linux.warnings], [[], []]);
});

test('the menu: open, new page, quit, each doing its own', () => {
	const log: string[] = [];
	const menu = trayMenu(SOURCE_WORDS, true, { open: () => log.push('open'), newPage: () => log.push('new'), quit: () => log.push('quit') });
	assert.deepEqual(menu.map((item) => item.label ?? item.type), ['打开 RetainNote', '新建页面', 'separator', '退出 RetainNote']);
	for (const item of menu) (item.click as (() => void) | undefined)?.();
	assert.deepEqual(log, ['open', 'new', 'quit']);
	assert.equal(trayMenu({ ...SOURCE_WORDS, open: 'A & B' }, true, { open() {}, newPage() {}, quit() {} })[0].label, 'A && B');
});

test('a new page only while the page is there, in the words it gave', () => {
	const { tray, menus } = stage('win32');
	const last = () => menus.at(-1)!;
	assert.equal(last()[1].enabled, false);
	tray!.connected({ open: 'Open RetainNote', newPage: 'New page', quit: 'Quit' });
	assert.deepEqual([last()[0].label, last()[1].label, last()[1].enabled], ['Open RetainNote', 'New page', true]);
	tray!.disconnected();
	assert.deepEqual([last()[1].label, last()[1].enabled], ['New page', false]);
	assert.deepEqual(trayWords({ open: 3, newPage: ' ', quit: 'Quit' }), { ...SOURCE_WORDS, quit: 'Quit' });
	assert.deepEqual(trayWords(null), SOURCE_WORDS);
});

test('quitting takes the icon away, once, and nothing draws on it after', () => {
	const { tray, log, menus } = stage('darwin');
	tray!.dispose();
	tray!.dispose();
	const drawn = menus.length;
	tray!.connected({});
	assert.deepEqual(log, ['make trayTemplate.png', 'destroy']);
	assert.equal(menus.length, drawn);
});

test('a tray the system refuses leaves the app without one, and no half-made icon', () => {
	const refused = stage('win32', 'make');
	assert.equal(refused.tray, null);
	assert.equal(refused.warnings.length, 1);
	const half = stage('win32', 'menu');
	assert.equal(half.tray, null);
	assert.deepEqual(half.log, ['make tray.ico', 'destroy']);
});

test('the main window comes back from wherever it is', () => {
	const at = { platform: 'win32', started: true, quitting: false };
	assert.deepEqual(revealSteps({ ...at, window: 'other' }), ['show', 'focus']);
	assert.deepEqual(revealSteps({ ...at, window: 'minimized' }), ['restore', 'show', 'focus']);
	assert.deepEqual(revealSteps({ ...at, window: 'none' }), ['create']);
	assert.deepEqual(revealSteps({ ...at, platform: 'darwin', window: 'other' }), ['show', 'focus', 'activate']);
	assert.deepEqual(revealSteps({ ...at, started: false, window: 'none' }), [], 'a second launch while the first starts');
	assert.deepEqual(revealSteps({ ...at, quitting: true, window: 'none' }), [], 'no new window, and server, while quitting');
});

test('the icons: every Windows scale in one .ico; the macOS template black on clear, with its @2x', async () => {
	const ico = await asset(trayLook('win32')!.icon);
	const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, at) => ico[6 + at * 16]);
	assert.deepEqual(sizes, [16, 20, 24, 28, 32, 40, 48, 64]);
	const mac = trayLook('darwin')!.icon;
	for (const [name, size] of [[mac, 18], [mac.replace('.png', '@2x.png'), 36]] as const) {
		const { data, info } = await sharp(await asset(name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
		assert.deepEqual([info.width, info.height], [size, size], name);
		let ink = 0;
		for (let at = 0; at < data.length; at += 4) {
			if (!data[at + 3]) continue;
			ink += 1;
			assert.deepEqual([data[at], data[at + 1], data[at + 2]], [0, 0, 0], name);
		}
		assert.ok(ink > size * size * 0.2 && ink < size * size * 0.8, name);
	}
});
