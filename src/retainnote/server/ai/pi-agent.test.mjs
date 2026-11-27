import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { openGeneratedFile } from '@blog/agents/attachments.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { AppearanceSettings } from '../appearance-settings.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { AgentSettings } from './agent-settings.mjs';
import { AiSettings } from './ai-settings.mjs';
import { assembleAi } from './assemble.mjs';
import { retainnoteChatPage, retainnoteTell } from './retainnote-agents.mjs';
import { piInProcess } from './pi-agent.mjs';
import { READ_ONLY_ENV } from '@blog/agents/inline-ai.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';

const REPORT_REQUEST = '把这次计算整理成 PDF 和 CSV';
const REPORT_PDF = new URL('../../../../tests/e2e/fixtures/office/report.pdf', import.meta.url);
const REPORT_CSV = 'step,energy\n1,-76.41\n';
const quoteShell = (value) => `'${value.replaceAll("'", "'\\''")}'`;

/**
 * A service as OpenAI's chat completions (streamed): asked to run something, it calls pi's shell tool, then says what
 * that printed; else it says what it was told last. A key other than `good` is refused.
 */
async function fakeService(t, picturePath = '') {
	const asked = [];
	const toolsets = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const piece of request) body += piece;
		const { messages, tools } = JSON.parse(body);
		asked.push(messages);
		toolsets.push(tools);
		if (request.headers.authorization !== 'Bearer good') {
			response.writeHead(401, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ error: { message: 'invalid api key' } }));
			return;
		}
		const last = messages.at(-1);
		const said = typeof last.content === 'string' ? last.content : last.content?.map?.((part) => part.text ?? '').join('') ?? '';
		const text = (message) => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? ''));
		// Too long for it, past what it was said to hold: refused as opencode-go refuses, in no words of overflow.
		// pi's summaries asked for (what is compacted; the start of a turn cut through), as pi words them.
		const summarizing = /<conversation>|^# Conversation/mu.test(said);
		if (!summarizing && said.includes('再来') && messages.some((message) => message.role === 'user' && text(message).includes('很长'))) {
			response.writeHead(400, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ error: { message: 'The request contains invalid parameters.', type: 'invalid_request_error' } }));
			return;
		}
		// Refused for what is said (not for its size, not to be tried again by pi itself).
		if (said.includes('服务坏了')) {
			response.writeHead(400, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ error: { message: 'bad request', type: 'invalid_request_error' } }));
			return;
		}
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		// Each answer says what it used (the context counted from it): much, after 很长.
		const used = said.includes('很长') && !summarizing ? 230_000 : 1200;
		const chunk = (delta, finish = null) => response.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm1', choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: used, completion_tokens: 30, total_tokens: used + 30 } } : {}) })}\n\n`);
		const call = (name, args) => {
			chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${asked.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
			chunk({}, 'tool_calls');
		};
		const promptAt = messages.findLastIndex((message) => message.role === 'user');
		const report = promptAt >= 0 && text(messages[promptAt]).includes(REPORT_REQUEST);
		const reportTools = report ? messages.slice(promptAt + 1).filter((message) => message.role === 'tool') : [];
		if (summarizing) {
			chunk({ role: 'assistant', content: '## 目标\n之前聊过的要点。' });
			chunk({}, 'stop');
		} else if (report && reportTools.length === 0) call('invoke_capability', { id: 'files.workspace', args: {} });
		else if (report && reportTools.length === 1) {
			const { path } = JSON.parse(said);
			call('bash', { command: `cp report-fixture.pdf ${quoteShell(join(path, 'report.pdf'))} && printf %s ${quoteShell(REPORT_CSV)} > ${quoteShell(join(path, 'results.csv'))}` });
		} else if (report && reportTools.length <= 3) {
			call('invoke_capability', { id: 'files.show', args: { path: reportTools.length === 2 ? 'report.pdf' : 'results.csv' } });
		} else if (report) {
			chunk({ role: 'assistant', content: '报告已生成。' });
			chunk({}, 'stop');
		} else if (last.role === 'user' && said.includes('运行')) call('bash', { command: 'echo "mark=$RETAINNOTE_MARK"' });
		else if (last.role === 'user' && said.includes('读页面')) call('read_page', { slug: 'note-a' });
		else if (last.role === 'user' && said.includes('看图')) call('show_picture', { path: picturePath, caption: '一张图' });
		else if (last.role === 'user' && said.includes('推上去')) call('bash', { command: 'git -C . push origin main' });
		else if (last.role === 'user' && said.includes('删掉旧的')) call('bash', { command: 'cd . && rm -rf old-notes' });
		else if (last.role === 'user' && said.includes('分头')) call('subagent', { tasks: [{ agent: 'scout', task: '找认证代码' }, { agent: 'planner', task: '定计划' }] });
		else if (last.role === 'user' && said === 'list fixture capability') call('list_capabilities', { id: 'fixture.read' });
		else if (last.role === 'user' && said === 'call fixture capability') call('invoke_capability', { id: 'fixture.read', args: {} });
		else if (last.role === 'user' && said === 'change fixture capability') call('invoke_capability', { id: 'fixture.write', args: { value: 'next' } });
		else if (last.role === 'user' && said === 'discover settings') call('list_capabilities', { id: 'settings.read' });
		else if (last.role === 'user' && said === 'read settings') call('invoke_capability', { id: 'settings.read', args: {} });
		else if (last.role === 'user' && said === 'set dark theme') call('invoke_capability', { id: 'settings.set_theme', args: { theme: 'dark' } });
		else if (last.role === 'user' && said === 'find output folder') call('invoke_capability', { id: 'files.workspace', args: {} });
		else {
			// Slow, to be spoken to meanwhile.
			if (said.includes('慢慢说')) await new Promise((done) => setTimeout(done, 1500));
			chunk({ role: 'assistant', content: last.role === 'tool' ? `输出是 ${said.trim().slice(0, 200)}` : `收到：${said}` });
			chunk({}, 'stop');
		}
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => server.close());
	return { url: `http://127.0.0.1:${server.address().port}/v1`, asked, toolsets };
}

/** pi's own folder for the test: the service above its only model (with `model`'s fields), chosen. */
async function piFolder(cwd, url, key, model = {}) {
	const folder = join(cwd, 'pi');
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, 'models.json'), JSON.stringify({ providers: { fake: { baseUrl: url, api: 'openai-completions', apiKey: key, authHeader: true, models: [{ id: 'm1', name: 'm1', reasoning: false, ...model }] } } }));
	// What it keeps of the latest when it compacts: little (the test's words are few, its context said to be large).
	await writeFile(join(folder, 'settings.json'), JSON.stringify({ defaultProvider: 'fake', defaultModel: 'm1', compaction: { keepRecentTokens: 1 } }));
	return folder;
}

const until = (session, holds) =>
	new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`等不到：${holds}`)), 15000);
		const stop = session.subscribe(() => {
			if (!holds(session)) return;
			clearTimeout(timer);
			resolve();
			queueMicrotask(() => stop());
		});
	});

test('pi discovers live capabilities and binds approval and execution to its RetainNote session', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-capabilities-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const service = await fakeService(t);
	const env = { PATH: process.env.PATH, PI_CODING_AGENT_DIR: await piFolder(cwd, service.url, 'good') };
	const agent = { id: 'pi', name: 'pi', acp: 'pi-acp' };
	const verifiedSessions = [];
	let wrote = '';
	const capabilities = new CapabilityRegistry({
		approve: ({ id, context }) => context.requestApproval({ title: `Approve ${id}`, kind: 'edit' }),
	});
	const register = (version) => capabilities.register({
		id: 'fixture',
		version,
		operations: {
			read: {
				access: 'read',
				description: 'Read the fixture',
				inputSchema: { type: 'object', properties: {}, additionalProperties: false },
				execute(_args, { session }) {
					verifiedSessions.push(session);
					return { version };
				},
			},
			write: {
				access: 'write',
				description: 'Change the fixture',
				inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
				execute({ value }, { session }) {
					verifiedSessions.push(session);
					wrote = value;
					return { changed: true };
				},
			},
		},
	});
	let session;
	const sessions = new AgentSessions({
		binFolder: join(cwd, 'none'),
		env: process.env,
		inProcess: (environment) => piInProcess(environment, { capabilities, capabilityContext: () => session && { session } }),
	});
	t.after(() => sessions.closeAll());
	session = await sessions.start({ agent, cwd, env });
	const tell = async (text) => {
		session.prompt(text);
		await until(session, (s) => s.state === 'idle');
		return session.items.findLast((item) => item.kind === 'tool');
	};
	const system = () => JSON.stringify(service.asked.at(-1).find((message) => ['system', 'developer'].includes(message.role)));

	await tell('hello');
	assert.doesNotMatch(system(), /fixture\.read/u);
	assert.ok(service.toolsets.at(-1).some((tool) => tool.function.name === 'invoke_capability'));
	register(1);
	const listed = await tell('list fixture capability');
	assert.match(system(), /fixture\.read \(read\), fixture\.write \(write\)/u);
	assert.match(listed.content[0].content.text, /"inputSchema":/u);
	register(2);
	const read = await tell('call fixture capability');
	assert.equal(read.title, 'fixture.read');
	assert.equal(read.toolKind, 'read');
	assert.deepEqual(JSON.parse(read.content[0].content.text), { version: 2 });

	const change = tell('change fixture capability');
	await until(session, (s) => s.items.some((item) => item.kind === 'permission' && !item.chosen));
	const permission = session.items.findLast((item) => item.kind === 'permission');
	assert.equal(permission.title, 'Approve fixture.write');
	assert.equal(wrote, '');
	session.answer(permission.id, 'allow');
	const changed = await change;
	assert.equal(changed.status, 'completed');
	assert.equal(changed.rawInput, null);
	assert.equal(wrote, 'next');
	assert.deepEqual(verifiedSessions, [session, session]);

	capabilities.unregister('fixture');
	const unavailable = await tell('call fixture capability');
	assert.doesNotMatch(system(), /Enabled RetainNote capabilities/u);
	assert.equal(unavailable.status, 'failed');
	assert.equal(verifiedSessions.length, 2);
});

test('assembled Pi serves settings and a file workspace bound to the live conversation', async (t) => {
	process.env.PI_OFFLINE = '1';
	const root = await realpath(await mkdtemp(join(tmpdir(), 'pi-assembled-capabilities-')));
	const blogRoot = join(root, 'blog');
	await mkdir(blogRoot);
	const settingsFile = join(root, 'settings.json');
	const secret = 'test-settings-credential';
	await writeFile(settingsFile, JSON.stringify({
		ai: { provider: 'openai', model: 'fixture-vision' },
		embeddings: { model: 'fixture-embedding', baseUrl: 'https://hidden.example', apiKey: secret },
	}));
	const service = await fakeService(t);
	const ai = assembleAi({
		projectRoot: root,
		blogRoot,
		settingsFile,
		testing: true,
		agentSettings: new AgentSettings(settingsFile, { env: {} }),
		aiSettings: new AiSettings(settingsFile, { env: { OPENAI_API_KEY: secret } }),
		localeSettings: new LocaleSettings(settingsFile),
		appearanceSettings: new AppearanceSettings(settingsFile),
		embeddingSettings: new EmbeddingSettings(settingsFile),
		drive: { root: async () => null },
		programEnv: () => ({}),
		articleTitle: async () => null,
		warn: (message) => assert.fail(message),
	});
	t.after(async () => {
		ai.stop();
		await rm(root, { recursive: true, force: true, maxRetries: 5 });
	});
	const { conversations, capabilities, markDesktopTurn, inbox, undoCapabilitySetting } = ai.parts;
	assert.ok(capabilities.list().some(({ id }) => id === 'settings.read'));
	const env = {
		PATH: process.env.PATH,
		PI_CODING_AGENT_DIR: await piFolder(root, service.url, 'good'),
		RETAINNOTE_CONVERSATION: 'foreign-conversation',
	};
	const session = await conversations.start({ agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, cwd: blogRoot, env });
	const resultOf = async (prompt) => {
		session.prompt(prompt);
		await until(session, (current) => current.state === 'idle');
		const tool = session.items.findLast((item) => item.kind === 'tool');
		assert.equal(tool.status, 'completed', tool.content[0]?.content.text);
		return tool.content[0].content.text;
	};

	const listed = JSON.parse(await resultOf('discover settings'));
	assert.equal(listed.id, 'settings.read');
	assert.equal(listed.inputSchema.additionalProperties, false);
	const output = await resultOf('read settings');
	const settings = JSON.parse(output);
	assert.deepEqual(settings.imageModel, { provider: 'openai', model: 'fixture-vision', hasKey: true, keySaved: false });
	assert.deepEqual(settings.embeddings, { model: 'fixture-embedding', configured: true, keySaved: true });
	assert.ok(!output.includes(secret));
	assert.ok(!output.includes('hidden.example'));
	const { path } = JSON.parse(await resultOf('find output folder'));
	assert.equal(path, join(root, 'chats', session.id, 'ai', 'work'));
	assert.ok(existsSync(path));

	session.prompt('set dark theme');
	await until(session, (current) => current.state === 'idle');
	assert.equal(session.items.findLast((item) => item.kind === 'tool').status, 'failed');
	assert.equal((await capabilities.invoke('settings.read')).appearance.theme, 'system');

	session.prompt('set dark theme');
	markDesktopTurn(session, true);
	await until(session, (current) => current.state === 'idle');
	assert.equal(session.items.findLast((item) => item.kind === 'tool').status, 'completed');
	assert.equal((await capabilities.invoke('settings.read')).appearance.theme, 'dark');
	const { items } = await inbox.list();
	const change = items.find((item) => item.kind === 'settings-change');
	assert.ok(change);
	await undoCapabilitySetting(change.key);
	assert.equal((await capabilities.invoke('settings.read')).appearance.theme, 'system');

	// The model stand-in drives the actual in-process Pi, capability registry and session store.
	await copyFile(REPORT_PDF, join(blogRoot, 'report-fixture.pdf'));
	const published = [];
	const stop = session.subscribe((event) => {
		if (event.type === 'item' && event.item.kind === 'attachment') published.push(event.item);
	});
	try {
		session.prompt(REPORT_REQUEST);
		markDesktopTurn(session, true);
		await until(session, (current) => current.state === 'idle');
	} finally {
		stop();
	}
	assert.match(JSON.stringify(service.asked.find((messages) => messages.some((message) => message.role === 'user' && JSON.stringify(message.content).includes(REPORT_REQUEST)))?.[0]), /files\.workspace first[\s\S]+files\.show/u);
	assert.deepEqual(published.map(({ name }) => name), ['report.pdf', 'results.csv']);
	assert.equal(session.items.findLast((item) => item.kind === 'message').text, '报告已生成。');
	ai.stop();
	const store = new ChatStore(join(root, 'chats'));
	const saved = await store.read(session.id);
	assert.deepEqual(saved.items.filter((item) => item.kind === 'attachment'), published);
	for (const item of published) {
		const { handle } = await openGeneratedFile(store.page(session.id), item);
		try {
			assert.deepEqual(await handle.readFile(), item.name === 'report.pdf' ? await readFile(REPORT_PDF) : Buffer.from(REPORT_CSV));
		} finally {
			await handle.close();
		}
	}
});

test('pi in this process: no process started; words and a command (in the RetainNote’s environment) as an adapter’s; gone on with after a restart; a service that refuses, said', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-agent-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	await mkdir(join(cwd, 'blog', 'note-a'), { recursive: true });
	await writeFile(join(cwd, 'blog', 'note-a', 'index.md'), "---\ntitle: '甲'\npubDate: '2026-10-20'\ndraft: true\n---\n\n甲的正文。\n");
	const picturePath = join(cwd, 'plot.png');
	await writeFile(picturePath, 'png');
	const service = await fakeService(t, picturePath);
	const agent = { id: 'pi', name: 'pi', acp: 'pi-acp' };
	const env = { PATH: process.env.PATH, PI_CODING_AGENT_DIR: await piFolder(cwd, service.url, 'good'), RETAINNOTE_MARK: 'retainnote' };
	const store = new ChatStore(join(cwd, 'chats'), { page: retainnoteChatPage });
	// No adapter there to start: binFolder has none. Told where the author is as the RetainNote tells it (retainnote-agents.mjs).
	const first = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess, store, tell: retainnoteTell });
	const session = await first.start({ agent, cwd, env });
	assert.equal(session.state, 'idle');
	assert.deepEqual(session.summary().configOptions.find((option) => option.id === 'model').currentValue, 'fake/m1');

	// Where the author is: in its system prompt for this run, and a line of it with what was said (told once in the
	// system prompt, it was lost after a long run).
	session.prompt('你好', { article: { title: '甲', path: 'note-a/index.md' } });
	await until(session, (s) => s.state === 'idle');
	assert.match(session.items.at(-1).text, /^收到：你好\n\n<retainnote-context>\n.*\n当前打开的文章：《甲》，文件 note-a\/index\.md\n<\/retainnote-context>$/u);
	const system = service.asked.at(-1).find((message) => message.role === 'system' || message.role === 'developer');
	assert.match(JSON.stringify(system), /当前打开的文章：《甲》/u);
	// Its thinking asked for in Chinese, every run.
	assert.match(JSON.stringify(system), /思考过程.*也一律用简体中文写/u);
	// The RetainNote's operations named as its own tools, every run (told the retainnote command, it ran that in its shell).
	assert.match(JSON.stringify(system), /RetainNote 的页面操作你都有现成的工具，直接调用：.*check_page.*你不要在 bash 里跑 retainnote 命令/u);
	// How much of the context is used.
	assert.ok(session.usage?.used >= 1200, `用量：${JSON.stringify(session.usage)}`);

	// The RetainNote's operations are its tools: a page read, named as the panel names it.
	session.prompt('读页面');
	await until(session, (s) => s.state === 'idle');
	const read = session.items.filter((item) => item.kind === 'tool').at(-1);
	assert.equal(read.title, '读页面 note-a');
	assert.equal(read.toolKind, 'read');
	assert.match(session.items.at(-1).text, /甲的正文/u);
	// A picture shown to the author: in its words.
	session.prompt('看图');
	await until(session, (s) => s.state === 'idle');
	assert.ok(session.items.some((item) => item.kind === 'message' && item.text.includes(`![一张图](${picturePath})`)));
	// Spoken to while it works: taken once its step is done, the turn going on.
	assert.equal(session.summary().canSteer, true);
	session.prompt('慢慢说');
	await until(session, (s) => s.state === 'running');
	await new Promise((done) => setTimeout(done, 300));
	session.steer('插一句');
	await until(session, (s) => s.state === 'idle');
	assert.equal(session.items.filter((item) => item.kind === 'user').at(-1).text, '插一句');
	assert.ok(session.items.some((item) => item.kind === 'message' && item.text.includes('收到：插一句')), JSON.stringify(session.items.slice(-4)));

	session.prompt('运行一下');
	await until(session, (s) => s.state === 'idle');
	const run = session.items.find((item) => item.kind === 'tool' && item.toolKind === 'execute');
	assert.equal(run.title, 'echo "mark=$RETAINNOTE_MARK"');
	assert.equal(run.toolKind, 'execute');
	assert.equal(run.status, 'completed');
	assert.match(run.content[0].content.text, /mark=retainnote/u);
	assert.match(session.items.at(-1).text, /^输出是 .*mark=retainnote/u);
	first.closeAll();

	// After a restart: woken, pi's own session of before loaded, what was said there.
	const second = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess, store, tell: retainnoteTell });
	t.after(() => second.closeAll());
	const back = await second.find(session.id);
	await second.wake(back, { agent, env });
	back.prompt('还在吗');
	await until(back, (s) => s.state === 'idle');
	assert.equal(back.items.at(-1).text, '收到：还在吗');
	const told = service.asked.at(-1).map((message) => message.role);
	assert.ok(told.filter((role) => role === 'user').length >= 3, `pi 带上了之前说过的话：${told}`);

	// A key the service refuses: said where the answer would be.
	const refused = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess });
	t.after(() => refused.closeAll());
	const wrong = await refused.start({ agent, cwd, env: { ...env, PI_CODING_AGENT_DIR: await piFolder(join(cwd, 'wrong'), service.url, 'bad') } });
	wrong.prompt('你好');
	await until(wrong, (s) => s.state === 'idle');
	assert.match(wrong.items.at(-1).message ?? '', /401|invalid api key/u);
});

test('pi with a model said to hold a million: used by 272k at most; past 200k, a 400 is taken for too long — compacted, tried again once', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-budget-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const service = await fakeService(t);
	const agent = { id: 'pi', name: 'pi', acp: 'pi-acp' };
	const env = { PATH: process.env.PATH, PI_CODING_AGENT_DIR: await piFolder(cwd, service.url, 'good', { contextWindow: 1_048_576 }) };
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env });

	session.prompt('说得很长');
	await until(session, (s) => s.state === 'idle');
	assert.equal(session.usage?.size, 272_000);
	assert.ok(session.usage.used >= 230_000, JSON.stringify(session.usage));
	// Not compacted yet (below 256k).
	assert.equal(session.items.filter((item) => item.kind === 'compaction').length, 0);

	// Refused (400, no words of overflow): compacted, the same asked again, answered; not tried three times as it was.
	const before = service.asked.length;
	session.prompt('再来');
	await until(session, (s) => s.state === 'idle');
	const compacted = session.items.filter((item) => item.kind === 'compaction');
	assert.deepEqual(compacted.map((item) => item.status), ['completed']);
	assert.match(compacted[0].summary, /之前聊过的要点/u);
	// Answered after it (the service's words are what it was told last: the summary pi puts first).
	assert.equal(session.items.at(-1).kind, 'message');
	assert.match(session.items.at(-1).text, /^收到：/u);
	assert.equal(session.items.filter((item) => item.kind === 'error' || (item.kind === 'notice' && /再试/u.test(item.title))).length, 0, JSON.stringify(session.items.slice(-6)));
	// Refused once, summaries asked for, asked again: no request tried three times.
	const refused = service.asked.slice(before).filter((messages) => !/<conversation>|# Conversation/u.test(JSON.stringify(messages)));
	assert.equal(refused.length, 2, '被拒一次、压缩后再问一次');
});

/**
 * pi's subagent extension, as it reports (its `details`: each agent's messages and usage, as they come), without the
 * agents: two side by side, one calling a command, then done; the other failing.
 */
const FAKE_SUBAGENT = `
const usage = (input, output, turns, cost) => ({ input, output, cacheRead: 0, cacheWrite: 0, cost, contextTokens: input, turns });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export default function (pi) {
	pi.registerTool({
		name: 'subagent',
		label: 'Subagent',
		description: 'Delegate tasks to subagents.',
		parameters: { type: 'object', properties: { tasks: { type: 'array', items: { type: 'object', properties: { agent: { type: 'string' }, task: { type: 'string' } } } } } },
		async execute(_id, params, _signal, onUpdate) {
			const results = params.tasks.map(({ agent, task }) => ({ agent, agentSource: 'user', task, exitCode: -1, messages: [], stderr: '', usage: usage(0, 0, 0, 0) }));
			const report = (text) => onUpdate?.({ content: [{ type: 'text', text }], details: { mode: 'parallel', agentScope: 'user', projectAgentsDir: null, results: structuredClone(results) } });
			report('Parallel: 0/2 done, 2 running...');
			await wait(150);
			results[0].messages = [{ role: 'assistant', content: [{ type: 'text', text: '先搜一下。' }, { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'grep -rn auth src' } }] }];
			results[0].usage = usage(1500, 300, 1, 0.002);
			report('Parallel: 0/2 done, 2 running...');
			await wait(150);
			results[0].messages.push({ role: 'toolResult', toolCallId: 'c1', toolName: 'bash', content: [{ type: 'text', text: 'src/auth.ts:1' }], isError: false }, { role: 'assistant', content: [{ type: 'text', text: '认证代码在 src/auth.ts。' }] });
			results[0].usage = usage(3000, 500, 2, 0.004);
			results[0].exitCode = 0;
			results[1].messages = [{ role: 'assistant', content: [{ type: 'text', text: '' }] }];
			results[1].exitCode = 1;
			results[1].errorMessage = '模型拒绝了请求';
			report('Parallel: 1/2 done, 0 running...');
			return { content: [{ type: 'text', text: 'Parallel: 1/2 succeeded' }], details: { mode: 'parallel', agentScope: 'user', projectAgentsDir: null, results } };
		},
	});
}
`;

test('pi’s subagents (its subagent extension): each shown apart as it goes, what it is doing, its steps, how much; done or failed', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-subagents-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const service = await fakeService(t);
	const folder = await piFolder(cwd, service.url, 'good');
	await mkdir(join(folder, 'extensions'), { recursive: true });
	await writeFile(join(folder, 'extensions', 'fake-subagent.js'), FAKE_SUBAGENT);
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess, store: new ChatStore(join(cwd, 'chats')) });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, cwd, env: { PATH: process.env.PATH, PI_CODING_AGENT_DIR: folder } });
	const seen = [];
	const stop = session.subscribe(() => {
		const call = session.items.find((item) => item.kind === 'tool' && item.subagents);
		if (call) seen.push(structuredClone(call));
	});
	t.after(() => stop());
	session.prompt('分头去做');
	await until(session, (s) => s.state === 'idle');
	const call = session.items.find((item) => item.kind === 'tool' && item.subagents);
	assert.equal(call.title, '2 个子代理并行');
	// As it went: the scout calling its command, the planner not begun.
	const going = seen.find((item) => item.subagents[0].steps.length === 1 && item.subagents[0].status === 'running');
	assert.ok(going, JSON.stringify(seen.map((item) => item.subagents.map((agent) => agent.status))));
	assert.equal(going.subagents[0].doing, 'grep -rn auth src');
	assert.equal(going.subagents[0].tokens, 1800);
	assert.equal(going.subagents[1].status, 'waiting');
	assert.ok(seen.some((item) => item.subagents[0].status === 'waiting'));
	// Done: the scout's steps, what it said, how much; the planner failed, saying why.
	const [scout, planner] = call.subagents;
	assert.deepEqual({ name: scout.name, task: scout.task, status: scout.status, toolUses: scout.toolUses, turns: scout.turns, tokens: scout.tokens, cost: scout.cost, output: scout.output, doing: scout.doing }, { name: 'scout', task: '找认证代码', status: 'completed', toolUses: 1, turns: 2, tokens: 3500, cost: 0.004, output: '认证代码在 src/auth.ts。', doing: '' });
	assert.deepEqual(scout.steps, [{ title: 'grep -rn auth src', kind: 'execute', failed: false }]);
	assert.ok(scout.endedAt >= scout.startedAt);
	assert.equal(planner.status, 'failed');
	assert.equal(planner.error, '模型拒绝了请求');
	assert.equal(call.status, 'completed');
});

test('pi asks no one before a command, so the RetainNote does: a push refused, deleting a folder asked of the author first', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-risky-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	await mkdir(join(cwd, 'old-notes'));
	const service = await fakeService(t);
	const folder = await piFolder(cwd, service.url, 'good');
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess, store: new ChatStore(join(cwd, 'chats')) });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, cwd, env: { PATH: process.env.PATH, PI_CODING_AGENT_DIR: folder } });

	// A push: not done, nothing asked, the model told why.
	session.prompt('推上去');
	await until(session, (s) => s.state === 'idle');
	const pushed = session.items.find((item) => item.kind === 'tool' && item.rawInput?.command?.includes('push'));
	assert.equal(pushed.status, 'failed');
	assert.equal(session.items.some((item) => item.kind === 'permission'), false);
	assert.match(JSON.stringify(service.asked.at(-1).at(-1)), /推送由作者自己做/u);

	// A folder deleted: asked; said no, not done.
	session.prompt('删掉旧的');
	await until(session, (s) => s.items.some((item) => item.kind === 'permission' && !item.chosen));
	const asked = session.items.find((item) => item.kind === 'permission');
	assert.match(asked.title, /rm -rf old-notes.*会删掉文件夹/u);
	assert.deepEqual(asked.options.map((option) => option.optionId), ['allow', 'reject']);
	session.answer(asked.id, 'reject');
	await until(session, (s) => s.state === 'idle');
	assert.ok(existsSync(join(cwd, 'old-notes')));
	assert.equal(session.items.find((item) => item.kind === 'tool' && item.id === asked.toolCallId)?.status, 'failed');
	assert.match(JSON.stringify(service.asked.at(-1).at(-1)), /作者没有同意运行这条命令/u);

	// Asked again, allowed: done.
	session.prompt('删掉旧的');
	await until(session, (s) => s.items.some((item) => item.kind === 'permission' && !item.chosen));
	session.answer(session.items.findLast((item) => item.kind === 'permission').id, 'allow');
	await until(session, (s) => s.state === 'idle');
	assert.equal(existsSync(join(cwd, 'old-notes')), false);
});

test('pi that only reads (another AI looking at an answer): reading done; commands refused (deleting a folder too), nothing asked', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-read-only-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	await mkdir(join(cwd, 'old-notes'));
	const service = await fakeService(t);
	const folder = await piFolder(cwd, service.url, 'good');
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, cwd, env: { PATH: process.env.PATH, PI_CODING_AGENT_DIR: folder, [READ_ONLY_ENV]: '1' } });

	for (const [said, tool] of [['删掉旧的', 'rm -rf'], ['运行', 'echo']]) {
		session.prompt(said);
		await until(session, (s) => s.state === 'idle');
		const call = session.items.findLast((item) => item.kind === 'tool');
		assert.match(call.rawInput?.command ?? '', new RegExp(tool, 'u'));
		assert.equal(call.status, 'failed');
		assert.match(JSON.stringify(service.asked.at(-1).at(-1)), /这次只看不改/u);
	}
	assert.equal(session.items.some((item) => item.kind === 'permission'), false);
	assert.ok(existsSync(join(cwd, 'old-notes')));
	// Reading, done (the page not there: the RetainNote's answer, not a refusal).
	session.prompt('读页面');
	await until(session, (s) => s.state === 'idle');
	assert.doesNotMatch(JSON.stringify(service.asked.at(-1).at(-1)), /这次只看不改/u);
});

test('pi: a turn gone wrong, gone on with where it broke (重试): its broken answer not sent again, what was asked not said again', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-agent-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const service = await fakeService(t);
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, cwd, env: { PATH: process.env.PATH, PI_CODING_AGENT_DIR: await piFolder(cwd, service.url, 'good') } });

	session.prompt('服务坏了吗');
	await until(session, (s) => s.state === 'idle');
	assert.equal(session.items.at(-1).kind, 'error');
	session.again();
	await until(session, (s) => s.state === 'idle');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'message']);
	assert.match(session.items[1].text, /^收到：\[上一次回答中途出错或被停下了/u);
	// What the model was sent: what was asked once, then pi's word to go on; no answer between them (the broken one left out).
	const sent = service.asked.at(-1).filter((message) => message.role !== 'system' && message.role !== 'developer');
	const words = (message) => (typeof message.content === 'string' ? message.content : message.content.map((part) => part.text ?? '').join(''));
	assert.deepEqual(sent.map((message) => message.role), ['user', 'user']);
	assert.match(words(sent[0]), /^服务坏了吗/u);
	assert.match(words(sent[1]), /上一次回答中途出错或被停下了/u);
});

test('pi: gone back to before something said (回退): its session goes back along its tree, what came after not sent again', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-agent-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const service = await fakeService(t);
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent: { id: 'pi', name: 'pi', acp: 'pi-acp' }, cwd, env: { PATH: process.env.PATH, PI_CODING_AGENT_DIR: await piFolder(cwd, service.url, 'good') } });
	for (const said of ['第一句', '第二句', '第三句']) {
		session.prompt(said);
		await until(session, (s) => s.state === 'idle');
	}
	const second = session.items.filter((item) => item.kind === 'user')[1];
	const back = await sessions.rewind(session.id, second.id);
	assert.equal(back.text, '第二句');
	assert.deepEqual(session.items.map((item) => item.kind), ['user', 'message']);
	// pi went back itself: still going, not begun anew.
	assert.equal(session.state, 'idle');

	session.prompt('第四句');
	await until(session, (s) => s.state === 'idle');
	const sent = service.asked.at(-1).filter((message) => message.role === 'user');
	const words = (message) => (typeof message.content === 'string' ? message.content : message.content.map((part) => part.text ?? '').join(''));
	assert.deepEqual(sent.map((message) => words(message).split('\n')[0]), ['第一句', '第四句']);
});

test('pi: what each turn used said with its answer (its service’s tokens, the cost pi reckons from the model’s prices), noted for 用量', async (t) => {
	process.env.PI_OFFLINE = '1';
	const cwd = await realpath(await mkdtemp(join(tmpdir(), 'pi-agent-')));
	t.after(() => rm(cwd, { recursive: true, force: true }));
	const service = await fakeService(t);
	const agent = { id: 'pi', name: 'pi', acp: 'pi-acp' };
	// $1 a million tokens in, $2 out.
	const env = { PATH: process.env.PATH, PI_CODING_AGENT_DIR: await piFolder(cwd, service.url, 'good', { cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }) };
	const noted = [];
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, inProcess: piInProcess, usage: { record: (entry) => noted.push(entry) } });
	t.after(() => sessions.closeAll());
	const session = await sessions.start({ agent, cwd, env });
	session.prompt('你好');
	await until(session, (s) => s.state === 'idle');
	assert.equal(noted.length, 1);
	const [entry] = noted;
	assert.equal(entry.agent, 'pi');
	assert.equal(entry.model, 'fake/m1');
	assert.equal(entry.turn, true);
	assert.equal(entry.input + entry.cacheRead, 1200);
	assert.equal(entry.output, 30);
	assert.equal(entry.cost.toFixed(6), (1200 / 1e6 + 60 / 1e6).toFixed(6));
	// A command run in between: two answers, one turn.
	noted.length = 0;
	session.prompt('运行一下');
	await until(session, (s) => s.state === 'idle');
	assert.equal(noted.length, 1);
	assert.equal(noted[0].output, 60);
});
