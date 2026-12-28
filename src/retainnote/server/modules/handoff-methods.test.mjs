import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

/**
 * A module's services reach the routes with the methods its `handoff.methods` names and no other: one called there and
 * not named is `not a function` only once an author clicks it (并入上级页面 was, for `manager.trashPlace`).
 */
const here = new URL('./', import.meta.url);
const files = readdirSync(here).filter((name) => name.endsWith('.mjs') && !name.includes('.test.'));

test('every method the routes call of a service handed over by name is named', async () => {
	const modules = (await Promise.all(files.map((name) => import(new URL(name, here).href)))).flatMap((each) => Object.values(each)).filter((each) => each?.install);
	const named = new Map(modules.flatMap(({ handoff }) => Object.entries(handoff?.methods ?? {}).map(([service, methods]) => [service, new Set([...methods, ...(handoff.fields?.[service] ?? [])])])));
	assert.ok(named.get('manager')?.has('trashArticle'));
	const missing = new Set();
	for (const { register, requires } of modules.flatMap(({ routes }) => routes ?? [])) {
		for (const [, service, method] of String(register).matchAll(/(?<![\w.])(\w+)\.(\w+)\(/gu)) {
			if (requires?.includes(service) && named.has(service) && !named.get(service).has(method)) missing.add(`${register.name}: ${service}.${method}`);
		}
	}
	assert.deepEqual([...missing], []);
});
