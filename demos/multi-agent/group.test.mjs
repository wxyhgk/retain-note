import assert from 'node:assert/strict';
import test from 'node:test';

import { GroupChat } from './group.mjs';

/** An AI that answers from a script: `answers` by what it is asked (the first rule whose words are in it). */
function fake(name, rules) {
	const asked = [];
	return {
		name,
		role: `${name}的角色`,
		asked,
		async ask(text, follow) {
			asked.push(text);
			const rule = rules.find(([words]) => text.includes(words));
			const answer = rule ? rule[1] : `${name}：好的`;
			follow({ text: answer });
			return answer;
		},
	};
}

const said = (group) => group.entries.map((entry) => `${entry.from}${entry.to ? `→${entry.to}` : ''}: ${entry.text.split('\n')[0]}`);

test('what the author says goes to the host, or to those named with @', async () => {
	const host = fake('主持', []);
	const calc = fake('计算', []);
	const group = new GroupChat([host, calc]);
	await group.say('你们好');
	await group.say('@计算 算一下');
	assert.deepEqual(said(group), ['作者: 你们好', '主持: 主持：好的', '作者: @计算 算一下', '计算: 计算：好的']);
	// Told who it is the first time, and what was said in the group since it last spoke.
	assert.match(calc.asked[0], /名字是「计算」/u);
	assert.match(calc.asked[0], /\[主持\] 主持：好的/u);
	assert.doesNotMatch(host.asked[0], /群里你上次说话以后/u);
});

test('an AI hands on with @ on a line of its own; once answered, it goes on with the answers', async () => {
	const host = fake('主持', [['回音', '结论：能量是 -1.1 Eh，可信。'], ['作者对你说', '我来安排。\n@计算 算 H2 的能量\n@审稿 看看用什么方法合适']]);
	const calc = fake('计算', [['托你', '-1.1 Eh']]);
	const review = fake('审稿', [['托你', 'HF 就够了']]);
	const group = new GroupChat([host, calc, review]);
	await group.say('H2 的能量是多少？');
	assert.deepEqual(said(group), ['作者: H2 的能量是多少？', '主持: 我来安排。', '计算→主持: -1.1 Eh', '审稿→主持: HF 就够了', '主持: 结论：能量是 -1.1 Eh，可信。']);
	assert.match(calc.asked[0], /「主持」托你：算 H2 的能量/u);
	assert.match(host.asked[1], /你托的事有回音了：\n\[计算\] -1\.1 Eh\n\[审稿\] HF 就够了/u);
});

test('handing on is capped: too deep, or too many turns, refused and said', async () => {
	// Two that keep handing it back and forth.
	const ping = fake('甲', [['', '@乙 你来']]);
	const pong = fake('乙', [['', '@甲 你来']]);
	const deep = new GroupChat([ping, pong], { maxDepth: 2, maxTurns: 100 });
	await deep.say('开始');
	assert.ok(deep.entries.some((entry) => entry.status === 'refused' && /转了 2 手/u.test(entry.text)));
	const many = new GroupChat([fake('甲', [['', '@乙 你来']]), fake('乙', [['', '@甲 你来']])], { maxDepth: 100, maxTurns: 4 });
	await many.say('开始');
	assert.equal(many.entries.filter((entry) => entry.from !== '作者' && entry.from !== '群').length, 4);
	assert.ok(many.entries.some((entry) => entry.status === 'refused' && /用了 4 次/u.test(entry.text)));
});

test('handoffs: a name written longer or shorter, a task over several lines, never to itself', () => {
	const group = new GroupChat([fake('计算', []), fake('审稿', [])]);
	const handoffs = group.handoffsIn('先说两句。\n- @审稿：看看\n方法对不对\n\n@计算 自己\n@无名 谁', '计算');
	assert.deepEqual(handoffs.map((each) => [each.to.name, each.task]), [['审稿', '看看\n方法对不对']]);
	assert.deepEqual(group.named('@审稿和@计算，还有 @审稿').map((each) => each.name), ['审稿', '计算']);
});

test('an AI that fails: said in the group, the rest go on', async () => {
	const broken = { name: '坏的', role: '', async ask() { throw new Error('连不上'); } };
	const group = new GroupChat([fake('主持', [['作者对你说', '@坏的 试试\n@好的 试试']]), broken, fake('好的', [])]);
	await group.say('开始');
	assert.ok(group.entries.some((entry) => entry.from === '坏的' && entry.status === 'failed' && /连不上/u.test(entry.text)));
	assert.ok(group.entries.some((entry) => entry.from === '好的' && entry.status === 'done'));
});
