import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { OpenCodeProgram, openCodeFolder } from '../../src/retainnote/server/ai/opencode-program.mjs';

// A local Chat Completions fixture decides which tool to call. OpenCode runs the real shell and
// RetainNote CLI. An exit code or a "completed" tool event alone does not prove the page was saved.
const body = '## 记录\n\n计划周三复核。记录为 13 条。\n\n原始值 $x^2$ 和 😀 必须保留。\n';
const edits = [{ old: '计划周三复核', new: '计划周四复核' }, { old: '记录为 13 条', new: '记录为 17 条' }];
const commands = [
	'create-page --slug qa-log --title qa-log --body "@body.md"',
	'read-page --slug qa-log',
	'edit-page --slug qa-log --edits "@edits.json"',
	'read-page --slug qa-log',
].map(command => 'node cli.cjs ' + command);

function responder(key) {
	return createServer(async (req, res) => {
		if (req.method !== 'POST' || req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer ' + key) {
			res.writeHead(403).end();
			return;
		}
		try {
			let raw = '';
			req.setEncoding('utf8');
			for await (const chunk of req) raw += chunk;
			const input = JSON.parse(raw);
			// Title/summary requests are not agent turns and may not ask for a tool.
			const step = input.messages.filter(message => message.role === 'tool').length;
			const command = input.tools?.some(tool => tool.function.name === 'shell') && commands[step];
			const message = command ? {
				role: 'assistant',
				tool_calls: [{ id: 'call_' + step, type: 'function', function: {
					name: 'shell', arguments: JSON.stringify({ command, description: 'RetainNote fixture ' + step }),
				} }],
			} : { role: 'assistant', content: '测试结束' };
			const base = { id: 'fixture-' + step, model: input.model, created: Math.floor(Date.now() / 1000) };
			const finish_reason = command ? 'tool_calls' : 'stop';
			if (!input.stream) {
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ ...base, object: 'chat.completion', choices: [{ index: 0, message, finish_reason }] }));
				return;
			}
			res.writeHead(200, { 'content-type': 'text/event-stream' });
			if (command) message.tool_calls[0].index = 0;
			for (const choice of [{ delta: message, finish_reason: null }, { delta: {}, finish_reason }]) {
				res.write('data: ' + JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, ...choice }] }) + '\n\n');
			}
			res.end('data: [DONE]\n\n');
		} catch {
			res.writeHead(400).end();
		}
	});
}

test('[NOTES-02] 真实 OpenCode 用本地模型指令创建笔记、读原文、修改两处并回读', { timeout: 100_000 }, async t => {
	const installed = new OpenCodeProgram(openCodeFolder()).find();
	assert.ok(installed && installed.source !== 'test', '请先完成 OpenCode 安装。本测试不下载程序。');
	const home = await mkdtemp(join(tmpdir(), 'retainnote-opencode-test-'));
	const cwd = join(home, 'work');
	const notes = join(home, 'notes');
	const blog = join(notes, 'blog');
	const key = randomUUID();
	const api = responder(key);
	t.after(async () => {
		api.close();
		api.closeAllConnections();
		await rm(home, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
	});
	await new Promise((resolve, reject) => api.once('error', reject).listen(0, '127.0.0.1', resolve));
	await mkdir(cwd);
	await mkdir(blog, { recursive: true });
	await writeFile(join(cwd, 'body.md'), body);
	await writeFile(join(cwd, 'edits.json'), JSON.stringify(edits));
	// Even if the agent strips environment variables, the CLI must only see the temporary notebook.
	const cli = fileURLToPath(new URL('../../bin/retainnote.mjs', import.meta.url));
	await writeFile(join(cwd, 'cli.cjs'), [
		'process.env.RETAINNOTE_NOTES_DIR = ' + JSON.stringify(notes),
		'process.env.RETAINNOTE_BLOG_DIR = ' + JSON.stringify(blog),
		"require('node:child_process').execFileSync(process.execPath, [" + JSON.stringify(cli) + ", ...process.argv.slice(2)], {stdio:'inherit'})",
	].join('\n'));
	const model = 'fixture/qa';
	const config = {
		model, small_model: model, enabled_providers: ['fixture'],
		provider: { fixture: {
			name: 'Fixture', npm: '@ai-sdk/openai-compatible',
			options: { apiKey: key, baseURL: 'http://127.0.0.1:' + api.address().port + '/v1' },
			models: { qa: { name: 'qa', tool_call: true, limit: { context: 65536, output: 4096 } } },
		} },
	};
	const env = {
		PATH: dirname(process.execPath) + delimiter + process.env.PATH,
		HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home, TEMP: home, TMP: home, TMPDIR: home,
		XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_STATE_HOME: home, XDG_DATA_HOME: home,
		OPENCODE_DISABLE_AUTOUPDATE: 'true', OPENCODE_DISABLE_MODELS_FETCH: 'true', OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
	};
	for (const name of ['SystemRoot', 'ComSpec', 'PATHEXT', 'SYSTEMDRIVE', 'WINDIR', 'SHELL']) if (process.env[name]) env[name] = process.env[name];
	const running = promisify(execFile)(installed.program,
		['run', '--standalone', '-m', model, '--format', 'json', '创建并校对测试笔记，完成后再次阅读核对。'],
		{ cwd, env, timeout: 85_000, windowsHide: true, maxBuffer: 4_000_000 });
	running.child.stdin.end();
	const { stdout } = await running;
	const events = stdout.trim().split('\n').map(line => JSON.parse(line));
	assert.ok(!events.some(event => event.type === 'error'), 'OpenCode reported an error');
	const tools = events.filter(event => event.type === 'tool_use').map(event => event.part.state);
	assert.deepEqual(tools.map(tool => tool.input.command), commands);
	const [created, before, changed, after] = tools.map(tool => {
		assert.equal(tool.status, 'completed');
		return JSON.parse(tool.output);
	});
	assert.equal(created.slug, 'qa-log');
	assert.ok(before.source.includes(body.trim()));
	assert.equal(changed.changed, 2);
	const expected = before.source.replace('周三', '周四').replace('13 条', '17 条');
	assert.equal(after.source, expected);
	assert.equal(await readFile(join(blog, 'qa-log', 'index.md'), 'utf8'), expected);
});
