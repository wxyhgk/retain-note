import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ofProvider } from '@blog/agents/agent-session.mjs';
import { ACCOUNT_PROVIDER, DeepSeekAccount, grantIn, nodeCanRun } from './deepseek-account.mjs';

const FAKE_DSH = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/dsh.mjs', import.meta.url));

async function folder(t) {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-dsh-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }));
	return root;
}

const until = async (check, what, ms = 10_000) => {
	for (const started = Date.now(); Date.now() - started < ms; await new Promise((done) => setTimeout(done, 50))) {
		const value = await check();
		if (value) return value;
	}
	throw new Error(`waited for ${what}`);
};

test('dsh wants Node.js 24.9 or later', () => {
	assert.equal(nodeCanRun('v24.8.0'), false);
	assert.equal(nodeCanRun('v24.9.0'), true);
	assert.equal(nodeCanRun('v26.8.2'), true);
	assert.equal(nodeCanRun('v22.12.0'), false);
});

test('signed in: the grant among the records of dsh’s credentials document, not an API key nor another record', () => {
	assert.equal(grantIn('version: 1\nrecords:\n  deepseek-account-platform/default:\n    kind: grant\n'), true);
	assert.equal(grantIn('version: 1\nrecords:\n  "deepseek-account-platform/default":\n    kind: grant\n'), true);
	assert.equal(grantIn('version: 1\nrecords: {}\n'), false);
	assert.equal(grantIn('version: 1\nrecords:\n  llm-deepseek/default:\n    kind: api-key\n'), false);
	// The key named somewhere else (a ref) is not a grant.
	assert.equal(grantIn('version: 1\nrefs:\n  deepseek-account-platform/default: x\n'), false);
	assert.equal(grantIn(''), false);
});

test('a model of the account: pi’s `service/model`, and dsh’s `["provider","model"]`', () => {
	assert.equal(ofProvider('deepseek/deepseek-flash', 'deepseek'), true);
	assert.equal(ofProvider(JSON.stringify(['deepseek-account', 'deepseek-v4-pro']), ACCOUNT_PROVIDER), true);
	assert.equal(ofProvider(JSON.stringify(['deepseek-official', 'deepseek-v4-flash']), ACCOUNT_PROVIDER), false);
	assert.equal(ofProvider('[not json', ACCOUNT_PROVIDER), false);
	assert.equal(ofProvider('deepseek-accounts/x', ACCOUNT_PROVIDER), false);
});

test('which dsh: none yet; DeepSeek Harness.app’s (nothing to download); RetainNote’s own; its home DSH_HOME, else ~/.dsh', async (t) => {
	const root = await folder(t);
	const home = join(root, 'home');
	const account = new DeepSeekAccount(root, { env: {}, home, desktopApp: '', node: '/opt/node/bin/node' });
	assert.equal(account.launch(), null);
	assert.deepEqual(account.acpEnv(), { DSH_HOME: home, RETAINNOTE_PATH_FIRST: '/opt/node/bin' });
	const status = await account.status();
	assert.equal(status.installed, false);
	assert.equal(status.source, null);
	assert.equal(status.signedIn, false);
	await assert.rejects(account.signIn(), { statusCode: 409 });
	// An old Node.js: not downloaded, said why.
	await assert.rejects(new DeepSeekAccount(root, { env: {}, home, desktopApp: '', nodeVersion: 'v22.12.0' }).install(), (error) => error.statusCode === 409 && /24\.9/u.test(error.message));

	// RetainNote's own, downloaded: on this Node.js.
	const own = join(root, 'app', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
	await mkdir(dirname(own), { recursive: true });
	await writeFile(own, '');
	assert.deepEqual(account.launch(), { source: 'retainnote', command: ['/opt/node/bin/node', own], env: {} });
	assert.deepEqual(JSON.parse(account.acpEnv().RETAINNOTE_DSH_COMMAND), ['/opt/node/bin/node', own]);

	// DeepSeek Harness.app there: its own, first (its Electron as Node.js).
	const app = join(root, 'DeepSeek Harness.app');
	await mkdir(join(app, 'Contents', 'MacOS'), { recursive: true });
	await mkdir(join(app, 'Contents', 'Resources', 'app.asar'), { recursive: true });
	await writeFile(join(app, 'Contents', 'MacOS', 'DeepSeek Harness'), '');
	const withApp = new DeepSeekAccount(root, { env: {}, home, desktopApp: app });
	assert.equal(withApp.launch().source, 'app');
	assert.deepEqual(withApp.acpEnv().ELECTRON_RUN_AS_NODE, '1');
	assert.equal((await withApp.status()).installed, true);

	// Its home: DSH_HOME, else the author's ~/.dsh (shared with the app); DEEPSEEK_HARNESS_APP set empty: no app.
	assert.equal(new DeepSeekAccount(root, { env: { DSH_HOME: '/x/dsh' } }).home, '/x/dsh');
	assert.equal(new DeepSeekAccount(root, { env: {} }).home, join(homedir(), '.dsh'));
	assert.equal(new DeepSeekAccount(root, { env: { DEEPSEEK_HARNESS_APP: '' } }).desktopApp, '');
});

test('signing in: dsh started, DeepSeek’s page given to open; back from it, the grant kept, told, and dsh stopped', async (t) => {
	const root = await folder(t);
	let told = 0;
	const account = new DeepSeekAccount(root, { env: { ...process.env, RETAINNOTE_DSH_PROGRAM: FAKE_DSH }, home: join(root, 'home'), desktopApp: '', whenSignedIn: () => told++ });
	assert.equal((await account.status()).installed, true);
	const { url } = await account.signIn({ locale: 'zh-CN', timezoneOffsetSeconds: 28800 });
	assert.match(url, /\/fake-deepseek-login\?state=/u);
	assert.equal((await account.status()).signingIn.phase, 'waiting-browser');
	// Asked again while it waits: the same page, not a second dsh.
	assert.equal((await account.signIn()).url, url);
	// The author signs in on DeepSeek's page; the browser comes back to dsh.
	const page = await (await fetch(url)).text();
	const back = page.match(/href="([^"]+)"/u)[1];
	assert.equal((await fetch(back)).status, 200);
	const done = await until(async () => ((await account.status()).signingIn?.phase === 'succeeded' ? account.status() : null), 'the sign-in to go through');
	assert.equal(done.signedIn, true);
	assert.equal(done.links.topUpUrl, 'https://platform.deepseek.com/top_up');
	assert.equal(told, 1);
	assert.match(await readFile(join(root, 'home', '.credentials.yaml'), 'utf8'), /deepseek-account-platform\/default:/u);
	// dsh stopped once it is over: its page is not there any more.
	await until(async () => fetch(url).then(() => false, () => true), 'dsh web to stop');

	const out = await account.signOut();
	assert.equal(out.signedIn, false);
	assert.equal(out.signingIn, null);
});

test('a sign-in that fails on DeepSeek’s side, said why; one let go, cancelled', async (t) => {
	const root = await folder(t);
	const account = new DeepSeekAccount(root, { env: { ...process.env, RETAINNOTE_DSH_PROGRAM: FAKE_DSH, FAKE_DSH_LOGIN_FAILS: '1' }, home: join(root, 'home'), desktopApp: '' });
	const { url } = await account.signIn();
	const back = (await (await fetch(url)).text()).match(/href="([^"]+)"/u)[1];
	await fetch(back);
	const failed = await until(async () => ((await account.status()).signingIn?.phase === 'failed' ? account.status() : null), 'the sign-in to fail');
	assert.match(failed.signingIn.error, /网络/u);
	assert.equal(failed.signedIn, false);

	const again = new DeepSeekAccount(root, { env: { ...process.env, RETAINNOTE_DSH_PROGRAM: FAKE_DSH }, home: join(root, 'home'), desktopApp: '' });
	const second = await again.signIn();
	const cancelled = await again.cancelSignIn();
	assert.equal(cancelled.signingIn.phase, 'cancelled');
	await until(async () => fetch(second.url).then(() => false, () => true), 'dsh web to stop');
});

test('downloaded from where it comes first and has its version: a mirror behind npm’s own passed over; none answering, npm as it is', async () => {
	const { DSH_VERSION, fastestRegistry } = await import('./deepseek-account.mjs');
	const answers = (table) => async (url) => {
		const [ms, versions] = table[new URL(url).host];
		await new Promise((done) => setTimeout(done, ms));
		if (!versions) throw new Error('offline');
		return new Response(JSON.stringify({ versions }), { status: 200 });
	};
	const mirror = { id: 'npmmirror', url: 'https://registry.npmmirror.com' };
	const npm = { id: 'npmjs', url: 'https://registry.npmjs.org/' };
	const has = { [DSH_VERSION]: {} };
	assert.equal(await fastestRegistry([mirror, npm], { fetchImpl: answers({ 'registry.npmmirror.com': [5, has], 'registry.npmjs.org': [60, has] }) }), mirror);
	assert.equal(await fastestRegistry([mirror, npm], { fetchImpl: answers({ 'registry.npmmirror.com': [5, { '0.1.0': {} }], 'registry.npmjs.org': [60, has] }) }), npm);
	assert.equal(await fastestRegistry([mirror, npm], { fetchImpl: answers({ 'registry.npmmirror.com': [5, null], 'registry.npmjs.org': [5, null] }) }), null);
});
