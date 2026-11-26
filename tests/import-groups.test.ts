// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/import/import.test.mjs, MIT License,
// Copyright (c) 2026 ReinAgent Contributors.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { ImportableSession } from '@blog/agent-protocol/conversation.ts';
import { groupImportCandidates, projectNameOf } from '../src/retainnote/shell/dialogs/import-groups.ts';

const session = (externalId: string, source: ImportableSession['source'], projectPath: string | null, updatedAt: string): ImportableSession => ({ source, externalId, title: externalId, projectPath, model: null, messageCount: 1, createdAt: updatedAt, updatedAt, imported: null });

const labels = { noProject: '不知道在哪个文件夹', sources: { 'claude-code': 'Claude Code', opencode: 'OpenCode', codex: 'Codex', pi: 'pi' } };

test('grouped by project: the latest first within each and among them, those of no folder last', () => {
	const candidates = [session('a', 'claude-code', '/p1', '2024-01-01T00:00:00Z'), session('b', 'codex', null, '2024-03-01T00:00:00Z'), session('c', 'pi', '/p1', '2024-01-05T00:00:00Z'), session('d', 'codex', '/w/p2', '2024-02-01T00:00:00Z')];
	const byPath = groupImportCandidates(candidates, 'path', labels);
	assert.deepEqual(byPath.map((group) => group.name), ['p2', 'p1', '不知道在哪个文件夹']);
	assert.deepEqual(byPath[1].items.map((item) => item.externalId), ['c', 'a']);
	assert.equal(byPath[0].projectPath, '/w/p2');

	const bySource = groupImportCandidates(candidates, 'source', labels);
	assert.deepEqual(bySource.map((group) => group.name), ['Codex', 'pi', 'Claude Code']);
});

test('a project’s name is its folder’s', () => {
	assert.equal(projectNameOf('/a/b/MyProject/'), 'MyProject');
	assert.equal(projectNameOf('C:\\work\\demo'), 'demo');
	assert.equal(projectNameOf(null), '');
});
