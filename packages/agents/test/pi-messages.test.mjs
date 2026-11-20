import assert from 'node:assert/strict';
import test from 'node:test';

import { plainTextAfterCalls } from '../pi-messages.mjs';

const signed = (text, id) => ({ type: 'text', text, textSignature: JSON.stringify({ v: 1, id, phase: 'commentary' }) });
const thinking = { type: 'thinking', thinking: '', thinkingSignature: '{"id":"rs_t","type":"reasoning"}' };
const call = (id) => ({ type: 'toolCall', id, name: 'bash', arguments: { command: 'true' } });

test('text an answer gave after one of its calls sent plain (no id); before its calls, and anything else, as it was', () => {
	// As the answer that opencode-go's Muse Spark refused every request after: thinking, a call, thinking, words, a call.
	const refused = { role: 'assistant', stopReason: 'toolUse', content: [thinking, call('a'), thinking, signed('改用最短的命令查。', 'rs_1'), call('b')] };
	const fine = { role: 'assistant', stopReason: 'toolUse', content: [thinking, signed('先看看。', 'rs_2'), call('c')] };
	const user = { role: 'user', content: [{ type: 'text', text: '继续' }] };
	const messages = [user, fine, refused];
	const mended = plainTextAfterCalls(messages);
	assert.notEqual(mended, messages);
	assert.equal(mended[0], user);
	assert.equal(mended[1], fine);
	assert.deepEqual(mended[2].content[3], { type: 'text', text: '改用最短的命令查。' });
	// Its thinking and calls as they were; what pi keeps, not changed.
	assert.deepEqual(mended[2].content.filter((part) => part.type !== 'text'), refused.content.filter((part) => part.type !== 'text'));
	assert.ok(refused.content[3].textSignature);
	// Nothing to mend: the same messages back.
	assert.equal(plainTextAfterCalls([user, fine]).length, 2);
	const same = [user, fine];
	assert.equal(plainTextAfterCalls(same), same);
});
