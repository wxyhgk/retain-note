import assert from 'node:assert/strict';
import test from 'node:test';

import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { createAcpAgentCatalogCapability } from './acp-agent-catalog.mjs';
import { platformId } from './acp-agent-installer.mjs';
import { commandWords } from '@blog/process/tasks.mjs';

const registryData = {
	version: '1.0.0',
	agents: [
		{
			id: 'example-acp', name: 'Example Agent', version: '1.2.0', description: 'A fixture ACP agent',
			repository: 'https://example.org/repo',
			distribution: { npx: { package: '@example/agent-acp@1.2.0', args: ['--stdio'] }, uvx: { package: 'example-agent-acp==1.2.0', args: ['--stdio'] } },
		},
		{ id: 'codex-acp', name: 'Codex adapter', version: '1.2.0', distribution: { npx: { package: '@example/codex-acp@1.2.0', args: ['--stdio'] } } },
		{ id: 'binary-only', name: 'Binary only', version: '1.0.0', distribution: { binary: { 'darwin-aarch64': { archive: 'https://example.org/a.zip', cmd: './bin/agent', sha256: 'a'.repeat(64), args: ['acp'] } } } },
		{ id: 'other-platform', name: 'Other platform', version: '1.0.0', distribution: { binary: { 'linux-x86_64': { archive: 'https://example.org/b.tar.gz', cmd: './agent', sha256: 'b'.repeat(64) } } } },
		{ id: 'floating-tag', name: 'Unpinned package', distribution: { npx: { package: 'example-agent-acp@latest' } } },
	],
};

function response(value, status = 200, headers = {}) {
	return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } });
}

test('search returns bounded npm, uvx and platform binary options from the ACP catalog', async () => {
	const capability = createAcpAgentCatalogCapability({ agentSettings: {}, fetchImpl: async (url) => {
		assert.equal(String(url), 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json');
		return response(registryData);
	}, platform: 'darwin-aarch64' });
	assert.deepEqual(await capability.operations.search.execute({ query: 'EXAMPLE fixture' }), [{
		id: 'example-acp', name: 'Example Agent', version: '1.2.0', description: 'A fixture ACP agent',
		repository: 'https://example.org/repo',
		retainnoteMcp: false, compatibilityVerified: false,
		mcpServersAccepted: false, mcpServersDelivered: false,
		distributions: { npx: { package: '@example/agent-acp@1.2.0', args: ['--stdio'] }, uvx: { package: 'example-agent-acp==1.2.0', args: ['--stdio'] } },
	}]);
	assert.deepEqual(await capability.operations.search.execute({ query: 'binary' }), [{
		id: 'binary-only', name: 'Binary only', version: '1.0.0', description: '', repository: null,
		retainnoteMcp: false, compatibilityVerified: false,
		mcpServersAccepted: false, mcpServersDelivered: false,
		distributions: { binary: { 'darwin-aarch64': { archive: 'https://example.org/a.zip', command: './bin/agent', sha256: 'a'.repeat(64), args: ['acp'] } } },
	}]);
	assert.deepEqual(await capability.operations.search.execute({ query: 'codex' }), [{
		id: 'codex-acp', name: 'Codex adapter', version: '1.2.0', description: '', repository: null,
		retainnoteMcp: true, compatibilityVerified: true,
		mcpServersAccepted: true, mcpServersDelivered: true,
		distributions: { npx: { package: '@example/codex-acp@1.2.0', args: ['--stdio'] } },
	}]);
	assert.deepEqual(await capability.operations.search.execute({ query: 'other platform' }), []);
});

test('connect is a confirmed desktop-only write bound to the current official package version', async () => {
	const added = [];
	const capability = createAcpAgentCatalogCapability({
		agentSettings: { addCustom: async (entry) => { added.push(entry); return entry; } },
		fetchImpl: async () => response(registryData),
	});
	const registry = new CapabilityRegistry({ approve: async (request) => request.args.package === '@example/agent-acp@1.2.0' });
	registry.register(capability);
	const args = { id: 'example-acp', version: '1.2.0', distribution: 'npx', package: '@example/agent-acp@1.2.0' };
	await assert.rejects(registry.invoke('acp-agents.connect', args, { desktop: false }), { statusCode: 403 });
	await assert.rejects(registry.invoke('acp-agents.connect', args, { desktop: true, canWrite: () => true }, { readOnly: true }), { code: 'denied' });
	assert.equal(added.length, 0);
	const connected = await registry.invoke('acp-agents.connect', args, { desktop: true, canWrite: () => true });
	assert.equal(connected.requiresFirstLaunchDownload, true);
	assert.deepEqual(added, [{
		id: 'example-acp', name: 'Example Agent', acp: '"npx" "--yes" "@example/agent-acp@1.2.0" "--stdio"',
		service: 'native',
	}]);
	assert.deepEqual(commandWords(added[0].acp), ['npx', '--yes', '@example/agent-acp@1.2.0', '--stdio']);
});

test('connect schema rejects model-supplied compatibility overrides', async () => {
	const capability = createAcpAgentCatalogCapability({
		agentSettings: { addCustom: async (entry) => entry },
		fetchImpl: async () => response(registryData),
	});
	const registry = new CapabilityRegistry({ approve: async () => true });
	registry.register(capability);
	await assert.rejects(registry.invoke('acp-agents.connect', {
		id: 'example-acp', version: '1.2.0', distribution: 'npx',
		package: '@example/agent-acp@1.2.0', supportsMcpServers: true,
	}, { desktop: true, canWrite: () => true }));
});

test('connect rejects stale catalog metadata and invalid registry data', async () => {
	let added = false;
	const capability = createAcpAgentCatalogCapability({
		agentSettings: { addCustom: async () => { added = true; } },
		fetchImpl: async () => response(registryData),
	});
	await assert.rejects(capability.operations.connect.execute({ id: 'example-acp', version: 'old', distribution: 'npx', package: '@example/agent-acp@1.2.0' }, { desktop: true, canWrite: () => true }), { statusCode: 409 });
	assert.equal(added, false);
	const bad = createAcpAgentCatalogCapability({ agentSettings: {}, fetchImpl: async () => response({ agents: 'invalid' }) });
	await assert.rejects(bad.operations.search.execute({}), { statusCode: 502 });
});

test('connect installs the exact current-platform binary selected from the ACP catalog', async () => {
	const added = [];
	const installed = [];
	const capability = createAcpAgentCatalogCapability({
		agentSettings: { addCustom: async (entry) => { added.push(entry); return entry; } },
		installer: { install: async (entry, platform) => { installed.push([entry.id, platform]); return '/cache/binary-only/1.0.0/agent'; } },
		platform: 'darwin-aarch64',
		fetchImpl: async () => response(registryData),
	});
	const binary = registryData.agents.find(({ id }) => id === 'binary-only').distribution.binary['darwin-aarch64'];
	const connected = await capability.operations.connect.execute({
		id: 'binary-only', version: '1.0.0', distribution: 'binary', platform: 'darwin-aarch64',
		archive: binary.archive, command: binary.cmd, sha256: binary.sha256,
	}, { desktop: true, canWrite: () => true });
	assert.deepEqual(installed, [['binary-only', 'darwin-aarch64']]);
	assert.deepEqual(added, [{
		id: 'binary-only', name: 'Binary only', acp: '"/cache/binary-only/1.0.0/agent" "acp"',
		service: 'native',
	}]);
	assert.equal(connected.requiresFirstLaunchDownload, false);
	assert.equal(connected.retainnoteMcp, false);
	await assert.rejects(capability.operations.connect.execute({
		id: 'binary-only', version: '1.0.0', distribution: 'binary', platform: 'linux-x86_64',
		archive: binary.archive, command: binary.cmd, sha256: binary.sha256,
	}, { desktop: true, canWrite: () => true }), { statusCode: 409 });
	assert.deepEqual(platformId('darwin', 'arm64'), 'darwin-aarch64');
});
