// A stand-in for `dsh web` (DeepSeek Harness's web server), as RetainNote signs in to a DeepSeek account through it
// (src/retainnote/server/ai/deepseek-account.mjs): it says it is ready with its launch token, swaps the token for an
// API cookie (GET /connect), answers account/startSignIn, getState, cancelSignIn and signOut; DeepSeek's login page is
// a page of its own (/fake-deepseek-login, a 登录 button), which goes back to /oauth/callback, where the grant is kept
// in $DSH_HOME/.credentials.yaml as dsh keeps it. FAKE_DSH_LOGIN_FAILS: the exchange fails (errorCode `network`).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const home = process.env.DSH_HOME;
const credentials = join(home, '.credentials.yaml');
const token = randomBytes(16).toString('hex');
const cookie = `dsh-auth-fake=${randomBytes(16).toString('hex')}`;
const links = { usageUrl: 'https://platform.deepseek.com/usage', topUpUrl: 'https://platform.deepseek.com/top_up' };
const GRANT = 'deepseek-account-platform/default';
let attempt = null;
let origin = '';

const stored = () => existsSync(credentials) && readFileSync(credentials, 'utf8').includes(`  ${GRANT}:`);
const view = () => ({ status: stored() ? 'credential-stored' : 'signed-out', links, attempt });

const methods = {
	startSignIn({ client, callbackOrigin, loginSource }) {
		if (!client?.version || typeof client.timezoneOffsetSeconds !== 'number' || loginSource !== 'web') throw new Error('bad args');
		if (!/^http:\/\/127\.0\.0\.1:\d+$/u.test(callbackOrigin)) throw new Error('protocol');
		const id = `attempt-${Date.now()}`;
		const state = randomBytes(8).toString('hex');
		attempt = { id, phase: 'initializing', state, callbackOrigin, locale: client.locale };
		// As dsh: the page to open given a moment later.
		setTimeout(() => {
			if (attempt?.id === id) attempt = { ...attempt, phase: 'waiting-browser', authorizeUrl: `${origin}/fake-deepseek-login?state=${state}&locale=${encodeURIComponent(client.locale)}` };
		}, 150);
		return shown();
	},
	getState: () => shown(),
	cancelSignIn({ attemptId }) {
		if (attempt?.id === attemptId) attempt = { id: attempt.id, phase: 'cancelled' };
		return shown();
	},
	signOut() {
		if (existsSync(credentials)) writeFileSync(credentials, 'version: 1\nrecords: {}\n', { mode: 0o600 });
		attempt = null;
		return shown();
	},
};

/** The view as dsh gives it: the attempt without what only the stand-in keeps. */
function shown() {
	const { state: _state, callbackOrigin: _origin, locale: _locale, ...rest } = attempt ?? {};
	return { ...view(), attempt: attempt ? rest : null };
}

const server = createServer(async (request, response) => {
	const url = new URL(request.url ?? '/', 'http://127.0.0.1');
	if (request.method === 'GET' && url.pathname === '/connect') {
		if (url.searchParams.get('token') !== token) return response.writeHead(401).end();
		return response.writeHead(302, { location: './api/remote.mux', 'set-cookie': `${cookie}; Path=/; HttpOnly; SameSite=Strict` }).end();
	}
	if (request.method === 'POST' && url.pathname.startsWith('/api/account/')) {
		if (request.headers.cookie !== cookie) return response.writeHead(401).end();
		let body = '';
		for await (const chunk of request) body += chunk;
		const envelope = JSON.parse(body);
		const method = url.pathname.slice('/api/account/'.length);
		if (envelope.method !== `account/${method}` || !methods[method]) return response.writeHead(404).end();
		let result;
		try {
			result = { ok: true, value: methods[method](envelope.payload.args) };
		} catch (error) {
			result = { ok: false, error: { code: 'invalid', message: error.message } };
		}
		return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'server-response', rpcId: envelope.rpcId, result }));
	}
	// DeepSeek's login page, for the tests: one button.
	if (request.method === 'GET' && url.pathname === '/fake-deepseek-login') {
		const back = `${attempt?.callbackOrigin ?? origin}/oauth/callback?code=fake-code&state=${url.searchParams.get('state')}`;
		return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>DeepSeek 登录</title><h1>DeepSeek 登录（测试）</h1><a id="login" href="${back}">登录</a>`);
	}
	if (request.method === 'GET' && url.pathname === '/oauth/callback') {
		if (attempt?.phase !== 'waiting-browser' || url.searchParams.get('state') !== attempt.state) return response.writeHead(400).end('no attempt');
		if (process.env.FAKE_DSH_LOGIN_FAILS) {
			attempt = { id: attempt.id, phase: 'failed', errorCode: 'network' };
			return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<p>登录失败</p>');
		}
		attempt = { ...attempt, phase: 'exchanging', authorizeUrl: undefined };
		writeFileSync(credentials, `version: 1\nrecords:\n  ${GRANT}:\n    kind: grant\n    payload:\n      version: 1\n      token: fake-token\n      issuer: https://platform.deepseek.com\n`, { mode: 0o600 });
		attempt = { id: attempt.id, phase: 'succeeded' };
		return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<p id="done">登录成功，可以回到 RetainNote 了</p>');
	}
	response.writeHead(404).end();
});

const port = Number(process.argv[process.argv.indexOf('--port') + 1] ?? 0) || 0;
server.listen(port, '127.0.0.1', () => {
	origin = `http://127.0.0.1:${server.address().port}`;
	process.stdout.write(`dsh web: ${origin}/?token=${token}\n`);
});
process.on('SIGTERM', () => process.exit(0));
