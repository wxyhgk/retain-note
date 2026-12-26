import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChangeSet, Text } from '@codemirror/state';
import * as Y from 'yjs';
import { createYRoom } from './y-room.mjs';
import { editBody, mergeBody } from '../../sharing/y-text.ts';

function client(room) {
	const doc = new Y.Doc();
	const body = doc.getText('body');
	Y.applyUpdate(doc, Buffer.from(room.join().y, 'base64'));
	const packets = [];
	doc.on('update', (update, origin) => { if (origin === 'input') packets.push(update); });
	return {
		body, doc,
		edit(spec) {
			doc.transact(() => editBody(body, ChangeSet.of(spec, body.length)), 'input');
		},
		packet(op) {
			return { op, y: Buffer.from(Y.mergeUpdates(packets.splice(0))).toString('base64') };
		},
		receive({ y }) {
			const before = Text.of(body.toString().split('\n'));
			const changes = mergeBody(doc, Buffer.from(y, 'base64'));
			assert.equal(changes.apply(before).toString(), body.toString());
		},
	};
}

test('Yjs merges concurrent replacements, multi-line input and missed acknowledgements', () => {
	let text = Text.of(['第一段', '第二段']);
	const room = createYRoom(text);
	const a = client(room), b = client(room);
	const send = (id, packet) => {
		const { changes, commit } = room.edit({ id }, packet);
		text = changes.apply(text);
		commit();
		const update = room.advance([{ changes }], text);
		assert.equal(update.op, packet.op);
		assert.equal(update.by, id);
		a.receive(update);
		b.receive(update);
		assert.equal(client(room).body.toString(), text.toString());
	};
	a.edit({ from: 1, insert: 'A' });
	a.edit({ from: 2, insert: '🍵' });
	b.edit({ from: 1, insert: 'B' });
	b.edit({ from: 5, to: 8, insert: '新段\n第三段' });
	const first = a.packet('a1');
	send('a', first);
	send('b', b.packet('b1'));
	const before = text.toString();
	send('a', first);
	assert.equal(text.toString(), before);
	assert.match(before, /^第(?:A🍵B|BA🍵)一段\n新段\n第三段$/u);
	// An external file edit or a legacy client's transaction reaches the same Y.Text.
	const changes = ChangeSet.of([{ from: 0, insert: '开头\n' }, { from: text.length, insert: '。' }], text.length);
	text = changes.apply(text);
	const packet = room.advance([{ changes }], text);
	for (const user of [a, b]) {
		user.receive(packet);
		assert.equal(user.body.toString(), text.toString());
	}
	room.destroy();
});

test('a refused append never leaks into the next edit or a joining client', () => {
	const room = createYRoom('正文');
	const a = client(room), b = client(room);
	a.edit({ from: 0, insert: '拒绝' });
	room.edit({ id: 'a' }, a.packet('refused'));
	assert.equal(client(room).body.toString(), '正文');
	b.edit({ from: 2, insert: '！' });
	const { changes, commit } = room.edit({ id: 'b' }, b.packet('ok'));
	commit();
	room.advance([{ changes }], Text.of(['正文！']));
	assert.equal(client(room).body.toString(), '正文！');
	room.destroy();
});

test('only plain body text may be submitted by the page editor', () => {
	const room = createYRoom('正文');
	for (const change of [
		(doc) => doc.getText('title').insert(0, 'other'),
		(doc) => doc.getText('body').insertEmbed(0, { type: 'embed' }),
		(doc) => doc.getText('body').insert(0, 'formatted', { bold: true }),
	]) {
		const doc = new Y.Doc();
		change(doc);
		assert.throws(() => room.edit({ id: 'test' }, { op: 'bad', y: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64') }));
		assert.equal(client(room).body.toString(), '正文');
		doc.destroy();
	}
	room.destroy();
});

test('reconnect catches up from a state vector while preserving edits made offline', () => {
	const source = '笔记正文'.repeat(1000);
	const room = createYRoom(source);
	const online = client(room), offline = client(room);
	offline.edit({ from: 0, insert: '早安' });
	online.edit({ from: source.length, insert: '晚安' });
	const op = room.edit({ id: 'online' }, online.packet('1'));
	op.commit();
	room.advance([{ changes: op.changes }], Text.of([source + '晚安']));
	const vector = Buffer.from(Y.encodeStateVector(offline.doc)).toString('base64');
	const missed = room.join({ yText: true }, { vector });
	assert.ok(missed.y.length < 512);
	offline.receive(missed);
	assert.equal(offline.body.toString(), '早安' + source + '晚安');
	const upload = room.edit({ id: 'offline' }, offline.packet('2'));
	upload.commit();
	room.advance([{ changes: upload.changes }], Text.of([offline.body.toString()]));
	assert.equal(client(room).body.toString(), offline.body.toString());
	room.destroy();
});
