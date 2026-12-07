import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { RetainNoteApi } from '../api.mjs';
import { capabilityGovernanceRoutes } from '../routes/capability-governance.mjs';
import { CapabilityAudit } from './audit.mjs';
import { CapabilityRegistry } from './registry.mjs';

test('[AUTH-03] [AUDIT-01] desktop grants can expire or be revoked and audit metadata survives restart', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-capability-audit-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const file = join(folder, 'audit.jsonl');
	const capabilityAudit = new CapabilityAudit(file);
	let now = Date.now();
	let writes = 0;
	const capabilities = new CapabilityRegistry({ now: () => now, audit: (event) => capabilityAudit.record(event) });
	capabilities.register({
		id: 'sample', version: 1, nodes: {
			'/sample/value': { read: 'read', write: 'write', schema: { type: 'string' }, select: (value) => value, input: (value) => ({ value }) },
		},
		operations: {
			read: { access: 'read', description: 'Read the fixture', inputSchema: { type: 'object' }, execute: () => 'secret-result' },
			write: { access: 'write', permission: 'grant', description: 'Write the fixture', inputSchema: { type: 'object' }, execute: () => { writes++; return 'secret-result'; } },
		},
	});
	const api = new RetainNoteApi();
	capabilityGovernanceRoutes(api, { capabilities, capabilityAudit, desktopReview: (token) => token === 'fixture' });
	const host = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
	t.after(() => host.close());
	const base = 'http://127.0.0.1:' + host.address().port + '/api/retainnote';
	const id = 'sample.write';
	const change = (minutes, headers = {}) => fetch(base + '/capability-grants', {
		method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ id, minutes }),
	});
	const desktop = { 'x-retainnote-review': 'fixture' };
	assert.equal((await change(5)).status, 403);
	assert.equal((await change(5, { ...desktop, 'x-retainnote-remote': '1' })).status, 403);
	assert.ok((await change(5, desktop)).ok);
	const [{ expiresAt }] = capabilities.grantOptions();
	assert.ok(expiresAt > now);
	await capabilities.writeControl('/sample/value', 'secret-argument');
	await capabilities.invoke(id, { value: 'secret-argument' });
	now = expiresAt;
	await assert.rejects(capabilities.invoke(id), { code: 'denied' });
	now = Date.now();
	assert.ok((await change(5, desktop)).ok);
	assert.ok((await change(0, desktop)).ok);
	await assert.rejects(capabilities.writeControl('/sample/value', 'secret-argument'), { code: 'denied' });
	assert.equal(writes, 2);
	await capabilityAudit.list();
	const records = await new CapabilityAudit(file).list();
	assert.doesNotMatch(JSON.stringify(records), /secret/u);
	const denied = records.find(({ outcome }) => outcome === 'denied');
	assert.ok(denied);
	assert.deepEqual(await new CapabilityAudit(file).list(denied.requestId), [denied]);
	assert.ok(records.some(({ kind }) => kind === 'revoke'));
});
