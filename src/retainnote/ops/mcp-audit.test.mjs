import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { McpAudit, sanitizeMcpAuditEvent } from './mcp-audit.mjs';

test('MCP audit writes concurrent records as complete JSONL events and drops unapproved fields', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-mcp-audit-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const file = join(root, '.retainnote-cache', 'mcp-audit.jsonl');
	const first = new McpAudit(file);
	const second = new McpAudit(file);
	await Promise.all(Array.from({ length: 40 }, (_, requestId) => (requestId % 2 ? first : second).record({
		time: new Date().toISOString(), operation: 'notes.update', outcome: 'success', resultCode: 'OK',
		requestId, uri: 'note://stable-id', slug: 'note-example', idempotencyKeyDigest: 'a'.repeat(64),
		body: 'SECRET_BODY', title: 'SECRET_TITLE', args: { body: 'SECRET_ARGS' },
	})));
	const text = await readFile(file, 'utf8');
	const events = text.trim().split('\n').map((line) => JSON.parse(line));
	assert.equal(events.length, 40);
	assert.equal(new Set(events.map(({ requestId }) => requestId)).size, 40);
	assert.ok(events.every((event) => event.operation === 'notes.update' && event.outcome === 'success'));
	assert.ok(events.every((event) => !('body' in event) && !('title' in event) && !('args' in event)));
	assert.doesNotMatch(text, /SECRET_BODY|SECRET_TITLE|SECRET_ARGS/u);
});

test('stderr event sanitization keeps the event type but bounds identifiers and excludes request content', () => {
	const event = sanitizeMcpAuditEvent({
		type: 'retainnote.mcp.operation', outcome: 'failure', resultCode: 'INVALID_ARGUMENTS',
		uri: 'note://'.padEnd(1000, 'x'), body: 'SECRET_BODY', args: { body: 'SECRET_ARGS' },
	});
	assert.equal(event.type, 'retainnote.mcp.operation');
	assert.equal(event.outcome, 'failure');
	assert.equal('uri' in event, false);
	assert.equal('body' in event, false);
	assert.equal('args' in event, false);
});
