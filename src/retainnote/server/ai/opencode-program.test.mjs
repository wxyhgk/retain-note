import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { OPENCODE_VERSION, OpenCodeProgram, opencodePackage, opencodeTarget } from './opencode-program.mjs';

// Which OpenCode the AI panel's is, and RetainNote's own downloaded (opencode-program.mjs): never the network here.

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'opencode-program-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}
async function program(path) {
	await writeFile(path, '#!/bin/sh\necho "opencode v2.0.16"\n');
	await chmod(path, 0o755);
}
const said = (version) => (file, args, options, done) => done(null, `opencode v${version}\n`);

test('the platform OpenCode builds for: arm64 as it is, x64 with no AVX2 the baseline build, musl Linux’s own; none for others', () => {
	assert.equal(opencodeTarget({ platform: 'darwin', arch: 'arm64', avx2: true, musl: false }), 'darwin-arm64');
	assert.equal(opencodeTarget({ platform: 'darwin', arch: 'x64', avx2: false, musl: false }), 'darwin-x64-baseline');
	assert.equal(opencodeTarget({ platform: 'linux', arch: 'x64', avx2: true, musl: true }), 'linux-x64-musl');
	assert.equal(opencodeTarget({ platform: 'win32', arch: 'x64', avx2: true, musl: false }), 'windows-x64');
	assert.equal(opencodeTarget({ platform: 'win32', arch: 'arm64', avx2: true, musl: false }), null);
	assert.equal(opencodeTarget({ platform: 'freebsd', arch: 'x64', avx2: true, musl: false }), null);
});

test('the domestic registry is preferred, and npm is used if the mirror misses the pinned version', async () => {
	const registries = [
		{ id: 'npmmirror', url: 'https://registry.npmmirror.com' },
		{ id: 'npmjs', url: 'https://registry.npmjs.org' },
	];
	const requested = [];
	const fetchImpl = async (url) => {
		requested.push(String(url));
		return new Response(JSON.stringify({ dist: { tarball: `https://tarballs.test/${requested.length}`, integrity: 'sha512-verified' } }), { status: 200 });
	};

	const mirror = await opencodePackage('darwin-arm64', { registries, fetchImpl });
	assert.equal(mirror?.registry, 'npmmirror');
	assert.deepEqual(requested, [`https://registry.npmmirror.com/@opencode%2fcli-darwin-arm64/${OPENCODE_VERSION}`]);

	requested.length = 0;
	const fallback = await opencodePackage('darwin-arm64', {
		registries,
		fetchImpl: async (url) => {
			requested.push(String(url));
			if (requested.length === 1) return new Response('{}', { status: 404 });
			return new Response(JSON.stringify({ dist: { tarball: 'https://tarballs.test/npm', integrity: 'sha512-verified' } }), { status: 200 });
		},
	});
	assert.equal(fallback?.registry, 'npmjs');
	assert.deepEqual(requested, registries.map(({ url }) => `${url}/@opencode%2fcli-darwin-arm64/${OPENCODE_VERSION}`));
});

test('npm remains available when the domestic registry request fails', async () => {
	const requested = [];
	const found = await opencodePackage('darwin-arm64', {
		registries: [
			{ id: 'npmmirror', url: 'https://registry.npmmirror.com' },
			{ id: 'npmjs', url: 'https://registry.npmjs.org' },
		],
		fetchImpl: async (url) => {
			requested.push(String(url));
			if (requested.length === 1) throw new Error('registry unavailable');
			return new Response(JSON.stringify({ dist: { tarball: 'https://tarballs.test/npm', integrity: 'sha512-verified' } }), { status: 200 });
		},
	});
	assert.equal(found?.registry, 'npmjs');
	assert.equal(requested.length, 2);
});

test('RetainNote’s own first, then its installer’s (~/.opencode/bin), then the PATH’s; its version asked once; told to the launcher', async (t) => {
	const root = await folder(t);
	const home = join(root, 'home');
	const onPath = join(root, 'path');
	const own = join(root, 'own');
	const name = process.platform === 'win32' ? 'opencode.exe' : 'opencode';
	await mkdir(join(home, '.opencode', 'bin'), { recursive: true });
	await mkdir(onPath, { recursive: true });
	await program(join(onPath, name));
	const none = new OpenCodeProgram(own, { env: { PATH: '' }, home });
	assert.equal(none.find(), null);
	assert.deepEqual(none.acpEnv(), {});
	assert.deepEqual(new OpenCodeProgram(own, { env: { PATH: onPath }, home }).find(), { source: 'path', program: join(onPath, name) });

	await program(join(home, '.opencode', 'bin', name));
	let asked = 0;
	const installed = new OpenCodeProgram(own, { env: { PATH: onPath }, home, run: (...args) => (asked++, said('2.0.16')(...args)), target: 'darwin-arm64' });
	assert.deepEqual(installed.find(), { source: 'installer', program: join(home, '.opencode', 'bin', name) });
	const shown = await installed.status();
	assert.deepEqual([shown.installed, shown.source, shown.version, shown.downloadable], [true, 'installer', '2.0.16', true]);
	await installed.status();
	assert.equal(asked, 1);

	await mkdir(join(own, 'bin'), { recursive: true });
	await program(join(own, 'bin', name));
	assert.deepEqual(installed.find(), { source: 'retainnote', program: join(own, 'bin', name) });
	assert.deepEqual(installed.acpEnv(), { RETAINNOTE_OPENCODE_COMMAND: JSON.stringify([join(own, 'bin', name)]) });
});

test('the tests’ stand-in, and none when it is set empty (a machine without OpenCode), whatever this one has', async (t) => {
	const root = await folder(t);
	const home = join(root, 'home');
	await mkdir(join(home, '.opencode', 'bin'), { recursive: true });
	await program(join(home, '.opencode', 'bin', 'opencode'));
	assert.deepEqual(new OpenCodeProgram(null, { env: { RETAINNOTE_OPENCODE_PROGRAM: '/fake/opencode' }, home }).find(), { source: 'test', program: '/fake/opencode' });
	assert.equal(new OpenCodeProgram(null, { env: { RETAINNOTE_OPENCODE_PROGRAM: '' }, home }).find(), null);
});

/** A registry with OpenCode's package for `target` (its tarball holding package/bin/opencode[.exe] on Windows, as one `install` looks for), `integrity` as given. */
async function registry(root, { target = "darwin-arm64", integrity = null } = {}) {
	const made = join(root, 'made');
	await mkdir(join(made, 'package', 'bin'), { recursive: true });
	await program(join(made, 'package', 'bin', process.platform === 'win32' ? 'opencode.exe' : 'opencode'));
	const archive = join(root, 'pkg.tgz');
	execFileSync('tar', ['-czf', archive, '-C', made, 'package']);
	const bytes = await readFile(archive);
	const sum = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
	const asked = [];
	const fetchImpl = async (url) => {
		asked.push(String(url));
		if (String(url).endsWith(`/@opencode%2fcli-${target}/${OPENCODE_VERSION}`)) {
			return new Response(JSON.stringify({ dist: { tarball: 'https://mirror.test/pkg.tgz', integrity: integrity ?? sum } }), { status: 200 });
		}
		if (String(url) === 'https://mirror.test/pkg.tgz') return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } });
		return new Response('', { status: 404 });
	};
	return { fetchImpl, asked, size: bytes.length };
}
/** Once `ok()` holds; failing after a while (200 tries of 10 ms were too few for a download unpacked by tar on a busy
 * machine, the whole suite at once, and the test went on to fail further down, saying less). */
const until = async (ok, within = 10_000) => {
	for (const end = Date.now() + within; !(await ok()); await new Promise((done) => setTimeout(done, 10))) {
		if (Date.now() > end) throw new Error(`等不到：${ok}`);
	}
};

test('downloaded: the version tried, for this platform, from the mirror; checked against its sha512; only its program kept', async (t) => {
	const root = await folder(t);
	const own = join(root, 'own');
	const { fetchImpl, asked, size } = await registry(root);
	const opencode = new OpenCodeProgram(own, { env: { PATH: '' }, home: join(root, 'home'), fetchImpl, run: said('2.0.16'), target: 'darwin-arm64', registries: [{ id: 'npmmirror', url: 'https://registry.npmmirror.test' }] });
	assert.equal((await opencode.install()).installing.phase, 'downloading');
	// The program in place, then the download said over (the rename seen on disk a moment before it is through).
	await until(async () => {
		const { installed, installing } = await opencode.status();
		return installed && !installing;
	});
	const shown = await opencode.status();
	assert.deepEqual([shown.installed, shown.source, shown.installing], [true, 'retainnote', null]);
	assert.ok(asked.includes(`https://registry.npmmirror.test/@opencode%2fcli-darwin-arm64/${OPENCODE_VERSION}`));
	assert.ok(size > 0);
	// Nothing left of the download but the program (its folder let go a moment after the program is in place).
	const { readdir } = await import('node:fs/promises');
	await until(async () => (await readdir(own)).length === 1);
	assert.deepEqual(await readdir(own), ['bin']);
});

test('a failed domestic tarball download falls back to the verified npm package', async (t) => {
	const root = await folder(t);
	const own = join(root, 'own');
	const { fetchImpl: packageFetch, asked } = await registry(root);
	const fetchImpl = async (url, options) => {
		const address = String(url);
		if (address.startsWith('https://registry.npmmirror.test/')) {
			const response = await packageFetch(address, options);
			const metadata = await response.json();
			metadata.dist.tarball = 'https://mirror.test/unavailable.tgz';
			return new Response(JSON.stringify(metadata), { status: 200 });
		}
		if (address === 'https://mirror.test/unavailable.tgz') return new Response('', { status: 503 });
		return packageFetch(address, options);
	};
	const opencode = new OpenCodeProgram(own, {
		env: { PATH: '' },
		home: join(root, 'home'),
		fetchImpl,
		run: said('2.0.16'),
		target: 'darwin-arm64',
		registries: [
			{ id: 'npmmirror', url: 'https://registry.npmmirror.test' },
			{ id: 'npmjs', url: 'https://registry.npmjs.org' },
		],
	});

	await opencode.install();
	await until(async () => (await opencode.status()).installed);
	assert.deepEqual([opencode.find()?.source, (await opencode.status()).installed], ['retainnote', true]);
	assert.ok(asked.some((url) => url.startsWith('https://registry.npmjs.org/')));
});

test('a download whose sha512 is not the one published: not used, said', async (t) => {
	const root = await folder(t);
	const own = join(root, 'own');
	const { fetchImpl } = await registry(root, { integrity: 'sha512-AAAA' });
	const opencode = new OpenCodeProgram(own, { env: { PATH: '' }, home: join(root, 'home'), fetchImpl, target: 'darwin-arm64', registries: [{ id: 'npmmirror', url: 'https://registry.npmmirror.test' }] });
	await opencode.install();
	await until(async () => opencode.installing?.phase === 'failed');
	assert.match(opencode.installing.error, /校验码/u);
	assert.equal(opencode.find(), null);
});

test('no platform OpenCode builds for, or nowhere to keep it: not downloadable, said', async (t) => {
	const root = await folder(t);
	const opencode = new OpenCodeProgram(join(root, 'own'), { env: { PATH: '' }, home: join(root, 'home'), target: null });
	assert.equal((await opencode.status()).downloadable, false);
	await assert.rejects(opencode.install(), /opencode\.ai/u);
});
