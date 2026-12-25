import assert from 'node:assert/strict';
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

import { AiServices, backupFileOf, CODEX_KEY_ENV, OPENCODE_KEY_ENV, migrateSettings, piProviderOf, piProvidersIn, servicesIn } from './ai-services.mjs';
import { fakeService } from '../../../../tests/e2e/fake-agents/fake-service.mjs';

// 设置 › AI › 服务 (ai-services.mjs): one list of services, each tried by the three APIs, used by every AI that speaks
// what it speaks. The services are stand-ins on this machine (tests/e2e/fake-agents/fake-service.mjs): nothing is
// asked of the network.

async function settingsAt(t, initial = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'ai-services-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const file = join(folder, '.retainnote-settings.json');
	await writeFile(file, JSON.stringify(initial));
	return { file, services: new AiServices(file), saved: async () => JSON.parse(await readFile(file, 'utf8')) };
}

async function stand(t, options) {
	const service = await fakeService(options);
	t.after(() => service.close());
	return service;
}

test('settings of before taken in once: Claude Code’s service, pi’s keys and Codex’s services one list, the same address and key once, each AI on what it used', async (t) => {
	const before = {
		panelModels: {
			provider: 'deepseek',
			services: { deepseek: { apiKey: 'sk-ds', main: 'deepseek-v4-pro', fast: 'deepseek-flash' }, kimi: { apiKey: '' }, custom: { apiKey: 'sk-mine', baseUrl: 'http://127.0.0.1:9/anthropic' } },
			pi: { provider: 'moonshotai-cn', keys: { deepseek: 'sk-ds', 'moonshotai-cn': 'sk-kimi' } },
			codex: { last: 'codex-ab12cd34', services: [{ id: 'codex-ab12cd34', preset: 'openrouter', name: '路由', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or', model: 'openai/gpt-5', models: ['openai/gpt-5', 'anthropic/claude'] }] },
		},
		cheapModel: { use: 'service', service: 'pi:moonshotai-cn', model: 'kimi-k3' },
	};
	const { services, saved } = await settingsAt(t, before);
	const kept = await services.kept();
	assert.deepEqual(kept.services.map((entry) => [entry.id, entry.preset, entry.legacy]), [
		['codex-ab12cd34', 'openrouter', []],
		['svc-deepseek', 'deepseek', ['claude:deepseek', 'pi:deepseek']],
		['svc-custom', 'custom', ['claude:custom']],
		['svc-moonshot', 'moonshot', ['pi:moonshotai-cn']],
	]);
	const deepseek = kept.services.find((entry) => entry.id === 'svc-deepseek');
	assert.deepEqual([deepseek.apiKey, deepseek.anthropicUrl, deepseek.keyStyle, deepseek.model, deepseek.fast], ['sk-ds', 'https://api.deepseek.com/anthropic', 'x-api-key', 'deepseek-v4-pro', 'deepseek-flash']);
	assert.deepEqual(deepseek.protocols, { chat: true, responses: false, anthropic: true });
	assert.deepEqual(kept.services.find((entry) => entry.id === 'codex-ab12cd34').protocols, { chat: true, responses: true, anthropic: true });
	assert.deepEqual(kept.last, { codex: { service: 'codex-ab12cd34' }, claude: { service: 'svc-deepseek' }, pi: { service: 'svc-moonshot' } });
	// Written as now, the old shape gone; the cheap model's choice names the service it is now.
	const written = await saved();
	assert.equal(written.panelModels, undefined);
	assert.equal(written.aiServices.services.length, 4);
	assert.deepEqual(written.cheapModel, { use: 'service', service: 'svc-moonshot', model: 'kimi-k3' });
	assert.deepEqual(servicesIn(written), kept);
	// A migration of the migrated: nothing to do.
	assert.equal(migrateSettings(written), written);
	// The page: no key, ever.
	assert.doesNotMatch(JSON.stringify(await services.shown()), /sk-(ds|mine|kimi|or)/u);
});

test('three services of three kinds: each tried by the three APIs, saved with what it speaks and the models it lists; the AIs that can use each', async (t) => {
	const { services, saved } = await settingsAt(t);
	const chat = await stand(t, { name: '只有 chat', key: 'k-chat', models: ['c-1', 'c-2'] });
	const responses = await stand(t, { name: 'responses 家', chat: true, responses: true, key: 'k-resp', models: ['r-1'] });
	const anthropic = await stand(t, { name: 'anthropic 家', chat: false, anthropic: true, key: 'k-ant', keyStyle: 'x-api-key', models: ['a-1'], list: false });

	// Tried, not saved: what each API said.
	const tried = await services.check({ preset: 'custom', name: '甲', baseUrl: chat.base, apiKey: 'k-chat' });
	assert.equal(tried.model, 'c-1');
	assert.deepEqual(tried.models, ['c-1', 'c-2']);
	assert.deepEqual([tried.protocols.chat.ok, tried.protocols.responses.ok, tried.protocols.anthropic.ok], [true, false, false]);
	assert.match(tried.protocols.responses.why, /没有这个接口（POST \/v1\/responses 回答 404）/u);
	assert.deepEqual(tried.usedBy, ['pi', 'opencode']);
	assert.equal((await saved()).aiServices, undefined);

	const one = await services.save({ preset: 'custom', name: '甲', baseUrl: chat.base, apiKey: 'k-chat' });
	const two = await services.save({ preset: 'custom', name: '乙', baseUrl: responses.base, apiKey: 'k-resp' });
	// One that lists none: a model typed by hand; its key taken as x-api-key (Claude Code's ANTHROPIC_API_KEY).
	await assert.rejects(services.save({ preset: 'custom', name: '丙', baseUrl: anthropic.base, apiKey: 'k-ant' }), /没有列出模型：在「手填的模型」里填一个再检查/u);
	const three = await services.save({ preset: 'custom', name: '丙', baseUrl: anthropic.base, apiKey: 'k-ant', extraModels: 'a-1' });
	const shown = await services.shown();
	const byName = Object.fromEntries(shown.services.map((entry) => [entry.name, entry]));
	assert.deepEqual(byName.甲.protocols, { chat: true, responses: false, anthropic: false });
	assert.deepEqual(byName.乙.protocols, { chat: true, responses: true, anthropic: false });
	assert.deepEqual(byName.丙.protocols, { chat: false, responses: false, anthropic: true });
	assert.deepEqual([byName.甲.usedBy, byName.乙.usedBy, byName.丙.usedBy], [['pi', 'opencode'], ['codex', 'pi', 'opencode'], ['claude', 'pi', 'opencode']]);
	assert.equal(byName.丙.keyStyle, 'x-api-key');
	// What is not to talk with (an embedding model) left out of what it listed.
	assert.deepEqual(byName.甲.models, ['c-1', 'c-2']);
	assert.deepEqual(byName.丙.choices, ['a-1']);
	assert.equal(byName.甲.hasKey, true);
	assert.doesNotMatch(JSON.stringify(shown), /k-(chat|resp|ant)/u);
	assert.ok([one.saved, two.saved, three.saved].every((id) => /^svc-[0-9a-f]{8}$/u.test(id)));

	// Each AI's menu: only the services it can use.
	assert.deepEqual((await services.forAgent('claude')).services.map((entry) => entry.name), ['丙']);
	assert.deepEqual((await services.forAgent('codex')).services.map((entry) => entry.name), ['乙']);
	assert.deepEqual((await services.forAgent('pi')).services.map((entry) => entry.name), ['甲', '乙', '丙']);
	assert.deepEqual((await services.forAgent('opencode')).services.map((entry) => entry.name), ['甲', '乙', '丙']);
	assert.deepEqual((await services.forAgent('pi')).services[0].models, [{ value: `${one.saved}/c-1`, name: 'c-1' }, { value: `${one.saved}/c-2`, name: 'c-2' }]);
	assert.deepEqual((await services.forAgent('deepseek-harness')).services, []);
	// Not one an AI cannot use.
	await assert.rejects(services.use('codex', one.saved), /没有 Codex 能用的接口/u);
});

test('a service none of the three works with is not saved, what each said given; a key it refuses said so', async (t) => {
	const { services } = await settingsAt(t);
	const nothing = await stand(t, { chat: false, models: ['m'] });
	await assert.rejects(services.save({ preset: 'custom', name: '空', baseUrl: nothing.base, apiKey: 'k' }), (error) => error.statusCode === 409 && /三种接口都用不了，没有保存：Chat Completions 没有这个接口/u.test(error.message));
	const keyed = await stand(t, { key: 'right' });
	await assert.rejects(services.check({ preset: 'custom', name: '锁', baseUrl: keyed.base, apiKey: 'wrong' }), /锁 不认这个 key/u);
	await assert.rejects(services.save({ preset: 'deepseek', name: 'x', baseUrl: keyed.base }), /要填 API key/u);
	await assert.rejects(services.save({ preset: 'custom', baseUrl: 'ftp://x' }), /接口地址要以 http:\/\/ 或 https:\/\/ 开头/u);
});

test('what each AI is started with on a service, the model wanted or the one used last; two services at once; a service deleted said so', async (t) => {
	const { services } = await settingsAt(t);
	const open = await stand(t, { chat: true, responses: true, anthropic: true, key: 'k-open', models: ['m-1', 'm-2'] });
	const other = await stand(t, { chat: true, key: 'k-other', models: ['o-1'] });
	const { saved: a } = await services.save({ preset: 'custom', name: '全能', baseUrl: open.base, apiKey: 'k-open', fast: 'm-2' });
	const { saved: b } = await services.save({ preset: 'custom', name: '另一家', baseUrl: other.base, apiKey: 'k-other' });

	// Their own setting: nothing given.
	assert.deepEqual(await services.start('claude', null), { env: {}, models: null });
	assert.deepEqual(await services.start('codex', 'codex-own'), { env: {}, models: null });

	const claude = await services.start('claude', a, 'm-1');
	assert.equal(claude.env.ANTHROPIC_BASE_URL, open.anthropic);
	assert.deepEqual([claude.env.ANTHROPIC_AUTH_TOKEN, claude.env.ANTHROPIC_API_KEY, claude.env.ANTHROPIC_MODEL, claude.env.ANTHROPIC_DEFAULT_HAIKU_MODEL], ['k-open', '', 'm-1', 'm-2']);
	assert.deepEqual(claude.models, { id: a, name: '全能', preset: 'custom', choices: [{ value: 'm-1', name: 'm-1' }, { value: 'm-2', name: 'm-2' }], current: 'm-1' });

	const codex = await services.start('codex', a, 'm-2');
	assert.deepEqual(JSON.parse(codex.env.CODEX_CONFIG), { model: 'm-2', model_providers: { retainnote: { name: '全能', base_url: open.base, wire_api: 'responses', env_key: CODEX_KEY_ENV } } });
	assert.equal(codex.env[CODEX_KEY_ENV], 'k-open');
	// Codex cannot use a service of Chat Completions only.
	await assert.rejects(services.start('codex', b), (error) => error.statusCode === 409 && /没有 Codex 能用的接口/u.test(error.message));

	const pi = await services.start('pi', b);
	assert.deepEqual(pi.env, { RETAINNOTE_PI_SERVICE: b, RETAINNOTE_PI_MODEL: `${b}/o-1` });
	assert.equal(pi.models.current, `${b}/o-1`);
	assert.doesNotMatch(JSON.stringify(pi.env), /k-other/u);

	const opencode = await services.start('opencode', a, 'retainnote/m-2');
	const config = JSON.parse(opencode.env.OPENCODE_CONFIG_CONTENT);
	assert.deepEqual(config.provider.retainnote, { npm: '@ai-sdk/openai-compatible', name: '全能', options: { baseURL: open.base, apiKey: `{env:${OPENCODE_KEY_ENV}}` }, models: { 'm-1': { name: 'm-1' }, 'm-2': { name: 'm-2' } } });
	assert.equal(config.model, 'retainnote/m-2');
	assert.equal(opencode.env[OPENCODE_KEY_ENV], 'k-open');

	// A new conversation: on the one its AI used last, with the model used last.
	await services.use('pi', a, `${a}/m-2`);
	assert.deepEqual(await services.last('pi'), { service: a, model: 'm-2' });
	assert.equal((await services.start('pi', null)).env.RETAINNOTE_PI_MODEL, `${a}/m-2`);
	assert.equal((await services.start('pi', b)).env.RETAINNOTE_PI_MODEL, `${b}/o-1`);
	assert.equal((await services.start('claude', 'claude-account')).models, null);

	// Hidden from the menu: not offered (the default stays).
	await services.update(a, { hidden: ['m-2'] });
	assert.deepEqual((await services.forAgent('codex')).services[0].models.map((entry) => entry.name), ['m-1']);

	// Deleted: a conversation on it says so (by the name it kept), not put on another; new ones begin on the AI's own.
	await services.remove(a);
	await assert.rejects(services.start('claude', a, 'm-1', { named: '全能' }), (error) => error.statusCode === 409 && error.message === '这个对话用的服务「全能」已经删掉了：在模型菜单里换一个');
	assert.deepEqual(await services.last('pi'), { service: 'pi-own' });
});

test('added on an AI’s page: that AI’s alone; given to another with the key saved (「用已存的 key」, or the same key typed again: one service); taken from one, the others keep it; the key gone once none has it', async (t) => {
	const { services, saved } = await settingsAt(t);
	const both = await stand(t, { chat: true, anthropic: true, key: 'k-both', models: ['b-1'] });
	const chatOnly = await stand(t, { chat: true, key: 'k-chat', models: ['c-1'] });
	const { saved: id } = await services.save({ preset: 'custom', name: '两样', baseUrl: both.base, apiKey: 'k-both', kind: 'claude' });
	assert.deepEqual((await saved()).aiServices.services[0].kinds, ['claude']);
	assert.deepEqual((await services.shown()).services[0].usedBy, ['claude']);
	assert.deepEqual((await services.shown()).services[0].able, ['claude', 'pi', 'opencode']);
	assert.deepEqual((await services.forAgent('pi')).services, []);
	assert.equal(await services.usable('pi', id), false);
	await assert.rejects(services.use('pi', id), /pi 没有加「两样」/u);
	await assert.rejects(services.start('pi', id), /已经删掉了/u);
	// One Claude Code cannot use: not saved for it, said why.
	await assert.rejects(services.save({ preset: 'custom', name: '只有 chat', baseUrl: chatOnly.base, apiKey: 'k-chat', kind: 'claude' }), (error) => error.statusCode === 409 && /Claude Code 用不了「只有 chat」：Claude Code 要 Anthropic Messages，它没有/u.test(error.message));
	assert.equal((await saved()).aiServices.services.length, 1);

	// Given to pi with its key as saved; the same key at the same address typed again for OpenCode: the same service.
	await services.addTo(id, 'pi');
	const again = await services.save({ preset: 'custom', name: '又一个', baseUrl: both.base, apiKey: 'k-both', kind: 'opencode' });
	assert.equal(again.saved, id);
	assert.equal((await saved()).aiServices.services.length, 1);
	assert.deepEqual((await saved()).aiServices.services[0].kinds, ['claude', 'pi', 'opencode']);
	assert.equal((await saved()).aiServices.services[0].name, '两样');
	await assert.rejects(services.addTo(id, 'codex'), /Codex 用不了「两样」：Codex 要 Responses，它没有/u);

	// Taken from Claude Code: pi and OpenCode keep it; Claude Code's new conversations on its own setting.
	await services.use('claude', id);
	const taken = await services.remove(id, 'claude');
	assert.equal(taken.gone, false);
	assert.deepEqual(taken.services[0].usedBy, ['pi', 'opencode']);
	assert.deepEqual(await services.last('claude'), { service: 'claude-account' });
	await services.remove(id, 'pi');
	const last = await services.remove(id, 'opencode');
	assert.equal(last.gone, true);
	assert.deepEqual((await saved()).aiServices.services, []);
	assert.doesNotMatch(JSON.stringify(await saved()), /k-both/u);
});

test('configured on an AI’s page (save only): for that AI, only by an API it speaks; the same key and address again for another AI: the same service, the API added', async (t) => {
	const { services, saved } = await settingsAt(t);
	const at = await stand(t, { chat: true, responses: true, key: 'k-cfg', models: ['m'] });
	await assert.rejects(services.configure({ preset: 'custom', name: '甲', baseUrl: at.base, apiKey: 'k-cfg', protocols: { chat: true }, kind: 'claude' }), (error) => error.statusCode === 409 && /Claude Code 用不了「甲」：Claude Code 要 Anthropic Messages/u.test(error.message));
	const { saved: id } = await services.configure({ preset: 'custom', name: '甲', baseUrl: at.base, apiKey: 'k-cfg', protocols: { chat: true }, kind: 'opencode' });
	assert.deepEqual((await saved()).aiServices.services[0].kinds, ['opencode']);
	// Nothing asked of it (save only).
	assert.equal(at.log.length, 0);
	const again = await services.configure({ preset: 'custom', name: '又是甲', baseUrl: at.base, apiKey: 'k-cfg', protocols: { responses: true }, kind: 'codex' });
	assert.equal(again.saved, id);
	const [one] = (await saved()).aiServices.services;
	assert.deepEqual([one.name, one.kinds, one.protocols], ['甲', ['codex', 'opencode'], { chat: true, responses: true, anthropic: false }]);
	// Changed from Codex's page: its AIs as they were.
	await services.configure({ id, name: '甲二', kind: 'codex' });
	assert.deepEqual((await saved()).aiServices.services[0].kinds, ['codex', 'opencode']);
	assert.equal((await saved()).aiServices.services.length, 1);
});

test('one saved before AIs were said (no kinds): every AI that can uses it; taken from one, the others still', async (t) => {
	const any = await stand(t, { chat: true, anthropic: true, key: 'k-any', models: ['m'] });
	const { services, saved } = await settingsAt(t, { aiServices: { services: [{ id: 'svc-old', preset: 'custom', name: '旧的', baseUrl: any.base, anthropicUrl: any.anthropic, apiKey: 'k-any', protocols: { chat: true, anthropic: true }, models: ['m'] }], last: {} } });
	assert.deepEqual((await services.shown()).services[0].usedBy, ['claude', 'pi', 'opencode']);
	// Changed from one AI's page: still every AI's.
	await services.save({ id: 'svc-old', name: '旧的', kind: 'claude' });
	assert.equal((await saved()).aiServices.services[0].kinds, undefined);
	await services.remove('svc-old', 'pi');
	assert.deepEqual((await saved()).aiServices.services[0].kinds, ['claude', 'opencode']);
});

test('its models listed again (刷新模型); one that lists none said so', async (t) => {
	const { services } = await settingsAt(t);
	const service = await stand(t, { models: ['x-1'] });
	const { saved } = await services.save({ preset: 'custom', name: '会变', baseUrl: service.base, apiKey: 'k' });
	assert.deepEqual((await services.shown()).services[0].models, ['x-1']);
	const quiet = await stand(t, { list: false, models: ['y'] });
	const { saved: none } = await services.save({ preset: 'custom', name: '不列', baseUrl: quiet.base, apiKey: 'k', model: 'y' });
	await assert.rejects(services.refresh(none), /没有列出模型/u);
	assert.equal((await services.refresh(saved)).listed, 1);
});

test('configure, catalog lookup and model testing are independent actions', async (t) => {
	const { services, saved } = await settingsAt(t);
	const provider = await stand(t, { responses: true, key: 'secret-service-key', models: ['listed-model'] });
	const draft = {
		baseUrl: provider.base, apiKey: 'secret-service-key', model: 'gpt-5.5', extraModels: ['gpt-5.5'],
		protocols: { chat: false, responses: true, anthropic: false },
	};
	await assert.rejects(services.configure({ baseUrl: provider.base }), /请至少选择一种接口/u);
	const catalog = await services.models({ ...draft, protocol: 'responses' });
	assert.deepEqual(catalog, { ok: true, protocol: 'responses', models: ['listed-model'] });
	assert.deepEqual(provider.log.splice(0).map(({ method, path }) => [method, path]), [['GET', '/v1/models']]);
	assert.equal((await saved()).aiServices, undefined);

	const result = await services.configure(draft);
	const id = result.saved;
	const [entry] = result.services;
	assert.equal(provider.log.length, 0);
	assert.equal(entry.checked, null);
	assert.equal(entry.protocolsBy, 'author');
	assert.deepEqual(entry.usedBy, ['codex', 'pi']);
	assert.deepEqual(entry.models, []);
	assert.deepEqual(entry.choices, ['gpt-5.5']);
	assert.doesNotMatch(JSON.stringify(result), /secret-service-key/u);

	const refreshed = await services.refresh(id, 'responses');
	assert.deepEqual({ models: refreshed.models, listed: refreshed.listed, choices: refreshed.services[0].choices }, { models: ['listed-model'], listed: 1, choices: ['gpt-5.5', 'listed-model'] });
	assert.deepEqual(provider.log.splice(0).map(({ method, path, auth }) => [method, path, auth]), [['GET', '/v1/models', 'Bearer secret-service-key']]);
	const before = await saved();
	const rejected = await services.testModel({ id, protocol: 'responses', model: 'gpt-5.5' });
	assert.equal(rejected.code, 'model_unavailable');
	assert.equal(rejected.status, 404);
	assert.equal(rejected.model, 'gpt-5.5');
	const works = await services.testModel({ id, protocol: 'responses', model: 'listed-model' });
	assert.equal(works.ok, true);
	assert.match(works.answered, /listed-model/u);
	assert.deepEqual(provider.log.map(({ method, path, model }) => [method, path, model]), [
		['POST', '/v1/responses', 'gpt-5.5'], ['POST', '/v1/responses', 'listed-model'],
	]);
	// A saved one tried as it is and answering: that kept with it (its row no longer 「没测过」), nothing else changed.
	const after = await saved();
	assert.match(after.aiServices.services[0].checked, /^\d{4}-/u);
	assert.deepEqual({ ...after, aiServices: { ...after.aiServices, services: after.aiServices.services.map((entry) => ({ ...entry, checked: null })) } }, before);
});

test('a directory failure keeps the last directory and hand-entered models, and credential changes invalidate the old directory', async (t) => {
	const { file, saved } = await settingsAt(t);
	let answer = () => Response.json({ data: [{ id: 'listed-model' }] });
	const asked = [];
	const services = new AiServices(file, { fetch: async (url, options) => {
		asked.push([url, options]);
		return answer();
	} });
	const { saved: id } = await services.configure({
		baseUrl: 'https://service.test/api?tenant=t1', apiKey: 'secret-service-key', extraModels: ['manual'],
		protocols: { responses: true },
	});

	// Try the configured URL before the versioned fallback, preserving the tenant and the origin.
	let first = true;
	answer = () => {
		if (!first) return Response.json({ data: [{ id: 'listed-model' }] });
		first = false;
		return new Response('Not Found', { status: 404 });
	};
	assert.equal((await services.refresh(id, 'responses')).ok, true);
	assert.deepEqual(asked.splice(0).map(([url]) => url), [
		'https://service.test/api/models?tenant=t1', 'https://service.test/api/v1/models?tenant=t1',
	]);
	const before = await saved();
	answer = () => Response.json({ error: { message: 'Rejected secret-service-key' } }, { status: 401 });
	const refused = await services.refresh(id, 'responses');
	assert.equal(refused.code, 'unauthorized');
	assert.doesNotMatch(refused.why, /secret-service-key/u);
	assert.equal(asked.splice(0).length, 1);

	answer = () => new Response('<html>login</html>');
	assert.equal((await services.refresh(id, 'responses')).code, 'invalid_response');
	assert.equal(asked.splice(0).length, 1);
	answer = () => new Response('Not Found', { status: 404 });
	assert.equal((await services.refresh(id, 'responses')).code, 'unsupported');
	assert.equal(asked.splice(0).length, 2);
	answer = () => Response.redirect('https://elsewhere.test/models');
	assert.equal((await services.refresh(id, 'responses')).code, 'http_error');
	assert.equal(asked.length, 1);
	assert.equal(asked.pop()[1].redirect, 'manual');
	assert.deepEqual(await saved(), before);

	const edited = await services.configure({ id, apiKey: 'another-service-key' });
	assert.deepEqual(edited.services[0].models, []);
	assert.deepEqual(edited.services[0].extraModels, ['manual']);
	assert.equal(edited.services[0].checked, null);
	assert.equal(asked.length, 0);
});

test('Anthropic directory and test target its own versioned address with the configured auth', async (t) => {
	const { file } = await settingsAt(t);
	const asked = [];
	const services = new AiServices(file, { fetch: async (url, options) => {
		asked.push([url, options.headers]);
		return options.method === 'POST'
			? Response.json({ content: [{ type: 'text', text: 'good' }] })
			: Response.json({ data: [{ id: 'claude-test' }] });
	} });
	const draft = {
		preset: 'anthropic', anthropicUrl: 'https://messages.test/api/v1?tenant=t1', apiKey: 'secret-service-key',
		protocol: 'anthropic', model: 'claude-test',
	};
	assert.deepEqual((await services.models(draft)).models, ['claude-test']);
	assert.deepEqual(await services.testModel(draft), { ok: true, protocol: 'anthropic', model: 'claude-test', answered: 'good', keyStyle: 'x-api-key' });
	assert.deepEqual(asked.map(([url, headers]) => [url, headers['x-api-key'], headers['anthropic-version']]), [
		['https://messages.test/api/v1/models?tenant=t1', 'secret-service-key', '2023-06-01'],
		['https://messages.test/api/v1/messages?tenant=t1', 'secret-service-key', '2023-06-01'],
	]);
});

test('Responses must finish its stream before test success, and a refresh cannot write over changed settings', async (t) => {
	const { file } = await settingsAt(t);
	const event = (type) => `data: ${JSON.stringify({ type })}\n\n`;
	const { promise: catalog, resolve: reply } = Promise.withResolvers();
	const { promise: started, resolve: begin } = Promise.withResolvers();
	const services = new AiServices(file, { fetch: async (_url, { method }) => {
		if (method === 'POST') return new Response(event('response.created'), { headers: { 'content-type': 'text/event-stream' } });
		begin();
		return catalog;
	} });
	const { saved: id } = await services.configure({ baseUrl: 'https://service.test/v1', protocols: { responses: true } });
	assert.equal((await services.testModel({ id, protocol: 'responses', model: 'm' })).code, 'response_incomplete');
	const refresh = services.refresh(id, 'responses');
	const rejected = assert.rejects(refresh, { code: 'service-changed', statusCode: 409 });
	await started;
	await services.configure({ id, baseUrl: 'https://other.test/v1' });
	reply(Response.json({ data: [{ id: 'old-model' }] }));
	await rejected;
	assert.deepEqual((await services.shown()).services[0].models, []);
});

test('a service as pi’s provider: the API pi speaks to it by, its models with what pi’s catalog knows of them, its key taken as it is', async (t) => {
	const service = { id: 'svc-1', preset: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', anthropicUrl: 'https://api.deepseek.com/anthropic', apiKey: 'sk-$HOME', keyStyle: 'x-api-key', protocols: { chat: true, responses: false, anthropic: true }, models: ['deepseek-flash', 'other'], extraModels: [], hidden: [], model: '', fast: '', legacy: [] };
	const catalog = { deepseek: { 'deepseek-flash': { id: 'deepseek-flash', name: 'DeepSeek Flash', api: 'openai-completions', reasoning: true, input: ['text', 'image'], cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1_000_000, maxTokens: 384_000, compat: { thinkingFormat: 'deepseek' } } } };
	const provider = piProviderOf(service, catalog);
	assert.equal(provider.api, 'openai-completions');
	assert.equal(provider.baseUrl, 'https://api.deepseek.com');
	// pi reads `$NAME` as a variable: the key's own `$` doubled.
	assert.equal(provider.apiKey, 'sk-$$HOME');
	assert.deepEqual(provider.models[0], { id: 'deepseek-flash', name: 'DeepSeek Flash', reasoning: true, input: ['text', 'image'], cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1_000_000, maxTokens: 384_000, compat: { thinkingFormat: 'deepseek' } });
	assert.equal(provider.models[1].contextWindow, 128_000);
	// Anthropic's own: by its Messages API.
	assert.equal(piProviderOf({ ...service, preset: 'anthropic', protocols: { chat: true, responses: false, anthropic: true } }).api, 'anthropic-messages');
	assert.equal(piProviderOf({ ...service, protocols: { chat: false, responses: false, anthropic: false } }), null);

	const { file, services } = await settingsAt(t, { aiServices: { services: [service] } });
	await services.kept();
	assert.deepEqual((await piProvidersIn(file)).map(([id]) => id), ['svc-1']);
});

test('the settings of before copied once beside them (their keys with them, as private as they are) before they are first written as now; a migration cut off not done twice', async (t) => {
	const before = { panelModels: { provider: 'deepseek', services: { deepseek: { apiKey: 'sk-ds' } }, pi: { keys: { 'moonshotai-cn': 'sk-kimi' } } }, locale: 'zh-CN' };
	const { file, services, saved } = await settingsAt(t, before);
	await chmod(file, 0o600);
	await services.kept();
	const backup = backupFileOf(file);
	assert.equal(basename(backup), '.retainnote-before-services-settings.json');
	assert.deepEqual(JSON.parse(await readFile(backup, 'utf8')), before);
	assert.equal((await stat(backup)).mode & 0o777, (await stat(file)).mode & 0o777);
	// Windows chmod only toggles read-only. The source and backup modes must still match above.
	if (process.platform !== 'win32') assert.equal((await stat(backup)).mode & 0o777, 0o600);
	// Written in one go: the whole file put in place, nothing half-written left beside it.
	assert.deepEqual((await readdir(join(file, '..'))).filter((name) => name.endsWith('.tmp')), []);
	assert.equal((await saved()).panelModels, undefined);

	// Old settings again (put back by hand): the copy of the first stays as it was.
	await writeFile(file, JSON.stringify({ panelModels: { services: { kimi: { apiKey: 'sk-later' } } } }));
	await services.kept();
	assert.deepEqual(JSON.parse(await readFile(backup, 'utf8')), before);

	// Both there (a write of now with the old not let go): those of now kept as they are, the old not taken in again.
	const now = { aiServices: { services: [{ id: 'svc-1', preset: 'deepseek', baseUrl: 'https://api.deepseek.com', apiKey: 'sk-now', protocols: { chat: true } }], last: {} } };
	await writeFile(file, JSON.stringify({ ...now, panelModels: before.panelModels }));
	const kept = await services.kept();
	assert.deepEqual(kept.services.map((entry) => entry.id), ['svc-1']);
	assert.deepEqual(await saved(), now);
});
