import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { fileWorkspace, keepFile, keepGeneratedFile } from '@blog/agents/attachments.mjs';
import { RetainNoteApi } from '../api.mjs';
import { ruleExtensionRoutes } from '../routes/rule-extensions.mjs';
import { capabilityTools } from '../ai/capability-tools.mjs';
import { checkCsv, validateRulePack } from './csv-rules.mjs';
import { desktopReview } from './desktop-review.mjs';
import { CapabilityRegistry } from './registry.mjs';
import { RuleExtensions } from './rule-extensions.mjs';

const fixture = JSON.parse(await readFile(new URL('../../../../tests/fixtures/research-csv-rule.json', import.meta.url), 'utf8'));

test('declarative preflight examples check exact failures and strict CSV', () => {
	const { pack } = validateRulePack(fixture);
	assert.deepEqual(checkCsv(pack, fixture.examples[1].csv).issues, [
		{ code: 'unique', row: 3, column: 'run_id' },
		{ code: 'number', row: 3, column: 'energy_hartree' },
		{ code: 'integer', row: 3, column: 'imaginary_modes' },
	]);
	assert.throws(() => checkCsv(pack, 'run_id,energy_hartree,imaginary_modes\n"broken'), { statusCode: 422 });
	assert.throws(() => checkCsv(pack, 'run_id,energy_hartree,imaginary_modes\n"TS1"x,1,2'), { statusCode: 422 });
	assert.equal(checkCsv(pack, 'run_id,energy_hartree,imaginary_modes\nsample,0x40,1').ok, false);
	assert.deepEqual(checkCsv(pack, 'run_id,energy_hartree,imaginary_modes\n').issues, [{ code: 'empty-data', row: 1 }]);
	assert.equal(checkCsv(pack, 'run_id,energy_hartree,imaginary_modes\nsample,-1,1\n,,').issueCount, 3);
	assert.throws(() => validateRulePack({ ...fixture, execute: 'anything' }), { statusCode: 400 });
	assert.throws(() => validateRulePack({ ...fixture, examples: fixture.examples.map((example) => ({ ...example, expect: [] })) }), { statusCode: 400 });
	assert.throws(() => validateRulePack({ ...fixture, examples: [fixture.examples[0], { ...fixture.examples[1], expect: ['number'] }] }), { statusCode: 422 });
});

test('rule extension routes wait for startup restore before listing', async (t) => {
	let finishRestore;
	let restored = false;
	const ready = new Promise((resolve) => { finishRestore = resolve; });
	const api = new RetainNoteApi();
	ruleExtensionRoutes(api, { list: () => ({ restored }) }, null, ready);
	let received;
	const requestReceived = new Promise((resolve) => { received = resolve; });
	const http = createServer((request, response) => {
		received();
		void api.handle(request, response);
	});
	await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
	t.after(() => http.close());
	const response = fetch('http://127.0.0.1:' + http.address().port + '/api/retainnote/rule-extensions');
	await requestReceived;
	assert.equal(restored, false);
	restored = true;
	finishRestore();
	assert.deepEqual(await (await response).json(), { restored: true });
});

test('[EXT-04] desktop approval hot-mounts reviewed bytes, reloads them and remembers revocation', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-rule-extension-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	const folder = join(root, 'rules');
	const page = join(root, 'chats', 'a-conversation', 'index.md');
	await mkdir(join(root, 'chats'), { recursive: true });
	const workspace = await fileWorkspace(page);
	await writeFile(join(workspace, 'results.csv'), fixture.examples[0].csv);
	const generated = await keepGeneratedFile(page, 'results.csv');
	const upload = keepFile(page, 'uploaded.csv', fixture.examples[1].csv);
	// The conversation as the main side sees it (ai/conversation-handle.mjs).
	const conversation = { page, item: async (id) => (id === generated.id ? generated : null), uploaded: async (path) => path === upload };
	const context = { desktop: true, conversation };
	const registry = new CapabilityRegistry();
	const extensions = new RuleExtensions(registry, folder);
	const tools = capabilityTools(registry, { context: () => context, readOnly: false });
	const call = async (name, args) => JSON.parse((await tools.definitions.find((entry) => entry.name === name).execute('call', args)).content[0].text);
	const propose = (args) => call('invoke_capability', { id: 'extensions.propose', args });
	const path = '/extensions/' + fixture.id;
	const operation = 'extension.' + fixture.id + '.preflight';
	const run = (attachment) => call('invoke_capability', { id: operation, args: { attachment } });

	const input = new PassThrough();
	t.after(() => input.end());
	const desktop = desktopReview(input);
	const api = new RetainNoteApi();
	ruleExtensionRoutes(api, extensions, desktop);
	const http = createServer((request, response) => void api.handle(request, response));
	await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
	t.after(() => http.close());
	const request = (endpoint, body, headers = {}) => fetch('http://127.0.0.1:' + http.address().port + '/api/retainnote/rule-extensions' + endpoint, body === undefined ? {} : {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: JSON.stringify(body),
	});
	const version1 = await propose(fixture);
	assert.deepEqual((await call('list_capabilities', { path: '/extensions' })).map(({ path }) => path), ['/extensions/propose']);
	await assert.rejects(run(generated.id), { code: 'unavailable' });
	assert.equal((await request('/approve', version1)).status, 403);
	assert.equal((await request('/approve', version1, { Origin: 'http://127.0.0.1:' + http.address().port, 'sec-fetch-site': 'same-origin' })).status, 403);
	const oldToken = '01'.repeat(32);
	const token = '7c'.repeat(32);
	input.write('retainnote-review ' + oldToken + '\n');
	input.write('retainnote-review ' + token + '\n');
	const approval = { 'x-retainnote-review': token };
	assert.equal((await request('/approve', version1, { 'x-retainnote-review': oldToken })).status, 403);
	assert.equal((await request('/approve', version1, { ...approval, 'x-retainnote-remote': '1' })).status, 403);
	const version2 = await propose({ ...fixture, version: 2 });
	const listed = await (await request('')).json();
	assert.equal(listed.pending[0].digest, version2.digest);
	assert.equal(JSON.stringify(listed).includes(token), false);
	assert.equal((await request('/approve', version1, approval)).status, 409);
	assert.equal((await request('/approve', version2, approval)).status, 200);
	assert.equal((await call('list_capabilities', { path }))[0].id, operation);
	assert.equal((await run(generated.id)).ok, true);
	assert.equal((await run(upload)).issueCount, 3);
	const restarted = async () => {
		const next = new CapabilityRegistry();
		await new RuleExtensions(next, folder).restore();
		return next;
	};
	assert.equal((await (await restarted()).invoke(operation, { attachment: generated.id }, context)).ok, true);
	const manifest = join(folder, 'approved.json');
	const signed = await readFile(manifest);
	const altered = JSON.parse(signed.toString('utf8'));
	altered.active[0].digest = version1.digest;
	await writeFile(manifest, JSON.stringify(altered));
	const forged = await restarted();
	assert.throws(() => forged.listControls(path), { code: 'unavailable' });
	await writeFile(manifest, signed);
	await assert.rejects(run(join(workspace, 'results.csv')), { statusCode: 404 });
	await assert.rejects(registry.invoke(operation, { attachment: generated.id }, { conversation }), { statusCode: 403 });

	const version3 = await propose({ ...fixture, version: 3 });
	const proposedFile = join(folder, version3.digest + '.json');
	await writeFile(proposedFile, '{}');
	assert.equal((await request('/approve', version3, approval)).status, 409);
	assert.equal((await run(generated.id)).ok, true);

	const rulePath = join(folder, version2.digest + '.json');
	const bytes = await readFile(rulePath);
	await writeFile(rulePath, Buffer.concat([bytes, Buffer.from(' ')]));
	await assert.rejects(run(generated.id), { statusCode: 409 });
	const tampered = await restarted();
	assert.throws(() => tampered.listControls(path), { code: 'unavailable' });
	assert.equal((await request('/disable', version3, approval)).status, 409);
	assert.equal((await request('/disable', version2, approval)).status, 200);
	await assert.rejects(run(generated.id), { code: 'unavailable' });
	await writeFile(rulePath, bytes);
	const revoked = await restarted();
	assert.throws(() => revoked.listControls(path), { code: 'unavailable' });
});
