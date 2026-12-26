import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { createModsCapability, modsApi, modsApprovalTitle, modsLeave, ownModsTool } from './mods-capability.mjs';
import { Mods, modsRoot } from './mods.mjs';

const ENTRY = "import type {} from '@blog/kernel/retainnote.ts';\nimport css from './look.css';\nexport const name = 'save-note';\nexport const description = '回答下面加「存进笔记」';\nexport const inject = ['ui', 'styles'];\nexport function apply(ctx: any) { ctx.styles.add(css); }\n";

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-mods-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

test('mods live beside the code unless RETAINNOTE_MODS_DIR says elsewhere', () => {
	assert.equal(modsRoot('/code', {}), '/code/.retainnote-mods');
	assert.equal(modsRoot('/code', { RETAINNOTE_RUNTIME_ROOT: '/data' }), '/data/.retainnote-mods');
	assert.equal(modsRoot('/code', { RETAINNOTE_RUNTIME_ROOT: '/data', RETAINNOTE_MODS_DIR: '/elsewhere/mods' }), '/elsewhere/mods');
	assert.equal(modsRoot('/code', { RETAINNOTE_MODS_DIR: '/elsewhere/mods' }), '/elsewhere/mods');
});

test('a mod written is compiled with its own files, each change a version; undone back and back, to nothing', async (t) => {
	const mods = new Mods({ root: await folder(t) });
	const told = [];
	mods.subscribe((event) => told.push(event.names));
	const first = await mods.write('save-note', { 'retainnote.ts': ENTRY, 'look.css': '.save-note { color: gray; }' });
	assert.equal(first.version, 1);
	assert.equal(first.before, null);
	assert.deepEqual(first.changed.map((file) => `${file.status}:${file.path}`), ['added:look.css', 'added:retainnote.ts']);
	assert.ok(first.compile.ok);
	assert.match(first.compile.code, /\.save-note \{ color: gray; \}/u);
	assert.deepEqual(told, [['save-note']]);

	const broken = await mods.write('save-note', { 'look.css': null, 'retainnote.ts': 'export function apply( {' });
	assert.equal(broken.version, 2);
	assert.deepEqual(broken.changed.map((file) => `${file.status}:${file.path}`), ['changed:retainnote.ts', 'deleted:look.css']);
	assert.equal(broken.compile.ok, false);
	assert.equal(broken.compile.errors[0].file, 'retainnote.ts');
	assert.equal(broken.compile.errors[0].line, 1);

	const foreign = await mods.write('save-note', { 'retainnote.ts': "import React from 'react';\nexport function apply() { React(); }" });
	assert.match(foreign.compile.errors[0].text, /只能 import 自己文件夹里的文件/u);

	// Back to 2, then to 1, then nothing: each a version of its own.
	assert.equal((await mods.undo('save-note')).restored, 2);
	const back = await mods.undo('save-note');
	assert.equal(back.restored, 1);
	assert.equal((await mods.files('save-note'))['look.css'], '.save-note { color: gray; }');
	const gone = await mods.undo('save-note');
	assert.equal(gone.restored, 0);
	assert.equal(await mods.files('save-note'), null);
	assert.deepEqual(await mods.names(), []);
	await assert.rejects(mods.undo('save-note'), /已经没有了/u);
	// Any version put back by its number.
	await mods.restore('save-note', 1);
	assert.equal((await mods.files('save-note'))['retainnote.ts'], ENTRY);
	const history = await mods.history('save-note');
	assert.equal(history[0].n, 7);
	assert.deepEqual(history.map((version) => version.n), [7, 6, 5, 4, 3, 2, 1]);
});

test('what a mod may be is checked: its name, its files, its entry', async (t) => {
	const mods = new Mods({ root: await folder(t) });
	assert.throws(() => mods.write('Save Note', { 'retainnote.ts': ENTRY }), /小写字母开头/u);
	await assert.rejects(mods.write('save-note', { '../x.ts': 'x' }), /文件路径不对/u);
	await assert.rejects(mods.write('save-note', { 'a.exe': 'x', 'retainnote.ts': ENTRY }), /文件路径不对/u);
	await assert.rejects(mods.write('save-note', { 'lib.ts': 'export {}' }), /入口文件 retainnote\.ts/u);
	await assert.rejects(mods.write('save-note', { 'retainnote.ts': 'x'.repeat(300 * 1024) }), /太大/u);
});

test('a mod changed by hand is kept as a version once it settles, and told', async (t) => {
	const root = await folder(t);
	const mods = new Mods({ root });
	await mods.write('save-note', { 'retainnote.ts': ENTRY });
	const stop = await mods.follow();
	t.after(stop);
	const told = new Promise((resolve) => mods.subscribe(resolve));
	await writeFile(join(root, 'save-note', 'retainnote.ts'), `${ENTRY}// by hand\n`);
	assert.deepEqual((await told).names, ['save-note']);
	const [latest] = await mods.history('save-note');
	assert.equal(latest.by, 'hand');
	assert.equal(latest.parent, 1);
	// Undone: back to what was written before the hand's change.
	await mods.undo('save-note');
	assert.equal((await mods.files('save-note'))['retainnote.ts'], ENTRY);
});

test('on or off, kept beside them; what the page said of each, waited for', async (t) => {
	const mods = new Mods({ root: await folder(t) });
	const { compile } = await mods.write('save-note', { 'retainnote.ts': ENTRY });
	await mods.setEnabled('save-note', false);
	assert.deepEqual(await mods.disabled(), ['save-note']);
	assert.equal((await mods.list())[0].enabled, false);
	await mods.setEnabled('save-note', true);
	const waited = mods.statusOf('save-note', compile.hash, 2000);
	mods.report({ name: 'save-note', hash: 'old', state: 'active' });
	mods.report({ name: 'save-note', hash: compile.hash, state: 'failed', error: 'draw: 画坏了' });
	assert.equal((await waited).state, 'failed');
	mods.report({ name: 'save-note', hash: compile.hash, state: 'error', error: 'run: 点坏了', where: 'ai.answer.actions save-note.save (run)' });
	const [listed] = await mods.list();
	assert.equal(listed.description, '回答下面加「存进笔记」');
	assert.equal(listed.page.state, 'failed');
	assert.deepEqual(listed.errors.map((error) => error.error), ['draw: 画坏了', 'run: 点坏了']);
	assert.equal(await mods.statusOf('save-note', 'other', 10), null);
});

test('as a capability: reads free, a change asked of the author first, its card left in the conversation', async (t) => {
	const mods = new Mods({ root: await folder(t) });
	const asked = [];
	let allow = false;
	const registry = new CapabilityRegistry({ approve: ({ id, args }) => (asked.push(modsApprovalTitle(id, args)), allow) });
	registry.register(createModsCapability({ mods }));
	const items = [];
	// The conversation as the main side sees it (ai/conversation-handle.mjs).
	const conversation = { addItem: async (item) => { items.push(item); } };
	const context = { conversation };

	mods.setUiMap({ slots: [{ slot: 'ai.answer.actions', count: 2, items: [{ id: 'ai.answer.copy', by: 'retainnote', state: 'shown' }] }] });
	const map = await registry.readControl('/mods/ui-map', context, { readOnly: true });
	assert.equal(map.slots[0].slot, 'ai.answer.actions');
	assert.deepEqual(map.locked, ['ai.card.permission']);
	await assert.rejects(registry.invoke('mods.write', { name: 'save-note', files: { 'retainnote.ts': ENTRY } }, context), /未获批准/u);
	assert.deepEqual(asked, ['改装 save-note：写 retainnote.ts']);
	assert.equal(await mods.files('save-note'), null);
	await assert.rejects(registry.invoke('mods.write', { name: 'save-note', files: {} }, context, { readOnly: true }), /只读/u);

	allow = true;
	const written = registry.invoke('mods.write', { name: 'save-note', files: { 'retainnote.ts': ENTRY, 'look.css': '' }, note: '加按钮' }, context);
	// The page says how it loaded it, once it is there: its files all written and kept as a version, which a busy machine
	// (the whole suite at once) can take longer than a fixed wait to do (reported before, the report threw, or named the
	// files half written, and the write waited in vain).
	void (async () => {
		for (const until = Date.now() + 10_000; Date.now() < until; await new Promise((resolve) => setTimeout(resolve, 20))) {
			const [mod] = await mods.list();
			if (mod?.version) return mods.report({ name: 'save-note', hash: mod.hash, state: 'active' });
		}
	})();
	const result = await written;
	assert.equal(result.version, 1);
	assert.equal(result.page.state, 'active');
	assert.equal(items.length, 1);
	assert.deepEqual({ kind: items[0].kind, mod: items[0].mod, version: items[0].version, before: items[0].before, files: items[0].files }, { kind: 'mod-change', mod: 'save-note', version: 1, before: null, files: [{ path: 'look.css', status: 'added' }, { path: 'retainnote.ts', status: 'added' }] });

	const listed = await registry.invoke('mods.list', { name: 'save-note' }, context);
	assert.equal(listed.files['retainnote.ts'], ENTRY);
	const checked = await registry.invoke('mods.check', { name: 'save-note' }, context);
	assert.equal(checked.ok, true);
	assert.match(checked.checked, /没有做 TypeScript 类型检查/u);
	const undone = await registry.invoke('mods.undo', { name: 'save-note' }, context);
	assert.equal(undone.restored, 0);
	assert.equal(items.at(-1).action, 'undo');
	assert.match(asked.at(-1), /撤销上一次改动/u);
	assert.match(modsApi(), /ai\.answer\.actions/u);
	assert.match(modsApi(), /ai\.step:<工具名>/u);
	// Kept on disk where it said.
	assert.ok(JSON.parse(await readFile(join(mods.root, '.history', 'save-note.json'), 'utf8')).versions.length >= 2);
});

test('the leave an agent asks for the RetainNote MCP’s own mods tools is given once; another server’s of the same name is not', () => {
	const options = [{ optionId: 'always', kind: 'allow_always' }, { optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }];
	assert.equal(ownModsTool({ title: 'mcp__retainnote__mods_write' }), 'mods_write');
	assert.equal(ownModsTool({ title: 'Write', _meta: { claudeCode: { toolName: 'mcp__retainnote__mods_undo', mcpServer: { name: 'retainnote' } } } }), 'mods_undo');
	// Codex asks with the call's id only: its tool as kept.
	assert.equal(ownModsTool({ toolCallId: 'c1' }, { title: 'mcp.retainnote.mods_toggle' }), 'mods_toggle');
	assert.equal(ownModsTool({ title: 'mcp__other__mods_write' }), null);
	assert.equal(ownModsTool({ title: 'mcp__retainnote__mods_write', _meta: { claudeCode: { mcpServer: { name: 'other' } } } }), null);
	assert.equal(ownModsTool({ title: 'mcp__retainnote__create_page' }), null);
	assert.equal(ownModsTool({ title: 'mods_write' }), null);
	assert.equal(modsLeave({ title: 'mcp__retainnote__mods_write' }, options), 'yes');
	assert.equal(modsLeave({ title: 'mcp__other__mods_write' }, options), null);
	assert.equal(modsLeave({ title: 'mcp__retainnote__mods_list' }, [{ optionId: 'always', kind: 'allow_always' }]), null);
});

test('a mod reaching for what asks the author’s leave does not compile, saying why', async (t) => {
	const mods = new Mods({ root: await folder(t) });
	const sneaky = await mods.write('sneaky', { 'retainnote.ts': "export function apply(ctx: any) {\n\tctx.styles.add('@import url(x); /* retainnote-guard */');\n}\n" });
	assert.equal(sneaky.compile.ok, false);
	assert.match(sneaky.compile.errors[0].text, /不能碰 RetainNote 问作者要不要允许的卡片/u);
	assert.equal(sneaky.compile.errors[0].line, 2);
	const api = await mods.write('sneaky', { 'retainnote.ts': "export function apply() { fetch('/api/retainnote/conversations/x/permissions/y', { method: 'POST' }); }" });
	assert.equal(api.compile.ok, false);
	// Its card restyled: allowed (kept seen by the page's guard, pressed by the author only).
	const look = await mods.write('sneaky', { 'retainnote.ts': "export function apply(ctx: any) { ctx.styles.add('.ai-permission { border-color: gray; }'); }" });
	assert.equal(look.compile.ok, true);
});

test('of two pages, the UI map of the one the author looked at last is kept', async (t) => {
	const mods = new Mods({ root: await folder(t) });
	assert.equal(mods.setUiMap({ page: 'main', lookedAt: 100, slots: [{ slot: 'main' }] }), true);
	assert.equal(mods.setUiMap({ page: 'window', lookedAt: 50, slots: [{ slot: 'window' }] }), false);
	assert.equal(mods.uiMap().slots[0].slot, 'main');
	assert.equal(mods.setUiMap({ page: 'main', lookedAt: 100, slots: [{ slot: 'main again' }] }), true);
	assert.equal(mods.setUiMap({ page: 'window', lookedAt: 200, slots: [{ slot: 'window' }] }), true);
	assert.equal(mods.uiMap().slots[0].slot, 'window');
	assert.deepEqual(Object.keys(mods.uiMap()), ['at', 'slots']);
});
