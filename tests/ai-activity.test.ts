import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { activitySteps, combineStatuses, commandsVerdict, describeTool, disclosureKeysFor, groupActivitySteps, summarizeActivity, thoughtBodyWithoutTitle, thoughtShown, thoughtTitle, toolStatus, type StepStatus } from '../src/retainnote/ai/panel/activity/model.ts';
import { findableText } from '../src/retainnote/ai/panel/chat-find.ts';

// A turn's work as its timeline draws it (after codeg's src/lib/activity, Apache-2.0): statuses, what each step acted
// on, steps folded into rows, what the turn did in all.

type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;
type PermissionItem = Extract<ConversationItem, { kind: 'permission' }>;
const tool = (fields: Partial<ToolItem>): ToolItem => ({ kind: 'tool', id: 'x', title: '', toolKind: 'other', status: 'completed', content: [], locations: [], rawInput: null, output: '', exitCode: null, ...fields });
const said = (text: string) => [{ type: 'content' as const, content: { type: 'text', text } }];
const asked = (toolCallId: string, chosen: string | null): PermissionItem => ({ kind: 'permission', id: `p-${toolCallId}`, title: '', toolCallId, options: [{ optionId: 'y', name: 'Yes', kind: 'allow_once' }, { optionId: 'a', name: 'Always', kind: 'allow_always' }, { optionId: 'n', name: 'No', kind: 'reject_once' }], chosen });
const relative = (path: string) => path.replace(/^\/w\//u, '');

test('statuses: waiting on the author, would not be allowed, cut off; a command that only exited 1 done (its exit said), one not there failed', () => {
	assert.equal(toolStatus(tool({ status: 'pending' }), asked('x', null)), 'awaiting');
	assert.equal(toolStatus(tool({ status: 'failed' }), asked('x', 'n')), 'rejected');
	assert.equal(toolStatus(tool({ status: 'interrupted' })), 'cancelled');
	assert.equal(toolStatus(tool({ status: 'in_progress' })), 'running');
	assert.equal(toolStatus(tool({ toolKind: 'execute', status: 'failed', content: said('0\n\nCommand exited with code 1') })), 'succeeded');
	assert.equal(toolStatus(tool({ toolKind: 'execute', status: 'failed', content: said('not found\n\nCommand exited with code 127') })), 'failed');
});

test('what a step acted on: a file within the folder, a command (and its description), a search and where, a page without its scheme, any other tool by its name and argument', () => {
	// Shown from the folder, whole on hover; the lines it read (its location's line, as many as it asked for).
	assert.deepEqual(describeTool(tool({ toolKind: 'read', locations: [{ path: '/w/src/a.ts', line: 12 }] }), undefined, relative).target, { text: 'src/a.ts', full: '/w/src/a.ts', path: '/w/src/a.ts', lines: { from: 12, to: 12 } });
	const ranged = describeTool(tool({ toolKind: 'read', rawInput: { file_path: '/w/src/a.ts', offset: 10, limit: 31 } }), undefined, relative);
	assert.deepEqual([ranged.target?.lines, ranged.detail], [{ from: 10, to: 40 }, 'L10–40']);
	const command = describeTool(tool({ toolKind: 'execute', rawInput: { command: 'cd /w && curl -sL x\n| head', description: 'Fetch it' } }));
	assert.deepEqual(command.command, { display: 'curl -sL x\n| head', lines: 2, description: 'Fetch it' });
	assert.equal(describeTool(tool({ toolKind: 'execute', status: 'failed', rawInput: { command: 'grep -c TODO a.md' }, content: said('0\n\nCommand exited with code 1') })).exitMeaning, 'noMatch');
	const search = describeTool(tool({ toolKind: 'search', rawInput: { pattern: 'WorkRow', path: '/w/src' } }), undefined, relative);
	assert.deepEqual([search.target?.text, search.detail], ['WorkRow', 'src']);
	assert.equal(describeTool(tool({ toolKind: 'fetch', rawInput: { url: 'https://www.linux.do/t/topic/1/' } })).target?.text, 'linux.do/t/topic/1');
	assert.equal(describeTool(tool({ toolKind: 'fetch', rawInput: { query: 'lucide icons' } })).kind, 'web-search');
	const generic = describeTool(tool({ title: 'ToolSearch: select:web_fetch', rawInput: { query: 'select:web_fetch' } }));
	assert.deepEqual([generic.kind, generic.target?.text, generic.detail], ['generic', 'ToolSearch: select:web_fetch', 'select:web_fetch']);
	const edit = describeTool(tool({ toolKind: 'edit', content: [{ type: 'diff', path: '/w/a.md', oldText: 'a\nb', newText: 'a\nB\nc' }] }), undefined, relative);
	assert.deepEqual(edit.diff, { additions: 2, deletions: 1, made: false, deleted: false, files: ['a.md'] });
	assert.equal(describeTool(tool({ toolKind: 'edit', content: [{ type: 'diff', path: '/w/n.md', oldText: null, newText: 'x' }] })).diff?.made, true);
});

test('a thought in a line: its heading (written, its first; being written, its latest), else its first sentence; its body without it', () => {
	assert.equal(thoughtTitle('**读配置**\n先读\n**再看测试**\n…', false), '读配置');
	assert.equal(thoughtTitle('**读配置**\n先读\n**再看测试**\n…', true), '再看测试');
	// A sentence ends at a mark with a space or the line's end after it: a line of Chinese is one (cut by its row).
	assert.equal(thoughtTitle('Read the config. Then run', false), 'Read the config');
	assert.equal(thoughtTitle('用户想让我看看一个链接：https://linux.do/t/1', false), '用户想让我看看一个链接：https://linux.do/t/1');
	assert.equal(thoughtTitle('', false), null);
	assert.equal(thoughtBodyWithoutTitle('**读配置**\n先读一遍', '读配置'), '先读一遍');
});

test('rows: reads, searches and pages in a row one 「查看」 row, commands one row (two or more); a thought or words between end a run; an answered leave said on its call, not a row', () => {
	const items: ConversationItem[] = [
		tool({ id: 'r1', toolKind: 'read' }),
		tool({ id: 's1', toolKind: 'search' }),
		tool({ id: 'f1', toolKind: 'fetch', rawInput: { url: 'https://a.b' } }),
		{ kind: 'thought', id: 't', text: '想' },
		tool({ id: 'c1', toolKind: 'execute', rawInput: { command: 'ls' } }),
		tool({ id: 'c2', toolKind: 'execute', rawInput: { command: 'pwd' } }),
		asked('c2', 'y'),
		{ kind: 'message', id: 'm', text: '说' },
		tool({ id: 'r2', toolKind: 'read' }),
	];
	const steps = activitySteps(items);
	assert.equal(steps.find((step) => step.key === 'c2')?.tool?.approval?.decision, 'allowOnce');
	const rows = groupActivitySteps(steps).map((row) => (row.type === 'group' ? `${row.kind}:${row.steps.map((step) => step.key).join(',')}` : row.key));
	assert.deepEqual(rows, ['explore:r1,s1,f1', 't', 'command:c1,c2', 'm', 'r2']);
	assert.deepEqual(disclosureKeysFor(groupActivitySteps(steps), 's1'), ['group:r1', 's1']);
});

test('what a turn did: its steps, failures and whether a later step redid them, interruptions', () => {
	const items: ConversationItem[] = [
		tool({ id: 'a', toolKind: 'fetch', status: 'failed', rawInput: { url: 'https://x.y/1' } }),
		tool({ id: 'b', toolKind: 'fetch', status: 'completed', rawInput: { url: 'https://x.y/1' } }),
		tool({ id: 'c', toolKind: 'fetch', status: 'failed', rawInput: { url: 'https://x.y/2' } }),
		tool({ id: 'd', toolKind: 'execute', status: 'interrupted', rawInput: { command: 'sleep 9' } }),
		{ kind: 'thought', id: 't', text: '想' },
	];
	const summary = summarizeActivity(activitySteps(items));
	assert.equal(summary.steps, 4);
	assert.equal(summary.failed, 2);
	assert.equal(summary.unrecovered, 1);
	assert.equal(summary.interrupted, 1);
	assert.equal(summary.firstUnrecoveredKey, 'c');
	assert.deepEqual([...summary.recoveredKeys], ['a']);
});

test('a thought said twice in a row (Codex’s summary parts, the same heading twice): shown once, in its row, its window and its body; what was sent kept', () => {
	// As Codex sent it (2026-12-03): each part a blank line and its bold heading; two parts the same.
	const sent = '\n\n**Waiting for logs**\n\n**Waiting for logs**';
	const shown = thoughtShown(sent);
	assert.equal(shown, '\n\n**Waiting for logs**');
	const title = thoughtTitle(shown, false);
	assert.equal(title, 'Waiting for logs');
	// Its row says the heading; its body has nothing more to say (no second 「Waiting for logs」 under it).
	assert.equal(thoughtBodyWithoutTitle(shown, title).trim(), '');
	// A part with words under it, said twice; parts that differ, each kept; a heading said again later (not right after), kept.
	assert.equal(thoughtShown('**A**\n\n先读\n\n先读\n\n**B**'), '**A**\n\n先读\n\n**B**');
	assert.equal(thoughtShown('**A**\n\n**B**\n\n**A**'), '**A**\n\n**B**\n\n**A**');
	// Inside a fence, a line said twice is the code's own.
	const fenced = '```\nx = 1\n\nx = 1\n```';
	assert.equal(thoughtShown(fenced), fenced);
	assert.equal(thoughtShown('一段'), '一段');
	// Found as shown (⌘F counts it once).
	assert.equal(findableText({ kind: 'thought', id: 't', text: sent }).match(/Waiting for logs/gu)?.length, 1);
});

test('a run of commands says 「全部通过」 only once every one passed and it is over; not with one running or waiting, nor while it may still be joined; its failures always', () => {
	const passed: StepStatus[] = ['succeeded', 'succeeded', 'succeeded'];
	assert.equal(commandsVerdict(passed, false), 'passed');
	// The last row of the stretch being written (its foot turning, a command may join it): not yet.
	assert.equal(commandsVerdict(passed, true), null);
	// One still running (an ssh going on), one waiting on the author: never 全部通过, whatever its place.
	for (const status of ['running', 'pending', 'awaiting', 'cancelled'] as StepStatus[]) {
		assert.equal(commandsVerdict(['succeeded', 'succeeded', status], false), null, status);
		assert.equal(commandsVerdict(['succeeded', 'succeeded', status], true), null, status);
	}
	assert.deepEqual(commandsVerdict(['succeeded', 'failed', 'running'], true), { failed: 1 });
	// The group's ring agrees: running while one runs.
	assert.equal(combineStatuses(['succeeded', 'succeeded', 'running']), 'running');
});
