import assert from 'node:assert/strict';
import test from 'node:test';

import { parseConversationItems, parseImportedSession } from '../conversation-validation.ts';

test('a normalized provider session keeps optional tool data and future fields', () => {
	const imported = parseImportedSession({
		session: {
			title: '标题',
			projectPath: null,
			modelId: 'model',
			providerId: null,
			createdAt: '2026-11-01T12:00:00.000Z',
			updatedAt: '2026-11-01T12:01:00.000Z',
		},
		messages: [
			{ role: 'user', content: '你好', createdAt: '2026-11-01T12:00:00.000Z' },
			{ role: 'tool', content: '完成', createdAt: '2026-11-01T12:00:30.000Z', toolArgs: { command: ['ls'] }, futureField: true },
		],
		futureField: true,
	});

	assert.equal(imported.messages[1].role, 'tool');
	assert.deepEqual(imported.messages[1].toolArgs, { command: ['ls'] });
	assert.equal(imported.messages[1].futureField, true);
	assert.equal(imported.futureField, true);
});

test('a normalized provider session rejects an unsupported message shape', () => {
	assert.throws(() =>
		parseImportedSession({
			session: {
				title: '标题',
				projectPath: null,
				modelId: null,
				providerId: null,
				createdAt: '2026-11-01T12:00:00.000Z',
				updatedAt: '2026-11-01T12:01:00.000Z',
			},
			messages: [{ role: 'system', content: '不支持', createdAt: '2026-11-01T12:00:00.000Z' }],
		}),
	);
});

test('converted conversation items are checked against the shared discriminated union', () => {
	assert.deepEqual(parseConversationItems([{ kind: 'user', id: 'u', text: '你好' }]), [{ kind: 'user', id: 'u', text: '你好' }]);
	assert.throws(() => parseConversationItems([{ kind: 'message', id: 'm', text: 42 }]));
	assert.throws(() => parseConversationItems([{ kind: 'unknown', id: 'x' }]));
	assert.throws(() => parseConversationItems([{ kind: 'tool', id: 't', title: 'tool' }]));
});
