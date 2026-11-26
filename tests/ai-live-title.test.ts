import assert from 'node:assert/strict';
import test from 'node:test';

import type { ConversationItem } from '../packages/agent-protocol/conversation.ts';
import { LIVE_DETAIL_MAX, oneLine, reasoningHeading, thoughtLine, toolDetail } from '../src/retainnote/ai/panel/live-title.ts';
import { createPacedTextState, TEXT_RENDER_IMMEDIATE, transitionPacedText, type PacedTextEvent, type PacedTextState } from '../src/retainnote/ai/panel/paced-text.ts';
import { doneLabel, goingLabel } from '../src/retainnote/ai/panel/work-label.ts';

const tool = (id: string, toolKind: string, rawInput: unknown = {}, extra: Record<string, unknown> = {}) =>
	({ kind: 'tool', id, title: id, toolKind, status: 'completed', content: [], locations: [], rawInput, output: '', exitCode: null, ...extra }) as unknown as ConversationItem;
const thought = (text: string) => ({ kind: 'thought', id: 't', text }) as ConversationItem;

test('a thought’s heading, as opencode finds it: the latest of #, <h2> and a line all bold; marks, code and links left out', () => {
	assert.equal(reasoningHeading('## 先读配置\n读一下。\n\n**再跑 `npm test`**\n跑。'), '再跑 npm test');
	assert.equal(reasoningHeading('<h3>看 [日志](x.log)</h3>'), '看 日志');
	assert.equal(reasoningHeading('标题\n===\n正文'), '标题');
	assert.equal(reasoningHeading('只是想一想，没有标题'), undefined);
});

test('what a thought is about while it is written: its latest heading or whole first line, whichever comes later; written, its heading or first line', () => {
	// The paragraph being written is not said until its first line is whole.
	assert.equal(thoughtLine('先看看要做什么。\n要读文件。\n\n再想想', true), '先看看要做什么。');
	assert.equal(thoughtLine('先看看要做什么。\n\n再想想怎么改\n还没', true), '再想想怎么改');
	// A heading after it wins; one before it does not.
	assert.equal(thoughtLine('第一段\n\n**看测试**\n测试挂了', true), '看测试');
	assert.equal(thoughtLine('**看测试**\n测试挂了\n\n改代码\n改', true), '改代码');
	assert.equal(thoughtLine('还在写第一行', true), '');
	// Written: its heading, else its first line.
	assert.equal(thoughtLine('第一行\n\n## 结论\n好', false), '结论');
	assert.equal(thoughtLine('第一行 **重要**\n第二行', false), '第一行 重要');
});

test('a line at most so long, cut at what is seen as a character (an emoji whole), its spaces one', () => {
	assert.equal(oneLine('a  b\n\nc'), 'a b c');
	const long = oneLine('字'.repeat(LIVE_DETAIL_MAX + 20));
	assert.equal([...long].length, LIVE_DETAIL_MAX);
	assert.ok(long.endsWith('…'));
	const emoji = oneLine('👍🏽'.repeat(LIVE_DETAIL_MAX + 1));
	assert.ok(emoji.endsWith('👍🏽…'));
});

test('what a tool call does, by the first of its arguments that says it (DeepSeek Harness’s order): a description before the command; a path within the folder', () => {
	assert.deepEqual(toolDetail({ command: 'cd /w && npm test', description: '跑测试' }), { key: 'description', text: '跑测试' });
	assert.deepEqual(toolDetail({ command: 'cd /w && npm test' }), { key: 'command', text: 'npm test' });
	assert.deepEqual(toolDetail({ file_path: '/w/a/b.ts' }, (path) => path.replace('/w/', '')), { key: 'file_path', text: 'a/b.ts' });
	assert.deepEqual(toolDetail({ questions: [{ question: '用哪个基组？' }] }), { key: 'questions', text: '用哪个基组？' });
	assert.equal(toolDetail({ timeout: 3 }), null);
	assert.equal(toolDetail(null), null);
});

test('a stretch done named by its most telling work first: files changed, then commands (counted), then reads; 思考 only when it did nothing else', () => {
	const edit = tool('e', 'edit', {}, { locations: [{ path: '/w/index.md' }] });
	assert.equal(doneLabel([tool('r1', 'read'), tool('r2', 'read'), tool('x', 'execute', { command: 'rm -rf /' }), thought('想'), edit]), '改了 index.md · 运行了 1 个命令 · 读了 2 个文件');
	assert.equal(doneLabel([tool('s', 'search'), tool('o', 'think'), tool('f', 'fetch')]), '1 个其他操作 · 搜索 1 次 · 查了 1 个网页');
	assert.equal(doneLabel([thought('想')]), '思考');
	assert.equal(doneLabel([thought('想'), { kind: 'plan', id: 'p', entries: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'pending' }] } as unknown as ConversationItem]), '计划 1/2');
	assert.equal(doneLabel([]), '过程');
});

test('a stretch going on: 正在思考 · what the thought is about; a command as run; a call by what it was asked', () => {
	assert.equal(goingLabel(thought('还没写完')), '正在思考…');
	assert.equal(goingLabel(thought('**读配置**\n读')), '正在思考 · 读配置');
	assert.equal(goingLabel(tool('x', 'execute', { command: ['sleep', '100'] })), '正在运行 sleep 100');
	assert.equal(goingLabel(tool('x', 'execute', { command: 'npm test', description: '跑测试' })), '正在运行 跑测试');
	assert.equal(goingLabel(tool('r', 'read', { path: '/w/a.md' }), (path) => path.replace('/w/', '')), '正在读 a.md');
});

const burst = 'word '.repeat(400);
const replay = (events: PacedTextEvent[], state: PacedTextState) => events.reduce(transitionPacedText, state);

test('an answer’s words as they stream: a little at once; a large piece in slices cut after a space or a mark, the step kept through new words (opencode’s)', () => {
	const state = createPacedTextState('Hello');
	assert.equal(transitionPacedText(state, { type: 'sync', text: 'Hello', live: true }), state);
	assert.deepEqual(transitionPacedText(state, { type: 'sync', text: 'Hello world', live: true }), { status: 'synced', shown: 'Hello world', attempts: 0 });
	const pacing = transitionPacedText(createPacedTextState(''), { type: 'sync', text: burst, live: true });
	assert.deepEqual(pacing, { status: 'pacing', shown: '', target: burst, attempt: 1 });
	const grown = transitionPacedText(pacing, { type: 'sync', text: `${burst}more `, live: true });
	assert.deepEqual(grown, { status: 'pacing', shown: '', target: `${burst}more `, attempt: 1 });
	const sliced = transitionPacedText(grown, { type: 'tick', attempt: 1 });
	assert.equal(sliced.status, 'pacing');
	assert.ok(sliced.shown.length <= 256 + 8 && sliced.shown.endsWith(' '));
	assert.equal(transitionPacedText(sliced, { type: 'tick', attempt: 1 }), sliced);
	const caught = replay(Array.from({ length: 20 }, (_, index) => ({ type: 'tick', attempt: index + 2 }) as const), sliced);
	assert.equal(caught.status, 'synced');
	assert.equal(caught.shown, `${burst}more `);
});

test('a slice of Chinese ends after its punctuation; the stream over, all of it at once', () => {
	const chinese = '这是一句话，'.repeat(200);
	const pacing = transitionPacedText(createPacedTextState(''), { type: 'sync', text: chinese, live: true });
	const sliced = transitionPacedText(pacing, { type: 'tick', attempt: 1 });
	assert.ok(sliced.status === 'pacing' && sliced.shown.endsWith('，'));
	assert.deepEqual(transitionPacedText(pacing, { type: 'sync', text: chinese, live: false }), { status: 'synced', shown: chinese, attempts: 1 });
	assert.equal(transitionPacedText(createPacedTextState(''), { type: 'sync', text: 'x'.repeat(TEXT_RENDER_IMMEDIATE), live: true }).status, 'synced');
});
