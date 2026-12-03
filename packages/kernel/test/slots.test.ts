import assert from 'node:assert/strict';
import test from 'node:test';

import { applyPlugins, Context, syncPlugins } from '../index.mjs';
import { ADDED_ORDER, isBuiltinId, SLOTS, Ui } from '../slots.ts';

async function kernel() {
	const ctx = new Context();
	await ctx.plugin(Ui);
	return ctx as any;
}

const ANSWER = [{ id: 'ai.answer.insert' }, { id: 'ai.answer.copy' }, { id: 'ai.answer.fork' }];
const ids = (ui: Ui, props = {}) => ui.resolve('ai.answer.actions', ANSWER, props).map((item) => `${item.kind}:${item.id}`);

test('the slots there are name the RetainNote’s own items, a step’s by its tool', () => {
	assert.ok(SLOTS.some((slot) => slot.name === 'ai.answer.actions' && slot.builtins.some((builtin) => builtin.id === 'ai.answer.copy')));
	assert.ok(SLOTS.some((slot) => slot.name === 'ai.panel.menu' && slot.menu));
	assert.ok(isBuiltinId('ai.answer.copy'));
	assert.ok(isBuiltinId('ai.step:mods_write'));
	assert.ok(isBuiltinId('ai.card.permission'));
	assert.ok(SLOTS.some((slot) => slot.name === 'ai.welcome.cards' && slot.cards));
	for (const name of ['ai.user.actions', 'ai.panel.header', 'ai.card']) assert.ok(SLOTS.some((slot) => slot.name === name), name);
	assert.ok(!isBuiltinId('save-note.save'));
});

test('items added, replaced and hidden come and go with their plugin, in order', async () => {
	const ctx = await kernel();
	let heard = 0;
	ctx.ui.watch(() => heard++);
	assert.deepEqual(ids(ctx.ui), ['builtin:ai.answer.insert', 'builtin:ai.answer.copy', 'builtin:ai.answer.fork']);
	const loaded = new Map();
	const mod = { inject: ['ui'], apply(c: any) {
		c.ui.add('ai.answer.actions', { id: 'save-note.save', label: '存进笔记', run() {} });
		c.ui.add('ai.answer.actions', { id: 'save-note.first', label: '先', order: 5, run() {} });
		c.ui.add('ai.answer.actions', { id: 'save-note.long', label: '长的', when: (props: any) => props.text.length > 3, run() {} });
		c.ui.hide('ai.answer.fork');
		c.ui.replace('ai.answer.copy', { label: '拷贝', run() {} });
		c.ui.text('复制', '拷贝');
	} };
	const { problems } = await syncPlugins(ctx, loaded, [{ id: 'save-note', module: mod }]);
	assert.deepEqual(problems, []);
	assert.ok(heard >= 6);
	assert.deepEqual(ids(ctx.ui, { text: '短' }), ['added:save-note.first', 'builtin:ai.answer.insert', 'replaced:ai.answer.copy', 'added:save-note.save']);
	assert.deepEqual(ids(ctx.ui, { text: '很长的回答' }), ['added:save-note.first', 'builtin:ai.answer.insert', 'replaced:ai.answer.copy', 'added:save-note.save', 'added:save-note.long']);
	assert.equal(ctx.ui.resolve('ai.answer.actions', ANSWER, { text: '' }).find((item: any) => item.id === 'save-note.save')?.order, ADDED_ORDER);
	assert.equal(ctx.ui.words().get('复制'), '拷贝');
	assert.equal(ctx.ui.hiddenBy('ai.answer.fork')?.kind, 'hide');
	// Taken out: all of it undone, the RetainNote's own as they were.
	await syncPlugins(ctx, loaded, []);
	assert.deepEqual(ids(ctx.ui), ['builtin:ai.answer.insert', 'builtin:ai.answer.copy', 'builtin:ai.answer.fork']);
	assert.equal(ctx.ui.words().size, 0);
});

test('what is wrong is refused at once, saying why', async () => {
	const ctx = await kernel();
	const tries: Array<[string, (c: any) => void, RegExp]> = [
		['slot', (c) => c.ui.add('ai.nowhere', { id: 'a.b', label: 'x' }), /没有叫 ai\.nowhere 的位置/u],
		['builtin id', (c) => c.ui.add('ai.answer.actions', { id: 'ai.answer.copy', label: 'x' }), /RetainNote 自己的/u],
		['no look', (c) => c.ui.add('ai.answer.actions', { id: 'a.b' }), /label/u],
		['menu draws', (c) => c.ui.add('ai.panel.menu', { id: 'a.b', label: 'x', draw() {} }), /菜单/u],
		['step added', (c) => c.ui.add('ai.step', { id: 'a.b', label: 'x' }), /replace/u],
		['card added', (c) => c.ui.add('ai.card', { id: 'a.b', label: 'x' }), /replace/u],
		['leave replaced', (c) => c.ui.replace('ai.card.permission', { draw() {} }), /锁着/u],
		['leave hidden', (c) => c.ui.hide('ai.card.permission'), /锁着/u],
		['unknown own id', (c) => c.ui.hide('ai.answer.nothing'), /没有 id 是 ai\.answer\.nothing/u],
	];
	for (const [what, apply, said] of tries) {
		const [result] = await applyPlugins(ctx, [{ id: what, module: { inject: ['ui'], apply } }]);
		assert.equal(result.state, 'failed', what);
		assert.match(String(result.error), said, what);
	}
	const [twice] = await applyPlugins(ctx, [{ id: 'twice', module: { inject: ['ui'], apply(c: any) {
		c.ui.add('ai.answer.actions', { id: 'twice.a', label: 'x' });
		c.ui.add('ai.answer.actions', { id: 'twice.a', label: 'y' });
	} } }]);
	assert.equal(twice.state, 'failed');
	assert.match(String(twice.error), /已经有 id 是 twice\.a/u);
});

test('a step is replaced by its tool’s name; one that fails is told to the RetainNote', async () => {
	const ctx = await kernel();
	const told: any[] = [];
	ctx.ui.state.failure = (failure: any) => told.push(failure);
	await applyPlugins(ctx, [{ id: 'steps', module: { inject: ['ui'], apply(c: any) {
		c.ui.replace('ai.step:mods_write', { draw(el: any) { el.textContent = '改装'; } });
		c.ui.add('ai.answer.actions', { id: 'steps.bad', label: 'x', when() { throw new Error('when 坏了'); } });
	} } }]);
	const [step] = ctx.ui.resolve('ai.step', [{ id: 'ai.step:mods_write' }]);
	assert.equal(step.kind, 'replaced');
	assert.deepEqual(ctx.ui.resolve('ai.step', [{ id: 'ai.step:Read' }]).map((item: any) => item.kind), ['builtin']);
	assert.deepEqual(ids(ctx.ui), ['builtin:ai.answer.insert', 'builtin:ai.answer.copy', 'builtin:ai.answer.fork']);
	assert.equal(told.length, 1);
	assert.equal(told[0].id, 'steps.bad');
	assert.match(String(told[0].error), /when 坏了/u);
});
