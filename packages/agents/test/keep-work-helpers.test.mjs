import assert from 'node:assert/strict';
import test from 'node:test';

import { leftRunning, shownCommand, theAgent } from '../background-work.mjs';
import { redacted } from '../redact.mjs';
import { dueToGoOn, OVERDUE_MAX, usageLimitOf } from '../usage-limits.mjs';

test('what is said of an agent is fit to be shown and sent on: the home folder as ~, keys and sign-in addresses out, its last 4 KB', () => {
	const env = { HOME: '/Users/someone' };
	const text = [
		'failed reading /Users/someone/notes/blog/a.md',
		'Authorization: Bearer abc.DEF-123_xyz=',
		'key sk-proj-AbCdEf123456 and ghp_abcdef123456 and xoxb-1234-abcd',
		'x-api-key: secret-value',
		'Authorization: Basic dXNlcjpwYXNz',
		'sign in at https://accounts.google.com/o/oauth2/auth?client=1',
		'pair at https://example.com/pair#token=zzz',
	].join('\n');
	const shown = redacted(text, { home: '/Users/someone', env });
	assert.match(shown, /failed reading ~\/notes\/blog\/a\.md/u);
	for (const secret of ['abc.DEF-123_xyz', 'sk-proj-AbCdEf123456', 'ghp_abcdef123456', 'xoxb-1234-abcd', 'secret-value', 'dXNlcjpwYXNz', 'oauth2', 'token=zzz', '/Users/someone']) assert.ok(!shown.includes(secret), secret);
	assert.match(shown, /Bearer \[redacted\]/u);
	assert.match(shown, /\[sign-in-url\]/u);
	assert.match(shown, /\[pairing-url\]/u);
	// Long: its end kept, 4 KB of it.
	const long = `${'x'.repeat(10_000)}END`;
	assert.equal(redacted(long, { home: '/nowhere', env: {} }).length, 4096);
	assert.ok(redacted(long, { home: '/nowhere', env: {} }).endsWith('END'));
	// Words with none of it: as they are.
	assert.equal(redacted('服务忙，稍后再试', { home: '/Users/someone', env }), '服务忙，稍后再试');
});

test('a usage limit told apart from other failures, its reset read where it is said: Claude Code’s lines, Codex’s, a quota 429', () => {
	const now = Date.UTC(2026, 10, 25, 1, 0); // 09:00 in Asia/Shanghai
	// Claude Code, its time in its zone: the next 7:10am there.
	const claude = usageLimitOf("You've hit your 5-hour limit · resets 7:10am (Asia/Shanghai)", { now });
	assert.equal(claude.resetAt, Date.UTC(2026, 10, 25, 23, 10));
	assert.equal(usageLimitOf("You've hit your limit · resets 3pm (Asia/Shanghai)", { now }).resetAt, Date.UTC(2026, 10, 25, 7, 0));
	// Its weekly one, with a day.
	assert.equal(usageLimitOf("You've hit your weekly limit · resets Nov 28, 4pm (Asia/Shanghai)", { now }).resetAt, Date.UTC(2026, 10, 28, 8, 0));
	// The old CLI's epoch.
	assert.equal(usageLimitOf('Claude AI usage limit reached|1764050400', { now }).resetAt, 1764050400 * 1000);
	// A time with no zone: this machine's (here, the one given).
	assert.equal(usageLimitOf("You've hit your 5-hour limit · resets 11am", { now, timeZone: 'Asia/Shanghai' }).resetAt, Date.UTC(2026, 10, 25, 3, 0));
	// Codex: its clock time today, the minute after it; or with its day; or "in" so long.
	assert.equal(usageLimitOf("You've hit your usage limit. Upgrade to Pro or try again at 3:37 PM.", { now, timeZone: 'Asia/Shanghai' }).resetAt, Date.UTC(2026, 10, 25, 7, 38));
	assert.equal(usageLimitOf("You've hit your usage limit. Try again at Nov 27th, 2026 9:05 AM.", { now, timeZone: 'Asia/Shanghai' }).resetAt, Date.UTC(2026, 10, 27, 1, 6));
	assert.equal(usageLimitOf("You've hit your usage limit. Upgrade to Pro or try again in 2 hours 30 minutes.", { now }).resetAt, now + 2.5 * 3600_000);
	// A time already past said as today's: not a reset to wait for.
	assert.equal(usageLimitOf("You've hit your usage limit. Try again at 8:00 AM.", { now, timeZone: 'Asia/Shanghai' }).resetAt, null);
	// A gateway's 429, and a quota's with no reset.
	assert.equal(usageLimitOf('API Error: 429 rate_limit_error usage limit (reset after 1h2m3s)', { now }).resetAt, now + 3723_000);
	assert.deepEqual(usageLimitOf('429 Too Many Requests: You exceeded your current quota', { now }), { resetAt: null });
	// Not a usage limit: a passing rate limit, a refusal, a network error.
	assert.equal(usageLimitOf('429 Too Many Requests: rate limited, retry', { now }), null);
	assert.equal(usageLimitOf('429 Rate Limit Reached', { now }), null, 'DeepSeek’s, said so');
	assert.ok(usageLimitOf('Claude AI usage limit reached|1764050400', { now }));
	assert.equal(usageLimitOf('server_error: The model failed to generate a response.', { now }), null);
	assert.equal(usageLimitOf('', { now }), null);
});

test('a turn stopped by its usage limit is gone on with once it resets, once, if nothing was said since and not a day late', () => {
	const now = 1_000_000_000;
	assert.equal(dueToGoOn({ resetAt: now + 60_000, auto: true }, { now, last: true }), 'later');
	assert.equal(dueToGoOn({ resetAt: now - 60_000, auto: true }, { now, last: true }), 'now');
	assert.equal(dueToGoOn({ resetAt: now - OVERDUE_MAX - 1, auto: true }, { now, last: true }), 'never');
	assert.equal(dueToGoOn({ resetAt: now - 60_000, auto: false }, { now, last: true }), 'never');
	assert.equal(dueToGoOn({ resetAt: now - 60_000, auto: true, resumed: true }, { now, last: true }), 'never');
	assert.equal(dueToGoOn({ resetAt: now - 60_000, auto: true }, { now, last: false }), 'never');
	assert.equal(dueToGoOn({ resetAt: null, auto: true }, { now, last: true }), 'never');
	assert.equal(dueToGoOn(null, { now, last: true }), 'never');
});

test('what an agent left running in the background: its group’s processes or those under it, not the agent itself nor its MCP servers', () => {
	const rows = [
		{ pid: 10, ppid: 1, pgid: 10, command: 'node /x/node_modules/.bin/codex-acp' },
		{ pid: 11, ppid: 10, pgid: 10, command: '/opt/homebrew/bin/codex app-server' },
		{ pid: 12, ppid: 11, pgid: 10, command: '/bin/zsh -lc xtb mol.xyz --opt' },
		{ pid: 13, ppid: 12, pgid: 10, command: 'xtb mol.xyz --opt' },
		// Gone from under it (its shell exited), still in its group.
		{ pid: 14, ppid: 1, pgid: 10, command: 'crest in.xyz --gfn2' },
		{ pid: 15, ppid: 11, pgid: 10, command: 'python3 -m notes_mcp' },
		{ pid: 16, ppid: 11, pgid: 10, command: 'caffeinate -i -t 300' },
		// Another agent's.
		{ pid: 20, ppid: 1, pgid: 20, command: 'xtb other.xyz' },
	];
	assert.deepEqual(leftRunning(rows, 10).map((row) => row.pid), [12, 13, 14]);
	assert.deepEqual(leftRunning(rows, 20), []);
	assert.deepEqual(leftRunning(rows, null), []);
	assert.equal(theAgent('/usr/local/bin/node /a/fake-acp.mjs'), true);
	assert.equal(theAgent('uvx some-mcp-server'), true);
	assert.equal(theAgent('/bin/bash -c sbatch job.sh'), false);
	assert.equal(shownCommand('/opt/xtb/bin/xtb mol.xyz --opt'), 'xtb mol.xyz --opt');
});
