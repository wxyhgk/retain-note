import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';

import { AcpAgentInstaller, binaryDistribution, platformId } from './acp-agent-installer.mjs';

async function zipOf(path, content, permissions = 0o100755) {
	const zip = new JSZip();
	zip.file(path, content, { unixPermissions: permissions });
	return zip.generateAsync({ type: 'nodebuffer' });
}

test('platform IDs cover supported desktop operating systems and architectures', () => {
	assert.equal(platformId('darwin', 'arm64'), 'darwin-aarch64');
	assert.equal(platformId('linux', 'x64'), 'linux-x86_64');
	assert.equal(platformId('win32', 'arm64'), 'windows-aarch64');
	assert.equal(platformId('freebsd', 'x64'), null);
});

test('binary metadata requires HTTPS archives, safe command paths and valid optional checksums', () => {
	const base = { archive: 'https://example.org/agent.zip', command: './bin/agent', args: ['acp'] };
	assert.deepEqual(binaryDistribution(base), { ...base, sha256: null });
	assert.equal(binaryDistribution({ ...base, archive: 'http://example.org/agent.zip' }), null);
	assert.equal(binaryDistribution({ ...base, command: './../agent' }), null);
	assert.equal(binaryDistribution({ ...base, sha256: 'bad' }), null);
});

// Windows has no POSIX execute bit. Exercise the Windows cache rules on that filesystem.
const fixturePlatform = process.platform === 'win32' ? platformId() : 'darwin-aarch64';

test('installs a verified ZIP into the versioned cache and reuses it without another download', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-acp-installer-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const bytes = await zipOf('bin/agent', '#!/bin/sh\nprintf ready\n');
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	let downloads = 0;
	const installer = new AcpAgentInstaller(root, {
		fetchImpl: async () => { downloads += 1; return new Response(bytes); },
		run: async () => { throw new Error('ZIP extraction uses JSZip'); },
	});
	const entry = { id: 'fixture-agent', version: '1.2.3', distributions: { binary: {
		[fixturePlatform]: { archive: 'https://example.org/agent.zip', command: './bin/agent', sha256, args: ['acp'] },
	} } };
	const command = await installer.install(entry, fixturePlatform);
	assert.equal(await readFile(command, 'utf8'), '#!/bin/sh\nprintf ready\n');
	if (process.platform !== 'win32') assert.ok((await stat(command)).mode & 0o100);
	assert.equal(await installer.install(entry, fixturePlatform), command);
	assert.equal(downloads, 1);
});

test('reinstalls when the archive manifest changes and reuses a matching manifest', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-acp-installer-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const oldBytes = await zipOf('bin/agent', '#!/bin/sh\nprintf old\n');
	const newBytes = await zipOf('bin/agent', '#!/bin/sh\nprintf new\n');
	const oldHash = createHash('sha256').update(oldBytes).digest('hex');
	const newHash = createHash('sha256').update(newBytes).digest('hex');
	let downloads = 0;
	const installer = new AcpAgentInstaller(root, {
		fetchImpl: async (url) => {
			downloads += 1;
			return new Response(url.endsWith('/old.zip') ? oldBytes : newBytes);
		},
		run: async () => { throw new Error('ZIP extraction uses JSZip'); },
	});
	const entry = (archive, sha256) => ({ id: 'fixture-agent', version: '1.2.3', distributions: { binary: {
		[fixturePlatform]: { archive, command: './bin/agent', sha256, args: [] },
	} } });
	const command = await installer.install(entry('https://example.org/old.zip', oldHash), fixturePlatform);
	assert.match(await readFile(command, 'utf8'), /old/u);
	await installer.install(entry('https://example.org/old.zip', oldHash), fixturePlatform);
	assert.equal(downloads, 1);

	await installer.install(entry('https://example.org/new.zip', newHash), fixturePlatform);
	assert.match(await readFile(command, 'utf8'), /new/u);
	assert.equal(downloads, 2);
});

test('reinstalls when cached command files are missing or no longer executable', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-acp-installer-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const bytes = await zipOf('bin/agent', '#!/bin/sh\nprintf ready\n');
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	let downloads = 0;
	const installer = new AcpAgentInstaller(root, {
		fetchImpl: async () => { downloads += 1; return new Response(bytes); },
		run: async () => { throw new Error('ZIP extraction uses JSZip'); },
	});
	const entry = { id: 'fixture-agent', version: '1.2.3', distributions: { binary: {
		[fixturePlatform]: { archive: 'https://example.org/agent.zip', command: './bin/agent', sha256, args: [] },
	} } };
	const command = await installer.install(entry, fixturePlatform);
	await rm(command);
	assert.equal(await installer.install(entry, fixturePlatform), command);
	assert.equal(downloads, 2);
	await chmod(command, 0o600);
	await installer.install(entry, fixturePlatform);
	assert.equal(downloads, process.platform === 'win32' ? 2 : 3);
	await rm(command);
	const external = join(root, 'external-agent');
	await writeFile(external, '#!/bin/sh\nprintf external\n', { mode: 0o700 });
	await symlink(external, command);
	await installer.install(entry, fixturePlatform);
	assert.equal(downloads, process.platform === 'win32' ? 3 : 4);
	assert.match(await readFile(external, 'utf8'), /external/u);
});

test('serializes concurrent installs of the same agent version across installer instances', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-acp-installer-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const bytes = await zipOf('bin/agent', '#!/bin/sh\nprintf ready\n');
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	let downloads = 0;
	const options = {
		fetchImpl: async () => {
			downloads += 1;
			await new Promise((resolve) => setTimeout(resolve, 20));
			return new Response(bytes);
		},
		run: async () => { throw new Error('ZIP extraction uses JSZip'); },
	};
	const entry = { id: 'fixture-agent', version: '1.2.3', distributions: { binary: {
		[fixturePlatform]: { archive: 'https://example.org/agent.zip', command: './bin/agent', sha256, args: [] },
	} } };
	const first = new AcpAgentInstaller(root, options);
	const second = new AcpAgentInstaller(root, options);
	const commands = await Promise.all([
		first.install(entry, fixturePlatform),
		second.install(entry, fixturePlatform),
	]);
	assert.deepEqual(commands, [join(root, 'fixture-agent', '1.2.3', 'bin', 'agent'), join(root, 'fixture-agent', '1.2.3', 'bin', 'agent')]);
	assert.equal(downloads, 1);
	assert.equal(await readFile(commands[0], 'utf8'), '#!/bin/sh\nprintf ready\n');
});

test('rejects ZIP traversal and symbolic links before writing outside the cache', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-acp-installer-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	for (const [path, mode] of [['../escape', 0o100644], ['link', 0o120777]]) {
		const bytes = await zipOf(path, 'bad', mode);
		const sha256 = createHash('sha256').update(bytes).digest('hex');
		const installer = new AcpAgentInstaller(root, { fetchImpl: async () => new Response(bytes) });
		await assert.rejects(installer.install({ id: `fixture-${mode}`, version: '1.0.0', distributions: { binary: {
			[fixturePlatform]: { archive: 'https://example.org/agent.zip', command: './agent', sha256, args: [] },
		} } }, fixturePlatform));
	}
});
