import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentSettings } from '../ai/agent-settings.mjs';
import { agentToolsRoutes } from '../routes/agent-tools.mjs';
import { CapabilityRegistry } from './registry.mjs';
import { AgentSkills } from './skills.mjs';

const item = { name: 'check-citations', description: '核对引用', enabled: false, body: '保留原始格式。\n\n```sh\necho example\n```' };
const readOnly = { readOnly: true };

async function setup(t) {
	const dir = await mkdtemp(join(tmpdir(), 'skill-library-'));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
	const file = join(dir, 'skills.json');
	const registry = new CapabilityRegistry();
	const skills = new AgentSkills(file, registry);
	await skills.load();
	return { skills, registry, file, agents: new AgentSettings(join(dir, 'settings.json'), { env: {} }) };
}

test('only enabled Markdown enters the live virtual tree and survives restarting the host', async (t) => {
	const { skills, registry, file } = await setup(t);
	const read = (path) => registry.readControl(path, readOnly, readOnly);
	const path = '/skills/' + item.name;
	await skills.change({ action: 'create', name: item.name, item, revision: 0 });
	assert.deepEqual(await read('/skills/catalog'), { skills: [] });
	await assert.rejects(read(path));
	const enabled = { ...item, enabled: true };
	await skills.change({ action: 'update', name: item.name, item: enabled, revision: 1 });
	assert.deepEqual((await read('/skills/catalog')).skills, [{ name: item.name, description: item.description, path }]);
	assert.equal((await read(path)).body, item.body);
	assert.equal(registry.listControls(path, readOnly)[0].writable, false);
	await assert.rejects(registry.writeControl(path, {}, readOnly, readOnly));
	const fresh = new CapabilityRegistry();
	await new AgentSkills(file, fresh).load();
	assert.equal((await fresh.readControl(path, readOnly, readOnly)).body, item.body);
	registry.setEnabled('skills', false);
	await assert.rejects(read(path));
	registry.setEnabled('skills', true);
	await skills.change({ action: 'update', name: item.name, item, revision: 2 });
	await assert.rejects(read(path));
	await skills.change({ action: 'remove', name: item.name, revision: 3 });
	assert.deepEqual((await skills.load()).items, []);
});

test('invalid paths, stale versions, duplicates and oversized skills cannot replace the library', async (t) => {
	const { skills } = await setup(t);
	const create = (changes, revision = 0) => skills.change({ action: 'create', name: changes.name ?? item.name, item: { ...item, ...changes }, revision });
	for (const name of ['catalog', '../x', 'a/b', 'a\nb', '__proto__', 'constructor/other']) await assert.rejects(create({ name }));
	await assert.rejects(create({ body: 'x'.repeat(64001) }));
	await assert.rejects(create({ command: 'run' }));
	await create({});
	await assert.rejects(create({ name: 'stale' }));
	await assert.rejects(create({}, 1));
	assert.deepEqual((await skills.load()).items, [item]);
});

test('settings refuse remote edits and require the desktop review token when configured', async (t) => {
	const { skills, agents } = await setup(t);
	const routes = {};
	const add = (path, handle) => { routes[path] = handle; };
	agentToolsRoutes({ get: add, post: add }, { agentSkills: skills, agentSettings: agents, desktopReview: token => token === 'fixture' });
	const send = (id, headers) => routes['/agent-tools/mcp']({ request: { headers }, json: () => ({ id, enabled: false }) });
	const token = { 'x-retainnote-review': 'fixture' };
	await assert.rejects(routes['/agent-tools']({ request: { headers: { 'x-retainnote-remote': '1' } } }));
	await assert.rejects(send('claude', {}));
	await assert.rejects(send('claude', { ...token, 'x-retainnote-remote': '1' }));
	await assert.rejects(send('pi', token));
	const changed = await send('claude', token);
	assert.equal(changed.find(a => a.id === 'claude').enabled, false);
	assert.equal(changed.find(a => a.id === 'codex').enabled, true);
	assert.ok(changed.every(a => !('acp' in a)));
});
