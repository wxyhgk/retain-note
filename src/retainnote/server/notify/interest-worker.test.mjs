import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { monitorInterests, qqInterestSender, retainnoteInterestSender, runInterestWorker, watchSettings } from './interest-worker.mjs';
import { QQError } from './qq-bot.mjs';

const noon = new Date(2026, 11, 1, 12).getTime();
const day = 86_400_000;

async function fixture(t) {
	const root = await mkdtemp(join(tmpdir(), 'interest-worker-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const directory = join(root, 'state');
	const messages = [];
	const queries = [];
	const config = {
		topics: [{ name: 'Solvent', query: 'explicit water barrier', until: '2026-12-02' }],
		sources: { arxiv: false, web: true },
	};
	const run = (options = {}) => runInterestWorker({
		directory, config, recipient: 'fixture', now: noon,
		model: { name: 'fixture', api: 'openai', baseUrl: 'https://model.example', apiKey: 'fixture', model: 'test' },
		search: async ({ query }) => {
			queries.push(query);
			return { results: [{ title: 'Water and barriers', url: 'https://arxiv.org/abs/2612.00001v2#abstract', snippet: 'Study of water.' }] };
		},
		fetch: async (url, options) => {
			assert.equal(url, 'https://model.example/chat/completions');
			assert.match(JSON.parse(options.body).messages[1].content, /Water and barriers/u);
			return Response.json({ choices: [{ message: { content: JSON.stringify({ picks: [{ n: 1, why: 'Changes the pathway order.', next: 'Compare the two closest barriers.' }] }) } }] });
		},
		send: async (message) => { messages.push(message); },
		...options,
	});
	const stateFile = join(directory, 'state.json');
	const state = async () => JSON.parse(await readFile(stateFile, 'utf8'));
	return { run, state, stateFile, config, messages, queries };
}

test('preview has no delivery or state and a scheduled run sends a new source only once', async (t) => {
	const { run, state, messages, queries } = await fixture(t);
	const preview = await run({ preview: true });
	assert.match(preview.message, /https:\/\/arxiv\.org\/abs\/2612\.00001\n/u);
	assert.match(preview.message, /Compare the two closest barriers/u);
	assert.equal(messages.length, 0);
	await assert.rejects(state, { code: 'ENOENT' });
	assert.equal((await run()).status, 'sent');
	assert.equal((await run()).status, 'not-due');
	assert.equal((await run({ now: noon + day })).status, 'nothing-new');
	assert.equal((await run({ now: noon + 2 * day })).status, 'no-active-topics');
	assert.equal(messages.length, 1);
	assert.deepEqual(queries, Array(3).fill('explicit water barrier'));
});

test('quiet hours persist pending delivery and an explicit QQ rejection can be retried', async (t) => {
	const { run, state, config, messages } = await fixture(t);
	const quiet = { ...config, quiet: '11:00-13:00' };
	assert.equal((await run({ config: quiet })).status, 'pending');
	assert.equal(messages.length, 0);
	const attempted = noon + 3_600_000;
	const rejected = await run({ config: quiet, now: attempted, send: async () => {
		throw new QQError('Proactive messaging rejected', { status: 403, code: 40034025 });
	} });
	assert.deepEqual(rejected.error, { status: 403, code: 40034025 });
	assert.equal((await run({ now: attempted + 1000 })).status, 'pending');
	assert.equal((await run({ now: attempted + 3_600_000 })).status, 'sent');
	assert.equal((await state()).notice.status, 'sent');
	assert.equal(messages.length, 1);
});

test('discovery pushes fresh hits on the same day and backs off without new candidates', async (t) => {
	const { run, config, messages } = await fixture(t);
	const minute = 60_000;
	const discovery = { ...config, mode: 'discovery', at: '21:00' };
	const first = await run({ config: discovery });
	assert.equal(first.status, 'sent');
	assert.equal(first.nextAt, noon + 30 * minute);
	const waiting = await run({ config: discovery, now: noon + minute });
	assert.equal(waiting.status, 'not-due');
	assert.equal(waiting.nextAt, first.nextAt);
	const empty = await run({ config: discovery, now: first.nextAt, fetch: async () => assert.fail('known sources should not wake the model') });
	assert.equal(empty.status, 'nothing-new');
	assert.equal(empty.nextAt, noon + 90 * minute);
	const fresh = await run({
		config: discovery, now: empty.nextAt,
		search: async () => ({ results: [{ title: 'Water and barriers', url: 'https://example.com/new' }] }),
	});
	assert.equal(fresh.status, 'sent');
	assert.equal(fresh.nextAt, noon + 120 * minute);
	assert.equal(messages.length, 2);
	assert.match(messages[1], /example\.com\/new/u);
});

test('monitoring wakes when the watched configuration is edited while waiting', { timeout: 5000 }, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'interest-monitor-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const path = join(root, 'watch.json');
	await writeFile(path, 'first');
	const controller = new AbortController();
	t.after(() => controller.abort());
	const observed = [];
	await monitorInterests(path, async () => ({ text: await readFile(path, 'utf8'), nextAt: null }), ({ text }) => {
		observed.push(text);
		if (text === 'first') setImmediate(() => void atomicWriteText(path, 'second')); // In one go: `writeFile` empties the file first, which may be read too.
		if (text === 'second') controller.abort();
	}, { signal: controller.signal });
	assert.deepEqual(observed, ['first', 'second']);
});

test('a concurrent tick cannot send and an ambiguous acknowledgement is never resent automatically', async (t) => {
	const { run, state, messages } = await fixture(t);
	const entered = Promise.withResolvers();
	const release = Promise.withResolvers();
	const sending = run({ send: async () => {
		entered.resolve();
		await release.promise;
		throw new Error('connection lost after POST');
	} });
	try {
		await Promise.race([entered.promise, sending.then(() => assert.fail('send did not run'))]);
		assert.equal((await state()).notice.status, 'sending');
		assert.equal((await run()).status, 'busy');
	} finally {
		release.resolve();
	}
	assert.equal((await sending).status, 'unconfirmed');
	assert.equal((await run({ now: noon + day })).status, 'nothing-new');
	assert.equal((await state()).notice.status, 'unconfirmed');
	assert.equal(messages.length, 0);
	await assert.rejects(run({ recipient: 'different' }), /QQ/u);
});

test('a process interrupted after recording the send attempt does not resend after restart', async (t) => {
	const { run, state, stateFile, config, messages } = await fixture(t);
	await run({ config: { ...config, quiet: '11:00-13:00' } });
	const saved = await state();
	saved.notice.status = 'sending';
	await writeFile(stateFile, JSON.stringify(saved));
	assert.equal((await run()).status, 'unconfirmed');
	assert.equal((await state()).notice.status, 'unconfirmed');
	assert.equal((await run()).status, 'not-due');
	assert.deepEqual(messages, []);
});

test('arXiv requests use only configured search terms and return canonical links', async (t) => {
	const { run, config } = await fixture(t);
	const result = await run({
		config: { ...config, sources: { arxiv: true } },
		preview: true,
		fetch: async (target) => {
			const url = new URL(target);
			if (url.hostname === 'export.arxiv.org') {
				assert.equal(url.searchParams.get('search_query'), 'all:explicit AND all:water AND all:barrier');
				return new Response(`<feed><entry><id>https://arxiv.org/abs/2612.00001v2</id><title>Water and barriers</title>
					<summary>Study of water.</summary><published>${new Date(noon).toISOString()}</published></entry></feed>`);
			}
			return Response.json({ choices: [{ message: { content: '{"picks":[{"n":1,"why":"Relevant","next":"Check the method"}]}' } }] });
		},
	});
	assert.match(result.message, /https:\/\/arxiv\.org\/abs\/2612\.00001\n/u);
});

test('the QQ sender makes one proactive text request and requires a message ID', async () => {
	const calls = [];
	const send = qqInterestSender({ appId: 'app', secret: 'private', owner: 'my/owner', fetch: async (url, options) => {
		calls.push({ url, options });
		return Response.json(calls.length === 1 ? { access_token: 'fixture', expires_in: 7200 } : { id: 'notice-1' });
	} });
	const message = 'Paper\nhttps://arxiv.org/abs/2612.00001';
	await send(message);
	assert.deepEqual(calls.map(({ url }) => url), [
		'https://bots.qq.com/app/getAppAccessToken',
		'https://api.sgroup.qq.com/v2/users/my%2Fowner/messages',
	]);
	assert.equal(calls[1].options.redirect, 'error');
	assert.deepEqual(JSON.parse(calls[1].options.body), { msg_type: 0, content: message });
	const unacknowledged = qqInterestSender({ appId: 'app', secret: 'private', owner: 'owner', fetch: async (url) =>
		Response.json(url.includes('getAppAccessToken') ? { access_token: 'fixture' } : {}) });
	await assert.rejects(unacknowledged(message), /QQ/u);
});

test('watch settings reject invalid dates and duplicate topic names', () => {
	const topic = { name: 'Study', query: 'study' };
	assert.throws(() => watchSettings({ topics: [{ ...topic, until: '2026-02-31' }] }));
	assert.throws(() => watchSettings({ topics: [topic, topic] }));
	assert.throws(() => watchSettings({ topics: [topic], quiet: '10:60-12:00' }));
});

test('through the RetainNote: no channel tried again later, the same key; sent; the channels failing not known; too many tried again', async (t) => {
	const { run, state } = await fixture(t);
	const asked = [];
	let answer = { result: 'nowhere' };
	let status = 200;
	const send = retainnoteInterestSender({ url: async () => 'http://localhost:4999/', fetch: async (url, options) => {
		asked.push({ url: String(url), body: JSON.parse(options.body) });
		return Response.json(answer, { status });
	} });
	assert.equal((await run({ send })).status, 'pending');
	assert.equal(asked[0].url, 'http://localhost:4999/api/retainnote/notify/found');
	assert.equal(asked[0].body.title, '帮你留意到的发现');
	assert.match(asked[0].body.body, /Water and barriers/u);
	assert.match(asked[0].body.key, /^found:watch:\d+$/u);
	answer = { error: '发得太勤了' };
	status = 429;
	assert.equal((await run({ send, now: noon + 3_600_000 })).status, 'pending');
	answer = { result: 'sent' };
	status = 200;
	assert.equal((await run({ send, now: noon + 2 * 3_600_000 })).status, 'sent');
	assert.deepEqual(new Set(asked.map(({ body }) => body.key)).size, 1);
	assert.equal((await state()).notice.status, 'sent');

	const other = await fixture(t);
	const failed = retainnoteInterestSender({ url: async () => 'http://localhost:4999/', fetch: async () => Response.json({ result: 'failed' }) });
	assert.equal((await other.run({ send: failed })).status, 'unconfirmed');
});

test('the RetainNote not running: straight to QQ when the bot is given, else tried again later', async (t) => {
	const refused = async () => {
		throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
	};
	const viaQQ = [];
	const { run } = await fixture(t);
	assert.equal((await run({ send: retainnoteInterestSender({ url: async () => 'http://localhost:4999/', fetch: refused, fallback: async (content) => void viaQQ.push(content) }) })).status, 'sent');
	assert.equal(viaQQ.length, 1);
	assert.match(viaQQ[0], /^帮你留意到的发现\n\nWater and barriers/u);

	// Running, its QQ off: straight to QQ too.
	const off = await fixture(t);
	assert.equal((await off.run({ send: retainnoteInterestSender({ url: async () => 'http://localhost:4999/', fetch: async () => Response.json({ result: 'nowhere' }), fallback: async (content) => void viaQQ.push(content) }) })).status, 'sent');
	assert.equal(viaQQ.length, 2);

	const alone = await fixture(t);
	assert.equal((await alone.run({ send: retainnoteInterestSender({ url: async () => null }) })).status, 'pending');
	// A timeout (not known whether it got there): never sent again by itself.
	const timedOut = await fixture(t);
	const slow = retainnoteInterestSender({ url: async () => 'http://localhost:4999/', fetch: async () => {
		throw new DOMException('timed out', 'TimeoutError');
	}, fallback: async (content) => void viaQQ.push(content) });
	assert.equal((await timedOut.run({ send: slow })).status, 'unconfirmed');
	assert.equal(viaQQ.length, 2);
});
