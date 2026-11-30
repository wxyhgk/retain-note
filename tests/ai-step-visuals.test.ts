import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { FilePen, FilePlus, FileText, Globe, Search, SquareTerminal } from 'lucide-react';
import { kindGroups } from '../src/retainnote/ai/panel/read-groups.ts';
import { GROUPED_KINDS, groupLabel, stepIcon, stepLabel } from '../src/retainnote/ai/panel/step-visuals.ts';
import { lasted, stepTook, thoughtTook } from '../src/retainnote/ai/panel/tool-words.ts';

// The rows of the AI's steps (after codeg's and Open Vetta's, Apache-2.0): an icon of the kind, a few words of what it
// did on, steps of a kind one after another as one.

type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;
const tool = (fields: Partial<ToolItem>): ToolItem => ({ kind: 'tool', id: 'x', title: '', toolKind: 'other', status: 'completed', content: [], locations: [], rawInput: null, output: '', exitCode: null, ...fields });
const relative = (path: string) => path.replace(/^\/work\//u, '');

test('a step in a few words: a file by its name, a command as it is run (code), a search by its pattern and where, a page by its address', () => {
	assert.deepEqual(stepLabel(tool({ toolKind: 'read', title: 'Read src/a.ts', locations: [{ path: '/work/src/a.ts', line: 12 }] }), relative), { text: 'a.ts:12', sub: '', mono: false, full: 'src/a.ts' });
	// A title of Claude Code's alone (no location): its path's last part.
	assert.equal(stepLabel(tool({ toolKind: 'read', title: 'Read /Users/x/Login.tsx' })).text, 'Login.tsx');
	const edit = tool({ toolKind: 'edit', title: 'Edit notes', content: [{ type: 'diff', path: '/work/notes/long.md', oldText: 'a', newText: 'b' }, { type: 'diff', path: '/work/notes/new.md', oldText: null, newText: 'c' }, { type: 'diff', path: '/work/x.md', oldText: 'd', newText: 'e' }] });
	assert.equal(stepLabel(edit, relative).text, 'long.md、new.md 等 3 个');
	assert.deepEqual(stepLabel(tool({ toolKind: 'execute', title: 'Run', rawInput: { command: 'cd /work && npm test' } })), { text: 'npm test', sub: '', mono: true, full: 'npm test' });
	assert.deepEqual(stepLabel(tool({ toolKind: 'search', title: 'grep', rawInput: { pattern: 'WorkRow', path: '/work/src' } }), relative), { text: 'WorkRow', sub: 'src', mono: true, full: 'WorkRow  /work/src' });
	assert.equal(stepLabel(tool({ toolKind: 'fetch', title: 'Fetch', rawInput: { url: 'https://lucide.dev/icons/' } })).text, 'lucide.dev/icons/');
	assert.equal(stepLabel(tool({ toolKind: 'fetch', title: 'Fetch https://example.com/' })).text, 'example.com');
	assert.equal(stepLabel(tool({ title: '2 个子代理并行' })).text, '2 个子代理并行');
});

test('the icon of a step is its kind’s; a file made anew, a new file’s', () => {
	assert.equal(stepIcon(tool({ toolKind: 'read' })), FileText);
	assert.equal(stepIcon(tool({ toolKind: 'execute' })), SquareTerminal);
	assert.equal(stepIcon(tool({ toolKind: 'search' })), Search);
	assert.equal(stepIcon(tool({ toolKind: 'fetch' })), Globe);
	assert.equal(stepIcon(tool({ toolKind: 'edit', content: [{ type: 'diff', path: 'a', oldText: 'x', newText: 'y' }] })), FilePen);
	assert.equal(stepIcon(tool({ toolKind: 'edit', content: [{ type: 'diff', path: 'a', oldText: null, newText: 'y' }] })), FilePlus);
});

test('steps of a kind one after another as one (reads, searches, pages); others, and one alone, each its own', () => {
	const steps = [tool({ id: 'r1', toolKind: 'read' }), tool({ id: 'r2', toolKind: 'read' }), tool({ id: 's1', toolKind: 'search' }), tool({ id: 's2', toolKind: 'search' }), tool({ id: 'e', toolKind: 'execute' }), tool({ id: 'e2', toolKind: 'execute' }), tool({ id: 'r3', toolKind: 'read' })];
	const shape = kindGroups(steps, GROUPED_KINDS).map((group) => ('steps' in group ? `${group.kind}:${group.steps.map((step) => step.id).join(',')}` : group.step.id));
	assert.deepEqual(shape, ['read:r1,r2', 'search:s1,s2', 'e', 'e2', 'r3']);
	const reads = ['a.ts', 'b.ts', 'a.ts'].map((name, at) => tool({ id: `r${at}`, toolKind: 'read', locations: [{ path: `/work/src/${name}` }] }));
	assert.deepEqual(groupLabel('read', reads, relative), { text: '读了 2 个文件', sub: 'a.ts、b.ts' });
	assert.deepEqual(groupLabel('read', reads.slice(0, 1).concat(reads[2]!), relative), { text: '读了 a.ts 2 次', sub: '' });
	assert.equal(groupLabel('search', steps.slice(2, 4)).text, '搜索了 2 次');
});

test('how long a step and a thought took: a second or more; going on, so far; under a second said as one', () => {
	assert.equal(stepTook({ startedAt: 1000, endedAt: 1500 }), null);
	assert.equal(stepTook({ startedAt: 1000, endedAt: 3200 }), 2200);
	assert.equal(stepTook({ startedAt: 1000, status: 'in_progress' }, 4000), 3000);
	assert.equal(stepTook({ status: 'completed' }), null);
	assert.equal(thoughtTook({ startedAt: 1000, endedAt: 13_000 }), 12_000);
	assert.equal(thoughtTook({ startedAt: 1000 }), null);
	assert.equal(lasted(400), '1 秒');
	assert.equal(lasted(12_400), '12 秒');
	assert.equal(lasted(63_000), '1 分 03 秒');
});
