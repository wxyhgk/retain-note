import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchorName, annotate, annotations, fileLocationMatches, findPassage, passageAt, saveAnnotations, sentAnnotations, stageAnnotations, type Anchor } from '../src/retainnote/ai/panel/annotations.ts';

const source: Anchor = { kind: 'answer', item: 'm1', text: '结论', passage: passageAt('前文结论。后文结论。', 7, '结论') };

test('locate the second identical quotation after an insertion, avoid guesses after a change', () => {
	const original = '前文结论。后文结论。';
	const at = findPassage(original, source.passage);
	assert.equal(at, 7);
	assert.equal(findPassage('新增一段文字\n' + original, source.passage), 14);
	assert.equal(findPassage('前文不确定。后文不确定。', source.passage), null);
	assert.equal(findPassage('x相同x相同', { offset: 0, selected: '相同', before: '', after: '' }), null);
});

test('same-named attachments stay distinct by path, same-line context detects drift', () => {
	const file = { kind: 'file' as const, slug: 'one', path: 'assets/a.js', from: 2, to: 2, text: 'run()', dirty: true, prefix: '  ', suffix: ';' };
	assert.notEqual(anchorName(file), anchorName({ ...file, slug: 'two' }));
	assert.notEqual(anchorName(file), anchorName({ ...file, path: 'assets/src/a.js' }));
	assert.equal(fileLocationMatches(file, 'start();\r\n  run();\r\n'), true);
	assert.equal(fileLocationMatches(file, 'start();\r\nagain();\r\n  run();\r\n'), false);
	assert.equal(fileLocationMatches(file, 'start();\r\n  rerun();\r\n'), false);
});

test('staged drafts are idempotent, receipt clears just the snapshot and failure retains pending edits', () => {
	const id = 'ann-test';
	annotate(id, source);
	annotate(id, { ...source, item: 'm2' });
	const original = annotations(id).get().list.map((note, i) => ({ ...note, question: '问题 ' + i }));
	const merged = stageAnnotations(original, '请审稿');
	assert.match(merged.draft, /请审稿[\s\S]*m1[\s\S]*问题 0[\s\S]*m2[\s\S]*问题 1/u);
	assert.equal(stageAnnotations(merged.list, merged.draft).draft, merged.draft);
	saveAnnotations(id, merged.list);
	sentAnnotations(id, 'other')();
	sentAnnotations(id, merged.draft); // no receipt
	assert.equal(annotations(id).get().list.length, 2);
	const received = sentAnnotations(id, merged.draft);
	saveAnnotations(id, [merged.list[0]!, { ...merged.list[1]!, question: '修改意见', staged: undefined }]);
	annotate(id, { ...source, item: 'm3' });
	received();
	received();
	assert.deepEqual(annotations(id).get().list.map(note => note.question), ['修改意见', '']);
	assert.equal(annotations('other').get().list.length, 0);
});

test('local pending annotations survive a fresh page and stay with that conversation', async () => {
	const saved = new Map<string, string>();
	const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => saved.set(key, value),
		removeItem: (key: string) => saved.delete(key),
	} });
	try {
		annotate('first', source);
		const list = annotations('first').get().list.map(note => ({ ...note, question: '这里有证据吗？' }));
		saveAnnotations('first', list);
		const fresh = await import(new URL('../src/retainnote/ai/panel/annotations.ts?reloaded', import.meta.url).href);
		assert.deepEqual(fresh.annotations('first').get().list, list);
		assert.equal(fresh.annotations('next').get().list.length, 0);
	} finally {
		if (original) Object.defineProperty(globalThis, 'localStorage', original);
		else Reflect.deleteProperty(globalThis, 'localStorage');
	}
});
