import assert from 'node:assert/strict';
import test from 'node:test';
import { checkNoteWrite } from './note-write-check.mjs';
import { needsNoteWorkflow, NOTE_WORKFLOW } from './note-workflow.mjs';
import { contextBlock } from './retainnote-agents.mjs';

const source = (title, body) => '---\ntitle: ' + title + '\n---\n\n' + body + '\n';
const before = source('路灯试点', '西区有 48 盏路灯。');
const after = source('路灯试点', '西区路灯 48 盏。');
const file = { path: 'lamp/index.md', status: 'changed' };

function run({ text = '请直接精简《路灯试点》的正文', answer = '已精简并保存。', context = {}, ended = 'done',
	files = [], snapshot = Promise.resolve({ from: 'old', to: 'new', files }),
	texts = async () => ({ before, after }), read = async () => ({ source: after }), present = true } = {}) {
	const turn = [{ id: 'u', kind: 'user', text, context, turn: { ended } }, { id: 'm', kind: 'message', text: answer }];
	const notices = [];
	const session = {
		changesListed: () => snapshot,
		item: id => present && turn.find(item => item.id === id),
		addItem(item, anchor) { notices.push({ ...item, anchor }); },
	};
	return checkNoteWrite(session, turn, { texts }, { read }).then(() => notices);
}

test('workflow reaches note requests on subsequent ACP turns and Pi messages without changing commands', () => {
	assert.equal(needsNoteWorkflow('改这段', { article: { slug: 'a' } }), true);
	assert.equal(needsNoteWorkflow('请总结', { mentions: [{ slug: 'b' }] }), true);
	assert.equal(needsNoteWorkflow('查一下《路灯试点》', {}), true);
	assert.equal(needsNoteWorkflow('你好', {}), false);
	assert.equal(needsNoteWorkflow('/compact', { article: { slug: 'a' } }), false);
	for (const part of ['message', 'all']) {
		const told = contextBlock({ rules: [NOTE_WORKFLOW] }, part);
		assert.match(told, /同名.*询问用户选哪一篇，不写入/u);
		assert.match(told, /read_page 回读/u);
		assert.match(told, /预览.*不写入/u);
	}
});

test('the final reply cannot stand in for a changed note, even when other files were written', async () => {
	for (const files of [[], [{ path: 'draft.md' }], [{ path: 'lamp/ai/index.md' }], [{ ...file, status: 'deleted' }]]) {
		const [warning] = await run({ files });
		assert.equal(warning.severity, 'warning');
		assert.equal(warning.anchor, 'm');
		assert.match(warning.title, /未检测到笔记写入/u);
	}
	assert.equal((await run({ answer: '西区路灯 48 盏。' })).length, 1);
	assert.equal((await run({ text: '根据《排班》和《客流》新建草稿《简报》', answer: '简报已创建。' })).length, 1);
});

test('only read back the target and compare to the snapshot, including the actual body', async () => {
	const reads = [];
	const context = { articleSlug: 'lamp' };
	const text = '请改写当前页正文';
	const read = async slug => { reads.push(slug); return { source: after }; };
	const other = { path: 'other/index.md', status: 'changed' };
	assert.deepEqual(await run({ files: [other, file], text, context, read }), []);
	assert.deepEqual(reads, ['lamp']);
	assert.match((await run({ files: [other], text, context }))[0].title, /未核实目标/u);
	assert.match((await run({ text, snapshot: Promise.resolve({ openSlug: 'lamp', files: [other] }) }))[0].title, /未核实目标/u);
	assert.match((await run({ text: '请修改 /blog/lamp/ 的正文', files: [other] }))[0].title, /未核实目标/u);
	assert.match((await run({ files: [file], text: '修改《别的文章》' }))[0].title, /未核实目标/u);
	assert.match((await run({ files: [file], read: async () => ({ source: before }) }))[0].title, /已发生变化/u);
	assert.match((await run({ files: [file], texts: async () => ({ before: after.replace('路灯试点', '旧标题'), after }) }))[0].title, /未核实目标/u);
});

test('creating a draft requires an added page, even if the source page changed', async () => {
	const text = '根据《数据》新建草稿《路灯试点》';
	assert.match((await run({ text, files: [file] }))[0].title, /未核实目标/u);
	assert.deepEqual(await run({ text, files: [{ ...file, status: 'added' }], texts: async () => ({ before: null, after }) }), []);
});

test('explicit previews, clarification, reported failures, slash commands and stopped turns stay quiet', async () => {
	for (const [text, answer] of [
		['修改《日志》，请先问我', '你要修改哪一篇？'],
		['只给建议，修改《日志》应该怎么做？', '可以加一段小结。'],
		['修改笔记', '原文有冲突，写入失败。'],
		['如何修改笔记？', '打开页面后直接编辑即可。'],
		['修改笔记', '未成功写入。'],
		['帮我修改代码', '已修改。'],
		['查找《日志》', '有两篇。'],
		['/goal 修改笔记', '已修改。'],
	]) assert.deepEqual(await run({ text, answer }), []);
	assert.deepEqual(await run({ ended: 'stopped' }), []);
	assert.deepEqual(await run({ present: false }), []);
});

test('unavailable snapshots and failed readbacks never imply success or a definite missing write', async () => {
	for (const options of [{ snapshot: Promise.resolve(null) }, { files: [file], read: async () => { throw Error('gone'); } },
		{ files: [file], texts: async () => ({ before, after: null }) }]) {
		assert.match((await run(options))[0].title, /无法核实/u);
	}
});
