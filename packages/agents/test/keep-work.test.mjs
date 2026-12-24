import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '../agent-sessions.mjs';
import { leftRunning, listProcesses, windowsProcesses } from '../background-work.mjs';
import { ChatStore } from '../chat-store.mjs';

const standIn = fileURLToPath(new URL('../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const agent = { id: 'claude', name: 'Claude', acp: standIn };
const env = { PATH: process.env.PATH };

/** Resolves once `holds` holds of `session`, checked as each event comes (5 s at most). */
function until(session, holds, wait = 5000) {
	return new Promise((resolve, reject) => {
		if (holds(session)) return resolve();
		const timer = setTimeout(() => reject(new Error(`等不到：${holds}`)), wait);
		const stop = session.subscribe(() => {
			if (!holds(session)) return;
			clearTimeout(timer);
			queueMicrotask(() => stop());
			resolve();
		});
	});
}

/** A folder of its own, and conversations kept in it; `processes`: what the machine is said to run. */
async function place(t, { processes } = {}) {
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'keep-work-')));
	const store = new ChatStore(join(cwd, 'chats'));
	const made = [];
	const sessions = (more = {}) => {
		const each = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store, ...(processes ? { processes } : {}), ...more });
		each.awake = async (id) => {
			const session = await each.find(id);
			return ['saved', 'closed', 'failed'].includes(session.state) ? each.wake(session, { agent, env }) : session;
		};
		made.push(each);
		return each;
	};
	t.after(async () => {
		for (const each of made) each.closeAll();
		await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
	});
	return { cwd, store, sessions };
}

test('an agent with work left running in the background is not stopped while it is idle, nor counted among the few kept; past 4 hours, it is', async (t) => {
	/** The pids said to have a calculation running under them. */
	const busy = new Set();
	const processes = async () => [...busy].map((pid, at) => ({ pid: 90_000 + at, ppid: pid, pgid: pid, command: '/bin/zsh -c xtb mol.xyz --opt' }));
	const { cwd, sessions: make } = await place(t, { processes });
	const sessions = make();
	const first = await sessions.start({ agent, cwd, env });
	first.prompt('几块');
	await until(first, (s) => s.state === 'idle');
	busy.add(first.pid);
	// Four more spoken in after it: beyond the latest three it would be put to sleep; its work keeps it.
	const others = [];
	for (let more = 0; more < 4; more += 1) {
		const other = await sessions.start({ agent, cwd, env });
		other.prompt('几块');
		await until(other, (s) => s.state === 'idle');
		others.push(other);
	}
	await sessions.start({ agent, cwd, env });
	assert.equal(first.state, 'idle', 'kept for its work');
	assert.deepEqual(first.background, ['zsh -c xtb mol.xyz --opt']);
	// Not counted: of the others (and the one just begun), the latest three are kept, as ever.
	assert.deepEqual(others.map((other) => other.state), ['saved', 'saved', 'idle', 'idle']);
	// Nothing happened in it for more than 4 hours: stopped, work or not.
	first.activeAt = Date.now() - 4 * 60 * 60_000 - 1000;
	await sessions.start({ agent, cwd, env });
	assert.equal(first.state, 'saved');
});

test('Windows checks descendants for ongoing work without retaining command lines or counting console hosts', () => {
	const rows = windowsProcesses([
		{ ProcessId: 11, ParentProcessId: 10, Name: 'NODE.EXE' },
		{ ProcessId: 12, ParentProcessId: 11, Name: 'conhost.exe' },
		{ ProcessId: 13, ParentProcessId: 11, Name: 'xtb.exe', WorkingSetSize: 2048, CommandLine: 'not collected' },
		{ ProcessId: 14, ParentProcessId: 8, Name: 'other.exe' },
	]);
	assert.deepEqual(leftRunning(rows, 10), [{ pid: 13, ppid: 11, pgid: 13, command: 'xtb', rssKiB: 2 }]);
});

test('what an agent leaves running is found among the machine’s processes: a sleep it started in the background', async (t) => {
	const { cwd, sessions: make } = await place(t);
	const sessions = make();
	const session = await sessions.start({ agent, cwd, env });
	session.prompt('后台跑');
	await until(session, (s) => s.state === 'idle');
	const left = leftRunning(await listProcesses(), session.pid);
	assert.ok(left.some(row => process.platform === 'win32' ? row.command === 'powershell' : /\bsleep 60\b/u.test(row.command)), JSON.stringify(left));
	// The adapter itself (node running the stand-in) is not among them.
	assert.ok(left.every((row) => !/fake-acp/u.test(row.command)));
});

test('a turn RetainNote cut off by going away is gone on with once it is back: told to check what it did first, said so; not one stopped, waiting for the author, or gone on with three times already', async (t) => {
	const { cwd, store, sessions: make } = await place(t);
	const before = make();
	const session = await before.start({ agent, cwd, env });
	session.prompt('慢慢来');
	await until(session, (s) => s.items.some((item) => item.id === 'slow'));
	// The server goes as it works (written as it was, its turn never ended).
	before.closeAll();
	const kept = await store.read(session.id);
	assert.equal(kept.items[0].turn.endedAt, undefined);
	// It had worked 30 seconds when it was cut off (its last step begun then), and lay stopped a minute and a half.
	const began = Date.now() - 120_000;
	const slow = kept.items.find((item) => item.id === 'slow');
	await store.save({ ...kept, items: kept.items.map((item, at) => (at === 0 ? { ...item, turn: { ...item.turn, startedAt: began } } : item === slow ? { ...item, startedAt: began + 30_000, endedAt: undefined } : item)) });

	const after = make();
	assert.deepEqual(await after.goOnAfterRestart({ restart: false }), [], 'turned off: not gone on with');
	assert.deepEqual(await after.goOnAfterRestart({ skip: async (id) => id === session.id }), [], 'left out by the host (archived)');
	assert.deepEqual(await after.goOnAfterRestart(), [session.id]);
	const back = await after.find(session.id);
	await until(back, (s) => s.state === 'idle');
	const notice = back.items.find((item) => item.kind === 'notice' && item.title === 'RetainNote 重启了，接着做');
	assert.ok(notice, 'said in the conversation');
	assert.equal(back.items.at(-1).text, '确认过了，接着做完了');
	assert.equal(back.items[0].turn.ended, 'done');
	// How long it worked kept: what it worked before, and since it was gone on with (not the time it lay stopped).
	assert.equal(back.items[0].turn.worked, 30_000);
	assert.ok(back.items[0].turn.startedAt > began + 60_000, 'begun again when gone on with');
	assert.equal(back.restarts.length, 1);
	// Over now: not gone on with again.
	assert.deepEqual(await after.goOnAfterRestart(), []);

	// Gone on with three times in five minutes already: not a fourth.
	const record = back.record();
	const cut = { ...record, id: `${record.id}-2`, restarts: [Date.now(), Date.now(), Date.now()], items: record.items.map((item, at) => (at === 0 ? { ...item, turn: { startedAt: Date.now() } } : item)) };
	await store.save(cut);
	// Waiting for the author when it was cut off (leave asked, kept as refused): not gone on with.
	const waiting = { ...record, id: `${record.id}-3`, restarts: [], items: [{ ...record.items[0], turn: { startedAt: Date.now() } }, { kind: 'permission', id: 'p1', toolCallId: 't', title: 'run', options: [], chosen: 'cancelled' }] };
	await store.save(waiting);
	// Begun more than a day ago: not gone on with.
	const old = { ...record, id: `${record.id}-4`, restarts: [], items: [{ ...record.items[0], turn: { startedAt: Date.now() - 25 * 60 * 60_000 } }] };
	await store.save(old);
	// (The one gone on with written to chats/ as it ended, a moment after.)
	await new Promise((done) => setTimeout(done, 800));
	assert.deepEqual(await make().goOnAfterRestart(), []);
});

test('a one-shot delegation summary is never resumed automatically after a restart or rate limit', async (t) => {
	const { cwd, sessions: make } = await place(t);
	const sessions = make();
	const session = await sessions.start({ agent, cwd, env });
	session.prompt('额度用完', {}, { via: 'delegation-summary' });
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'error');
	assert.equal(session.items.at(-1).limit.auto, false);
	session.prompt('慢慢来', {}, { via: 'delegation-summary' });
	await until(session, (s) => s.items.some((item) => item.id === 'slow'));
	sessions.closeAll();
	const after = make();
	assert.deepEqual(await after.goOnAfterRestart(), []);
});

test('a turn its usage limit stopped: said when it resets, gone on with then on its own, once; not when turned off, nor once something else was said', async (t) => {
	const { cwd, sessions: make } = await place(t);
	const sessions = make();
	const session = await sessions.start({ agent, cwd, env });
	const asked = Date.now();
	session.prompt('额度用完');
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'error');
	const stop = session.items.at(-1);
	assert.equal(stop.limit.auto, true);
	assert.ok(stop.limit.resetAt >= asked + 2000 && stop.limit.resetAt <= Date.now() + 2000, String(stop.limit.resetAt - asked));
	assert.equal(session.items[0].turn.ended, 'failed');
	// Reset: gone on with, said so; the stop taken away.
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.text === '额度恢复后接着做完了', 6000);
	assert.ok(session.items.some((item) => item.kind === 'notice' && item.title === '额度恢复了，接着做'));
	assert.equal(session.items.some((item) => item.kind === 'error'), false);

	// Turned off (到点自动接着做 unticked): left as it is.
	session.prompt('额度用完');
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'error');
	const second = session.items.at(-1);
	assert.equal(session.setLimit(second.id, { auto: false }).auto, false);
	await new Promise((done) => setTimeout(done, 3000));
	assert.equal(session.items.at(-1).id, second.id);

	// Something said after the stop: not gone on with.
	session.setLimit(second.id, { auto: true });
	session.prompt('额度用完');
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'error' && s.items.at(-1).id !== second.id);
	session.prompt('几块');
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'message');
	await new Promise((done) => setTimeout(done, 3000));
	assert.equal(session.items.filter((item) => item.kind === 'notice' && item.title === '额度恢复了，接着做').length, 1);
});

test('an answer that is only Claude Code’s limit line: the turn stopped by its usage limit, its reset read from it', async (t) => {
	const { cwd, sessions: make } = await place(t);
	const session = await make().start({ agent, cwd, env });
	session.prompt('额度回答');
	await until(session, (s) => s.state === 'idle' && s.items.at(-1)?.kind === 'error');
	const stop = session.items.at(-1);
	assert.match(stop.message, /额度用完了/u);
	assert.ok(stop.limit.resetAt > Date.now());
	// 7:10 in Shanghai is 23:10 UTC.
	assert.equal(new Date(stop.limit.resetAt).getUTCHours(), 23);
	assert.equal(new Date(stop.limit.resetAt).getUTCMinutes(), 10);
	assert.equal(session.items[0].turn.ended, 'failed');
});
