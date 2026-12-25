import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { OPENCODE_VERSION, OpenCodeProgram, openCodeFolder, opencodePackage, opencodeTarget } from './opencode-program.mjs';
import { panelConversations } from './panel-conversations.mjs';
import { OPENCODE_HASHES } from './opencode-release.mjs';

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
	assert.equal(opencodeTarget({ platform: 'win32', arch: 'arm64', avx2: true, musl: false }), 'windows-arm64');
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
	return { fetchImpl, asked, size: bytes.length, integrities: { [target]: sum } };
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
	const { fetchImpl, asked, size, integrities } = await registry(root);
	const opencode = new OpenCodeProgram(own, { env: { PATH: '' }, home: join(root, 'home'), fetchImpl, integrities, run: said('2.0.16'), target: 'darwin-arm64', registries: [{ id: 'npmmirror', url: 'https://registry.npmmirror.test' }] });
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
	const { fetchImpl: packageFetch, asked, integrities } = await registry(root);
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
		integrities,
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

async function fixture(t) {
	const root = await folder(t);
	const remote = await registry(root);
	const home = join(root, 'account');
	const own = openCodeFolder({ home, env: {}, platform: 'win32', target: 'windows-arm64' });
	const options = {
		env: { PATH: '' }, home, fetchImpl: remote.fetchImpl, integrities: remote.integrities,
		run: said(OPENCODE_VERSION), target: 'darwin-arm64', registries: [{ id: 'npmjs', url: 'https://registry.test' }],
	};
	return { own, options, remote };
}

test('every supported build has a pinned npm checksum and the persistent cache distinguishes targets', () => {
	for (const platform of ['linux', 'darwin', 'win32']) {
		for (const arch of ['arm64', 'x64']) {
			for (const avx2 of [true, false]) {
				for (const musl of platform === 'linux' ? [true, false] : [false]) {
					const target = opencodeTarget({ platform, arch, avx2, musl });
					assert.match(OPENCODE_HASHES[target], /^sha512-[A-Za-z0-9+/]{86}==$/u);
				}
			}
		}
	}
	const env = { LOCALAPPDATA: 'cache' };
	assert.equal(openCodeFolder({ env, platform: 'win32', target: 'windows-arm64' }), join('cache', 'RetainNote', 'opencode', OPENCODE_VERSION, 'windows-arm64'));
});

test('preload, manual install and simultaneous first questions share one verified installation across app upgrades', async t => {
	const { own, options, remote } = await fixture(t);
	const gate = Promise.withResolvers();
	const opencode = new OpenCodeProgram(own, { ...options, fetchImpl: async url => { await gate.promise; return remote.fetchImpl(url); } });
	const panel = panelConversations({
		opencode, aiServices: { start: async () => ({ env: { EXAMPLE: 'preserved' }, models: {} }) },
		programEnv: () => ({}), drive: { root: async () => '' },
	});
	opencode.preload(() => true, 0);
	await until(() => opencode.installing?.phase === 'downloading');
	const a = panel.startOf({ id: 'opencode' });
	const b = opencode.ensure();
	assert.equal((await opencode.install()).installing.phase, 'downloading');
	assert.equal(opencode.find(), null);
	gate.resolve();
	const [main, other] = await Promise.all([a, b]);
	assert.equal(main.env.EXAMPLE, 'preserved');
	assert.deepEqual(JSON.parse(main.env.RETAINNOTE_OPENCODE_COMMAND), [other.program]);
	assert.equal(remote.asked.length, 2);
	const upgraded = new OpenCodeProgram(own, options);
	assert.deepEqual(await upgraded.ensure(), other);
	assert.equal(remote.asked.length, 2);
});

test('disabled, stopped and already installed hosts never prefetch', async t => {
	const { own, options, remote } = await fixture(t);
	const disabled = new OpenCodeProgram(own, options);
	disabled.preload(() => false, 0);
	await until(async () => !(await disabled.status()).scheduled);
	const stopped = new OpenCodeProgram(own, options);
	stopped.preload(() => true, 10);
	stopped.stop();
	const installed = new OpenCodeProgram(own, { ...options, env: { RETAINNOTE_OPENCODE_PROGRAM: 'stand-in' } });
	installed.preload(() => true, 0);
	assert.equal((await installed.ensure()).program, 'stand-in');
	await new Promise(resolve => setTimeout(resolve, 30));
	assert.deepEqual(remote.asked, []);
});

test('offline first use fails visibly, then retries without a restart or an empty chat workspace', async t => {
	const { own, options, remote } = await fixture(t);
	let offline = true;
	const agent = { id: 'opencode' };
	const opencode = new OpenCodeProgram(own, { ...options, fetchImpl: url => offline ? Promise.reject(new Error('offline')) : remote.fetchImpl(url) });
	const panel = panelConversations({ opencode, agentSettings: { config: async () => ({ list: [agent] }) } });
	await assert.rejects(panel.begun(agent.id), /连不上/u);
	assert.equal((await opencode.status()).installing.phase, 'failed');
	offline = false;
	assert.equal((await opencode.ensure()).source, 'retainnote');
	assert.equal((await opencode.status()).installing, null);
});

test('corrupt bytes and wrong program version both stay outside the bin folder', async t => {
	const { own, options, remote } = await fixture(t);
	const corrupt = new OpenCodeProgram(own, { ...options, fetchImpl: url => url.endsWith('.tgz') ? new Response('bad') : remote.fetchImpl(url) });
	await assert.rejects(corrupt.ensure(), /校验码/u);
	assert.equal(corrupt.find(), null);
	const broken = new OpenCodeProgram(own, { ...options, run: said('0.0.1') });
	await assert.rejects(broken.ensure(), /版本不匹配/u);
	assert.equal(broken.find(), null);
});

test('shutdown aborts an in-flight metadata request and never falls through to another mirror', async t => {
	const { own, options } = await fixture(t);
	let calls = 0;
	const opencode = new OpenCodeProgram(own, {
		...options,
		registries: [...options.registries, { id: 'second', url: 'https://second.test' }],
		fetchImpl: (_, { signal }) => new Promise((resolve, reject) => {
			calls++;
			signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		}),
	});
	const question = opencode.ensure();
	await until(() => calls > 0);
	opencode.stop();
	await assert.rejects(question);
	assert.equal(calls, 1);
	assert.equal(opencode.find(), null);
});
