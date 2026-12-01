import assert from 'node:assert/strict';
import test from 'node:test';

import { clientCapabilities } from '../agent-session.mjs';

test('Codex opts into the ACP recommended model value capability', () => {
	assert.deepEqual(clientCapabilities('codex'), {
		fs: { readTextFile: false, writeTextFile: false },
		terminal: false,
		elicitation: { form: {} },
		session: { notices: {}, compaction: {} },
		_meta: { jetbrains: { air: { version: 1, capabilities: ['recommendedValue'] } } },
	});
});

test('other agents receive the existing ACP client capabilities unchanged', () => {
	assert.deepEqual(clientCapabilities('claude'), {
		fs: { readTextFile: false, writeTextFile: false },
		terminal: false,
		elicitation: { form: {} },
		session: { notices: {}, compaction: {} },
	});
});
