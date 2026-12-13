import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import milkdownSource from '../src/plugins/milkdown-source.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the editor and the RetainNote share one @codemirror/state (two copies break code blocks)', () => {
	const plugin = milkdownSource({ root, build: true }) as unknown as { config: () => { resolve?: { alias?: Array<{ find: RegExp; replacement: string }>; dedupe?: string[] } } | undefined };
	const config = plugin.config();
	// Without the submodule there is no editor to bundle (npm run milkdown:setup).
	if (!config) return;
	const alias = config.resolve?.alias ?? [];
	for (const name of ['state', 'view', 'language']) {
		const entry = alias.find(({ find }) => find.test(`@codemirror/${name}`));
		assert.ok(entry, `@codemirror/${name} aliased to this project's copy`);
		assert.equal(entry!.replacement, join(root, 'node_modules', '@codemirror', name, 'dist', 'index.js'));
	}
	assert.deepEqual(config.resolve?.dedupe, ['@codemirror/state', '@codemirror/view', '@codemirror/language']);
});
