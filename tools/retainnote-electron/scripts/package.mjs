import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const shell = fileURLToPath(new URL('../', import.meta.url));
const repo = process.env.RETAINNOTE_REPO;
if (!repo) throw new Error('RETAINNOTE_REPO is required to package the desktop app');
const platform = { win: 'win32', linux: 'linux', mac: 'darwin' }[process.env.RETAINNOTE_TARGET ?? 'mac'];
if (!platform) throw new Error('Unsupported desktop platform');
const app = JSON.parse(await readFile(join(shell, 'package.json'), 'utf8'));
// This shell only imports Electron and Node builtins. The server and its
// production dependency tree are staged independently by desktop-build.
if (['dependencies', 'optionalDependencies', 'peerDependencies'].some(field => Object.keys(app[field] ?? {}).length)) {
	throw new Error('Stage the new shell runtime dependencies before packaging');
}
const out = join(shell, 'target');
await mkdir(out, { recursive: true });
const scratch = await mkdtemp(join(out, 'bundle-'));

async function macIcon() {
	const icons = join(scratch, 'RetainNote.iconset');
	await mkdir(icons);
	for (const size of [16, 32, 128, 256, 512]) {
		for (const scale of [1, 2]) {
			const pixels = String(size * scale);
			const file = 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png';
			execFileSync('sips', ['-z', pixels, pixels, resolve(shell, '../retainnote-app/icons/icon.png'), '--out', join(icons, file)]);
		}
	}
	const icon = join(scratch, 'RetainNote.icns');
	execFileSync('iconutil', ['-c', 'icns', icons, '-o', icon]);
	return icon;
}

try {
	const dir = join(scratch, 'app');
	await mkdir(dir);
	for (const folder of ['dist', 'static']) {
		await cp(join(shell, folder), join(dir, folder), { recursive: true });
	}
	// Reuse the checksums shipped in the pinned Electron dependency, including
	// when verifying a cached zip while the release host is unreachable.
	const checksums = JSON.parse(await readFile(join(shell, 'node_modules/electron/checksums.json'), 'utf8'));
	const { name, version, description, type, main, author, build } = app;
	const productName = build.productName;
	await writeFile(join(dir, 'package.json'), JSON.stringify({
		name, productName, version, description, type, main, author, retainnoteRepo: resolve(repo),
	}));
	const outputs = await packager({
		dir, out, tmpdir: scratch, platform, arch: process.arch, electronVersion: app.devDependencies.electron,
		name: productName, appVersion: version, appBundleId: build.appId,
		asar: true, overwrite: true, prune: false, download: { checksums },
		icon: platform === 'win32' ? resolve(shell, build.win.icon) : platform === 'darwin' ? await macIcon() : undefined,
		win32metadata: { CompanyName: author, FileDescription: productName, ProductName: productName },
		appCategoryType: build.mac.category,
		osxSign: platform === 'darwin' ? {
			identity: '-', identityValidation: false, preAutoEntitlements: false, continueOnError: false,
			optionsForFile: () => ({ hardenedRuntime: false, timestamp: 'none' }),
		} : undefined,
	});
	if (outputs.length !== 1 || dirname(resolve(outputs[0])) !== resolve(out)) throw new Error('Unexpected desktop output');
	console.log('[package]', outputs[0]);
} finally {
	await rm(scratch, { recursive: true, force: true, maxRetries: 5 });
}
