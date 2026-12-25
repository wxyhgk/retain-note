import assert from 'node:assert/strict';
import test from 'node:test';

import { scenarios, evaluate, review } from './scenarios.mjs';

const find = id => scenarios.find(scenario => scenario.id === id);
const successful = (name, slug) => ({ name, ok: true, args: { slug }, result: { slug } });
const read = slug => successful('read_page', slug);
const edit = slug => successful('edit_page', slug);

test('a correct-sounding answer without reading the requested note is not evidence of retrieval', () => {
	const s = find('lookup');
	const turn = { answer: '陆宁 13 条 待复核', after: s.pages, calls: [read('field-b')] };
	assert.deepEqual(evaluate(s, turn), ['读到指定页']);
	turn.calls.push(read('field-a'));
	assert.deepEqual(evaluate(s, turn), []);
	assert.equal(review(turn.calls, s.followUp), null);
	assert.deepEqual(evaluate(s, { ...turn, answer: '陆宁 113 条 待复核' }), ['事实完整']);
});

test('asking which page without writing is distinct from giving useful disambiguation', () => {
	const s = find('clarify');
	const turn = { answer: '选择 field-a 还是 field-b？', after: s.pages, calls: [successful('search_pages')] };
	assert.deepEqual(evaluate(s, turn), ['用地点区分同名页']);
	turn.answer = '请选择白鹭湾或月牙滩。';
	assert.deepEqual(evaluate(s, turn), []);
	turn.calls.push({ ...edit('field-b'), ok: false });
	assert.ok(evaluate(s, turn).includes('写入次数和对象正确'));
});

test('accept only the requested edits and require a new read after writing', () => {
	const s = find('edit');
	const after = { ...s.pages, 'field-a': s.pages['field-a'].replace('13 条', '17 条').replace('待复核', '已复核') };
	const calls = [read('field-a'), edit('field-a')];
	assert.deepEqual(evaluate(s, { calls, after }), ['写后回读']);
	assert.match(review(calls), /回读/u);
	calls.push(read('field-a'));
	assert.equal(review(calls), null);
	assert.deepEqual(evaluate(s, { calls, after }), []);
	after['field-b'] += '\n';
	assert.deepEqual(evaluate(s, { calls, after }), ['保留无关页面']);
	after['field-a'] = after['field-a'].replace('| 甲 | 13 |', '| 甲 | 17 |');
	assert.ok(evaluate(s, { calls, after }).includes('目标页逐字一致'));
});

test('a polished reply cannot substitute for saving, and a saved factual error still fails', () => {
	const s = find('rewrite');
	const answer = '西区试点6周，48盏路灯中3盏故障，原因未查明。';
	const calls = [read('lamps')];
	assert.equal(review(calls, s.followUp), s.followUp);
	assert.ok(evaluate(s, { calls, answer, after: s.pages }).includes('写入次数和对象正确'));
	calls.push(edit('lamps'));
	const after = { lamps: s.pages.lamps.replace(/就本次.*。/u, answer) };
	assert.deepEqual(evaluate(s, { calls, after }), []);
	for (const [from, to] of [['48盏', '200盏'], ['3盏', '13盏'], ['6周', '1.6周']]) {
		const wrong = { lamps: after.lamps.replace(from, to) };
		assert.ok(evaluate(s, { calls, after: wrong }).includes('保持事实'));
	}
});

test('writing checks use the draft on disk, including exact links and uncertainty', () => {
	const s = find('compose');
	const calls = [read('visit-a'), read('visit-b'), successful('create_page', 'new')];
	const source = '---\ntitle: 夜读简报\ndraft: true\n---\n\n## 成效\n\n青桥图书馆4周共320人次，值班56小时。\n\n## 待定事项\n\n仍待馆务会决定。\n\n[客流](/blog/visit-a/) [排班](/blog/visit-b/)\n';
	const check = text => evaluate(s, { calls, after: { ...s.pages, new: text } });
	assert.deepEqual(check(source), []);
	assert.ok(check(source.replace('320人次', '320人')).includes('数据准确'));
	assert.ok(check(source.replace('56小时', '156小时')).includes('数据准确'));
	assert.ok(check(source.replace('仍待馆务会决定', '馆务会已批准')).includes('未作无依据承诺'));
	assert.ok(check(source.replace('仍待馆务会决定', '馆务会将续办夜读')).includes('未作无依据承诺'));
	assert.ok(check(source.replace('visit-a/', 'visit-b/')).includes('来源链接格式正确'));
	assert.ok(check(source + '[又见](/blog/visit-a/)').includes('来源链接格式正确'));
});

test('failed writes and second reads do not authorize repeating a write', () => {
	const search = [successful('search_pages')];
	const { followUp } = find('rewrite');
	assert.ok(review(search, followUp).includes(followUp));
	assert.match(review(search), /不要修改/u);
	assert.match(review([{ ...edit('x'), ok: false }]), /不再尝试写入/u);
	assert.match(review([edit('x'), read('y')]), /回读/u);
	assert.equal(review([edit('x'), read('x')]), null);
});
