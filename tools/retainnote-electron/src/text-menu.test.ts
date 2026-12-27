import assert from 'node:assert/strict';
import test from 'node:test';

import { textMenu, type TextMenuActions } from './text-menu.ts';

const flags = { canUndo: false, canRedo: false, canCut: true, canCopy: true, canPaste: true, canDelete: true, canSelectAll: true, canEditRichly: true };
const nothing = { x: 3, y: 4, isEditable: false, selectionText: '', linkURL: '', mediaType: 'none' as const, hasImageContents: false, misspelledWord: '', dictionarySuggestions: [], editFlags: flags };
const did: unknown[][] = [];
const act: TextMenuActions = { replace: (word) => did.push(['replace', word]), learn: (word) => did.push(['learn', word]), copyImage: (x, y) => did.push(['image', x, y]), copyText: (text) => did.push(['text', text]), open: (url) => did.push(['open', url]) };
const labels = (asked: Partial<typeof nothing> | object) => textMenu({ ...nothing, ...asked }, act).map((item) => item.label ?? item.type);

test('nothing under the pointer: no menu', () => assert.deepEqual(labels({}), []));

test('words chosen are copied; an input has cut, copy, paste', () => {
	assert.deepEqual(labels({ selectionText: '能量' }), ['拷贝']);
	assert.deepEqual(labels({ isEditable: true }), ['剪切', '拷贝', '粘贴', '粘贴为纯文本', 'separator', '全选']);
});

test('a word misspelled: what it may be, first', () => {
	const items = textMenu({ ...nothing, isEditable: true, misspelledWord: 'enrgy', dictionarySuggestions: ['energy'] }, act);
	assert.deepEqual(items.slice(0, 3).map((item) => item.label ?? item.type), ['energy', '加入词典', 'separator']);
	(items[0]!.click as () => void)();
	(items[1]!.click as () => void)();
	assert.deepEqual(did.splice(0), [['replace', 'energy'], ['learn', 'enrgy']]);
});

test('a link of the web and a picture; no other kind of address is opened', () => {
	assert.deepEqual(labels({ linkURL: 'https://example.com/a' }), ['在浏览器中打开', '复制链接地址']);
	assert.deepEqual(labels({ linkURL: 'file:///etc/passwd' }), []);
	assert.deepEqual(labels({ linkURL: 'javascript:alert(1)' }), []);
	assert.deepEqual(labels({ mediaType: 'image', hasImageContents: true }), ['复制图片']);
});
