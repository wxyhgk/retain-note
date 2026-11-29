import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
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
		'darwin-aarch64': { archive: 'https://example.org/agent.zip', command: './bin/agent', sha256, args: ['acp'] },
	} } };
	const command = await installer.install(entry, 'darwin-aarch64');
	assert.equal(await readFile(command, 'utf8'), '#!/bin/sh\nprintf ready\n');
	assert.ok((await stat(command)).mode & 0o100);
	assert.equal(await installer.install(entry, 'darwin-aarch64'), command);
	assert.equal(downloads, 1);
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
		'darwin-aarch64': { archive: 'https://example.org/agent.zip', command: './bin/agent', sha256, args: [] },
	} } };
	const first = new AcpAgentInstaller(root, options);
	const second = new AcpAgentInstaller(root, options);
	const commands = await Promise.all([
		first.install(entry, 'darwin-aarch64'),
		second.install(entry, 'darwin-aarch64'),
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
			'darwin-aarch64': { archive: 'https://example.org/agent.zip', command: './agent', sha256, args: [] },
		} } }, 'darwin-aarch64'));
	}
});
