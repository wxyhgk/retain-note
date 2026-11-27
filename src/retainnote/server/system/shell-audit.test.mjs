import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ShellAudit } from './shell-audit.mjs';

const session = { id: 'chat-20261127-090000' };
const item = (fields) => ({
	type: 'item',
	item: {
		kind: 'tool',
		toolKind: 'execute',
		id: 'adapter-id',
		title: '',
		rawInput: null,
		status: 'pending',
		exitCode: null,
		...fields,
	},
});

async function logFile(t) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-shell-audit-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	return join(folder, 'shell-audit.jsonl');
}

test('shell audit keeps state changes and reported exit codes, with no command arguments or output', async (t) => {
	const file = await logFile(t);
	let now = 0;
	const audit = new ShellAudit(file, { now: () => new Date(now++) });
	const sensitive = {
		id: 'adapter-id-with-secret',
		rawInput: { command: 'curl -H "Authorization: Bearer an-arbitrary-secret" https://example.com' },
	};
	audit.observe(session, item(sensitive));
	audit.observe(session, item({ ...sensitive, status: 'in_progress' }));
	audit.observe(session, item({ ...sensitive, status: 'in_progress', output: 'partial-output-with-secret' }));
	audit.observe(session, item({ ...sensitive, status: 'failed', rawInput: null, rawOutput: { exit_code: 23, error: 'secret' } }));
	await audit.settled();

	const log = await readFile(file, 'utf8');
	assert.doesNotMatch(log, /secret|example\.com|adapter-id/u);
	const rows = log.trim().split('\n').map((line) => JSON.parse(line));
	assert.deepEqual(rows, [
		{ at: '1970-01-01T00:00:00.000Z', call: rows[0].call, conversation: session.id, command: 'curl', status: 'pending', exitCode: null },
		{ at: '1970-01-01T00:00:00.001Z', call: rows[0].call, conversation: session.id, command: 'curl', status: 'in_progress', exitCode: null },
		{ at: '1970-01-01T00:00:00.002Z', call: rows[0].call, conversation: session.id, command: 'curl', status: 'failed', exitCode: 23 },
	]);
	assert.equal((await stat(file)).mode & 0o077, 0);
});

test('shell audit ignores prior history and records adapter interruptions without an inferred exit code', async (t) => {
	const file = await logFile(t);
	const audit = new ShellAudit(file);
	const other = { id: 'unrecognized-conversation-id' };
	audit.observe(session, { type: 'all', items: [item({ status: 'completed' }).item] });
	audit.observe(session, item({ toolKind: 'read' }));
	audit.observe(session, item({ status: 'completed', rawInput: { command: ['npm', 'test'] }, exitCode: 0 }));
	audit.observe(other, item({ status: 'interrupted', rawInput: { command: 'a-secret-token' }, output: 'Command exited with code 1' }));
	await audit.settled();

	const rows = (await readFile(file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
	assert.deepEqual(rows.map(({ command, conversation, status, exitCode }) => ({ command, conversation, status, exitCode })), [
		{ command: 'npm', conversation: session.id, status: 'completed', exitCode: 0 },
		{ command: null, conversation: null, status: 'interrupted', exitCode: null },
	]);
	assert.notEqual(rows[0].call, rows[1].call);
});

test('a symlink cannot redirect audit writes and the next write can recover', async (t) => {
	const file = await logFile(t);
	const target = `${file}.target`;
	await writeFile(target, 'untouched');
	await symlink(target, file);
	const warnings = [];
	const audit = new ShellAudit(file, { warn: (message) => warnings.push(message) });
	audit.observe(session, item({ status: 'completed' }));
	await audit.settled();
	assert.equal(await readFile(target, 'utf8'), 'untouched');
	assert.deepEqual(warnings, ['Could not write the shell audit log']);

	await unlink(file);
	audit.observe(session, item({ id: 'second-tool', status: 'completed' }));
	await audit.settled();
	assert.equal(JSON.parse(await readFile(file, 'utf8')).status, 'completed');
});
