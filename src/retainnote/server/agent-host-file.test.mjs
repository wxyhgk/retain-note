import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { aiCodeVersion } from './agent-host-file.mjs';

test('shared route and policy changes invalidate an older AI host', async t => {
	const root = await mkdtemp(join(tmpdir(), 'agent-version-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const server = join(root, 'src/retainnote/server');
	await mkdir(join(server, 'core'), { recursive: true });
	for (const file of ['core/ai-prefixes.mjs', 'core/notice-policy.mjs', 'api.mjs', 'api-shared.mjs', 'router.mjs', 'request-origin.mjs']) {
		const before = aiCodeVersion(root);
		await writeFile(join(server, file), 'export {};');
		assert.notEqual(aiCodeVersion(root), before, file);
	}
});
