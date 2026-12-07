import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { rpcClient, rpcServer } from './rpc.mjs';

async function serve(t, served, port = 0) {
	const handle = rpcServer(served);
	const server = createServer((request, response) => {
		void handle(request, response).then((handled) => {
			if (!handled) {
				response.writeHead(404);
				response.end();
			}
		});
	});
	await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	return { url: `http://127.0.0.1:${server.address().port}/`, server };
}

test('a call: its value, or its error as it was (status, code, kind); a wrong token refused', async (t) => {
	const { url } = await serve(t, {
		token: 'secret',
		methods: {
			add: (a, b) => a + b,
			nothing: () => undefined,
			refuse: () => {
				throw Object.assign(new Error('没有这个对话'), { statusCode: 404, code: 'unavailable', name: 'CapabilityError' });
			},
		},
	});
	const client = rpcClient(() => ({ url, token: 'secret' }));
	assert.equal(await client.call('add', 2, 3), 5);
	assert.equal(await client.call('nothing'), null);
	await assert.rejects(client.call('refuse'), { message: '没有这个对话', statusCode: 404, code: 'unavailable', name: 'CapabilityError' });
	await assert.rejects(client.call('missing'), { statusCode: 404 });
	await assert.rejects(rpcClient(() => ({ url, token: 'wrong' })).call('add', 1, 1), { statusCode: 403 });
	// Made again as its own kind, where the caller says how.
	class Refused extends Error {}
	const reviving = rpcClient(() => ({ url, token: 'secret' }), { revive: (json) => (json.name === 'CapabilityError' ? new Refused(json.message) : null) });
	await assert.rejects(reviving.call('refuse'), Refused);
});

test('a call let go of by its caller: the other side’s signal aborted', async (t) => {
	let aborted;
	const seen = Promise.withResolvers();
	const { url } = await serve(t, {
		token: 'k',
		methods: {
			wait: (_value, { signal }) => new Promise((resolve) => {
				seen.resolve();
				signal.addEventListener('abort', () => {
					aborted = true;
					resolve('late');
				});
			}),
		},
	});
	const client = rpcClient(() => ({ url, token: 'k' }));
	const stop = new AbortController();
	const asked = client.callWith('wait', [1], { signal: stop.signal });
	await seen.promise;
	stop.abort();
	await assert.rejects(asked);
	for (let tries = 0; tries < 50 && !aborted; tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
	assert.equal(aborted, true);
});

test('a stream: each value as it comes; stopped by the follower, the other side told', async (t) => {
	let stopped = false;
	let push;
	const { url } = await serve(t, {
		token: 'k',
		methods: {},
		streams: {
			ticks: (send, from) => {
				push = (value) => send(value);
				send({ from });
				return () => {
					stopped = true;
				};
			},
		},
	});
	const client = rpcClient(() => ({ url, token: 'k' }));
	const values = [];
	const got = (count) => new Promise((resolve) => {
		const check = () => (values.length >= count ? resolve() : setTimeout(check, 5));
		check();
	});
	const ended = Promise.withResolvers();
	const stop = client.stream('ticks', [7], (value) => values.push(value), (error) => ended.resolve(error));
	await got(1);
	push({ n: 1 });
	push({ n: 2 });
	await got(3);
	assert.deepEqual(values, [{ from: 7 }, { n: 1 }, { n: 2 }]);
	stop();
	assert.equal(await ended.promise, null);
	for (let tries = 0; tries < 50 && !stopped; tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
	assert.equal(stopped, true);
});

test('a stream whose other side goes away ends, saying so', async (t) => {
	const { url, server } = await serve(t, { token: 'k', methods: {}, streams: { forever: (send) => (send(1), () => {}) } });
	const client = rpcClient(() => ({ url, token: 'k' }));
	const first = Promise.withResolvers();
	const ended = Promise.withResolvers();
	client.stream('forever', [], () => first.resolve(), (error) => ended.resolve(error));
	await first.promise;
	server.closeAllConnections();
	await ended.promise;
});

test('the other side not there yet: tried again while patient, then it is found', async (t) => {
	const free = await serve(t, { token: 'k', methods: {} });
	const port = Number(new URL(free.url).port);
	free.server.closeAllConnections();
	await new Promise((resolve) => free.server.close(resolve));
	const client = rpcClient(() => ({ url: `http://127.0.0.1:${port}/`, token: 'k' }), { patience: 5000 });
	const asked = client.call('hello');
	setTimeout(() => void serve(t, { token: 'k', methods: { hello: () => 'there' } }, port), 300);
	assert.equal(await asked, 'there');
	// Not patient: not there is said at once.
	await assert.rejects(rpcClient(() => null).call('hello'), { code: 'NO_TARGET' });
});
