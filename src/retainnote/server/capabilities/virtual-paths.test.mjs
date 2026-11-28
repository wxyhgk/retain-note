import assert from 'node:assert/strict';
import test from 'node:test';
import { CapabilityRegistry } from './registry.mjs';
import { createSettingsCapability } from './settings.mjs';

const EMPTY = { type: 'object', additionalProperties: false };

function fixture() {
	const registry = new CapabilityRegistry();
	let current = { theme: 'light', textSize: 16 };
	let writes = 0;
	const shown = () => ({});
	const { capability } = createSettingsCapability({
		localeSettings: { shown },
		appearanceSettings: {
			shown: () => current,
			set: async (patch) => {
				writes++;
				const before = current;
				current = { ...before, ...patch };
				return { before, after: current, fieldRevisions: {} };
			},
		},
		notifier: { settings: () => ({ kinds: {} }) },
		aiSettings: { shown }, embeddingSettings: { shown },
	});
	registry.register(capability);
	return { registry, writes: () => writes };
}

test('[VFS-01] discovers live settings and reads their typed values', async () => {
	const { registry } = fixture();
	assert.deepEqual(registry.listControls(), [{ path: '/settings', kind: 'directory' }]);
	const appearance = registry.listControls('/settings').filter(({ path }) => ['/settings/text-size', '/settings/theme'].includes(path));
	assert.deepEqual(appearance.map(({ path, schema, version, writable }) => [path, schema.type, version, writable]), [
		['/settings/text-size', 'integer', 4, true],
		['/settings/theme', 'string', 4, true],
	]);
	assert.deepEqual(registry.listControls('/settings/text-size'), [appearance[0]]);
	assert.ok(registry.listControls('/settings', { readOnly: true }).every((node) => !node.writable));
	assert.equal(await registry.readControl('/settings/theme'), 'light');
	assert.equal(await registry.readControl('/settings/text-size'), 16);
	await registry.writeControl('/settings/text-size', 18);
	assert.equal(await registry.readControl('/settings/text-size'), 18);
	registry.setEnabled('settings', false);
	assert.deepEqual(registry.listControls(), []);
	await assert.rejects(registry.readControl('/settings/theme'), { code: 'unavailable' });
});

test('[VFS-02] rejects malformed paths, values and conflicting registrations', async () => {
	const { registry, writes } = fixture();
	const operations = { read: { description: 'Read', access: 'read', inputSchema: EMPTY, execute: () => true } };
	const node = { action: 'read' };
	for (const path of ['/settings/theme', '/settings/theme/sub', '/settings']) {
		assert.throws(() => registry.register({ id: 'other', version: 1, operations, nodes: { [path]: node } }), /Conflicting control path/u);
	}
	assert.throws(() => registry.register({ id: 'settings', version: 4, operations, nodes: { '/fixture/status': { action: 'missing' } } }), /Invalid control operation/u);
	assert.equal(await registry.readControl('/settings/theme'), 'light');
	assert.equal(await registry.readControl('/settings/text-size'), 16);
	for (const path of ['settings/theme', '/settings//theme', '/settings/../theme', '/settings/theme/', '/settings/%74heme', '/settings/Theme', '/settings/theme\n']) {
		await assert.rejects(registry.writeControl(path, 'dark'), { code: 'invalid_input' });
	}
	await assert.rejects(registry.writeControl('/settings/missing', 'dark'), { code: 'unavailable' });
	await assert.rejects(registry.writeControl('/settings/theme', 'blue'), { code: 'invalid_input' });
	await assert.rejects(registry.writeControl('/settings/text-size', '18'), { code: 'invalid_input' });
	assert.equal(writes(), 0);
});

test('[AUTH-01] writes by path and ID share access checks and audit', async () => {
	const { registry, writes } = fixture();
	const options = { readOnly: true };
	assert.equal(await registry.readControl('/settings/theme', {}, options), 'light');
	await assert.rejects(registry.writeControl('/settings/theme', 'dark', { desktop: true }, options), { code: 'denied' });
	await assert.rejects(registry.invoke('settings.set_theme', { theme: 'dark' }, {}, options), { code: 'denied' });
	assert.equal(writes(), 0);
	await registry.writeControl('/settings/theme', 'dark');
	await registry.invoke('settings.set_theme', { theme: 'light' });
	const writesAudit = registry.auditLog().filter(({ id }) => id === 'settings.set_theme');
	assert.deepEqual(writesAudit.map(({ outcome }) => outcome), ['denied', 'denied', 'ok', 'ok']);
	assert.doesNotMatch(JSON.stringify(writesAudit), /dark|light/u);
});
