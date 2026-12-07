import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { AgentSettings } from '../ai/agent-settings.mjs';
import { AiSettings } from '../ai/ai-settings.mjs';
import { assembleAi } from '../ai/assemble.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { assembleNotify } from '../notify/assemble.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { AI_PREFIXES } from './ai-index.mjs';

const folder = fileURLToPath(new URL('.', import.meta.url));

/** The addresses a route file gives the API (`api.get('/…'`, `api.post('/x/' + method`), as written. */
async function addresses(file) {
	const text = await readFile(new URL(file, import.meta.url), 'utf8');
	return [...text.matchAll(/\bapi\.(?:get|post|put|delete|patch|route)\(\s*(?:'[A-Z]+',\s*)?['`](\/[^'`]*)['`]/gu)].map((match) => match[1]);
}

/** Its first part: `/conversations/:id/events` → `conversations`. */
const first = (address) => address.split('/')[1];

test('the AI side answers only addresses of its own, the main side none of them (so the AI can be passed them whole)', async () => {
	const index = await readFile(new URL('ai-index.mjs', import.meta.url), 'utf8');
	const aiFiles = new Set([...index.matchAll(/from '\.\/([a-z-]+\.mjs)'/gu)].map((match) => match[1]));
	const files = (await readdir(folder)).filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs') && name !== 'index.mjs' && name !== 'ai-index.mjs');
	const prefixes = new Set(AI_PREFIXES);
	let ai = 0;
	let main = 0;
	for (const file of files) {
		for (const address of await addresses(file)) {
			if (aiFiles.has(file)) {
				ai += 1;
				assert.ok(prefixes.has(first(address)), `${file}: ${address} is the AI side's, but /${first(address)} is not among AI_PREFIXES`);
			} else {
				main += 1;
				assert.ok(!prefixes.has(first(address)), `${file}: ${address} is the main side's, but /${first(address)} is among AI_PREFIXES`);
			}
		}
	}
	// Read at all (a change to how routes are written would leave nothing to check).
	assert.ok(ai > 50, `AI addresses read: ${ai}`);
	assert.ok(main > 50, `main addresses read: ${main}`);
	// Each prefix used.
	const used = new Set();
	for (const file of aiFiles) for (const address of await addresses(file)) used.add(first(address));
	assert.deepEqual([...prefixes].filter((prefix) => !used.has(prefix)), []);
});

/** What a route file says it uses of the RetainNote (its `Pick<RetainNote, …>`). */
async function picked(file) {
	const text = await readFile(new URL(file, import.meta.url), 'utf8');
	return [...text.matchAll(/Pick<import\('\.\/index\.mjs'\)\.RetainNote, ([^>]+)>/gu)].flatMap((match) => [...match[1].matchAll(/'([A-Za-z]+)'/gu)].map((name) => name[1]));
}

test('the main side’s routes use none of the AI side’s parts, only what it gives them (aiSide, aiEvents, onPageStarted)', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'ai-index-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const settingsFile = join(root, '.retainnote-settings.json');
	const capabilities = new CapabilityRegistry({ approve: () => false });
	const ai = assembleAi({
		projectRoot: root, blogRoot, settingsFile, testing: true,
		agentSettings: new AgentSettings(settingsFile, { env: {} }),
		aiSettings: new AiSettings(settingsFile, { env: {} }),
		localeSettings: new LocaleSettings(settingsFile),
		embeddingSettings: new EmbeddingSettings(settingsFile),
		warn: () => {},
		notices: (shared) => assembleNotify({ projectRoot: root, blogRoot, settingsFile, testing: true, warn: () => {}, ...shared }),
		main: { capabilities, articles: { list: async () => [], read: async () => null, readMacros: async () => ({}) }, drive: /** @type {any} */ ({ root: async () => null }), programEnv: () => ({}) },
	});
	t.after(() => ai.stop());
	const given = new Set(['onPageStarted']);
	const parts = new Set(Object.keys(ai.parts).filter((name) => !given.has(name)));
	const index = await readFile(new URL('ai-index.mjs', import.meta.url), 'utf8');
	const aiFiles = new Set([...index.matchAll(/from '\.\/([a-z-]+\.mjs)'/gu)].map((match) => match[1]));
	const files = (await readdir(folder)).filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs') && !aiFiles.has(name) && name !== 'index.mjs' && name !== 'ai-index.mjs');
	const wrong = [];
	for (const file of files) for (const name of await picked(file)) if (parts.has(name)) wrong.push(`${file}: ${name}`);
	assert.deepEqual(wrong, []);
});
