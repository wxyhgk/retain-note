#!/usr/bin/env node
// RetainNote's operations on the command line, for an AI in a terminal (or the author): one per command,
// its answer as JSON on stdout. `retainnote help` lists them; `retainnote help <command>` tells what one takes.
//
//   retainnote page-tree
//   retainnote create-page --title 基组的选择 --parent hf-project --body '@notes.md'
//   echo '新的正文' | retainnote update-page --slug hf-basis --body -
//   retainnote move-page --slug hf-basis --parent hf-project --after hf-method
//   retainnote tell "算完了" --body "能垒 12.3 kcal/mol"
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { errorDetail } from '../src/retainnote/ops/error-detail.mjs';
import { commandName, OPERATIONS } from '../src/retainnote/ops/operations.mjs';
import { IdempotencyLedger, idempotencyUuid } from '../src/retainnote/ops/idempotency-ledger.mjs';
import { cacheFolder } from '../src/retainnote/server/own-names.mjs';
import { LOCAL_FILE, notesRootFrom } from '../src/retainnote/server/notes-root.mjs';
import { retainnoteBlogRoot } from '../src/retainnote/server/articles/page-version.mjs';

const CLONE_BUNDLE_MAX_BYTES = 4 * 1024 * 1024;

// The Windows launchers set UTF-8 explicitly. Only legacy pipe readers need ASCII JSON.
function jsonText(value, space) {
	const text = JSON.stringify(value ?? null, null, space);
	// Escape each UTF-16 code unit, including both halves of a surrogate pair.
	return process.env.RETAINNOTE_CLI_ASCII === '1' ? text.replace(/[^\x00-\x7f]/g, (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')) : text;
}

const root = fileURLToPath(new URL('..', import.meta.url));

/**
 * `--key value` pairs; a value `-` is stdin, `@path` that file's text; a list of words (tags) by commas, the flag again,
 * or a JSON list (`listOf`).
 */
function parseArguments(words, operation) {
	const args = {};
	for (let index = 0; index < words.length; index += 1) {
		const word = words[index];
		// The one word an operation takes without its name (`retainnote tell "标题"`).
		if (!word.startsWith('--') && operation.positional && args[operation.positional] === undefined) {
			args[operation.positional] = word;
			continue;
		}
		if (!word.startsWith('--')) throw cliError(`不认识的参数：${word}（参数写成 --名字 值）`, 'UNKNOWN_ARGUMENT');
		const [key, inline] = word.slice(2).split(/=(.*)/su);
		if (key === 'yes' && operation.name === 'tell_author') {
			args.yes = true;
			continue;
		}
		if (key === 'idempotency-key' && operation.name === 'create_page') {
			const value = inline ?? words[(index += 1)];
			if (!value || !/^[A-Za-z0-9._~:-]{1,200}$/u.test(value)) throw cliError('--idempotency-key 必须是 1 到 200 位字母、数字或 . _ ~ : -', 'IDEMPOTENCY_KEY_REQUIRED');
			args.idempotencyKey = value;
			continue;
		}
		const schema = operation.input.properties[key];
		if (!schema) throw cliError(`${commandName(operation.name)} 没有参数 --${key}；可用的：${Object.keys(operation.input.properties).map((name) => `--${name}`).join(' ') || '这个命令没有参数'}`, 'UNKNOWN_FLAG', `retainnote help ${commandName(operation.name)}`);
		let value = inline ?? words[(index += 1)];
		if (value === undefined) throw cliError(`--${key} 后面缺少值`, 'MISSING_VALUE', `retainnote help ${commandName(operation.name)}`);
		if (value === '-') {
			if (process.stdin.isTTY) throw cliError(`--${key} 使用 - 时需要管道输入；也可以使用 @文件路径`, 'STDIN_REQUIRED', `retainnote help ${commandName(operation.name)}`);
			value = readFileSync(0, 'utf8').replace(/^\uFEFF/u, '');
			if (operation.name === 'update_page' && key === 'body' && !value.trim()) throw cliError('标准输入没有正文，已取消写入。要清空正文请明确使用 --body=', 'EMPTY_STDIN');
		}
		else if (value.startsWith('@')) value = readFileSync(value.slice(1), 'utf8').replace(/^\uFEFF/u, '');
		if (schema.type === 'number' || schema.type === 'integer') args[key] = Number(value);
		else if (schema.type === 'object') {
			try {
				args[key] = JSON.parse(value);
			} catch {
				throw new Error(`--${key} 要写成 JSON，比如 '{"方法": "B3LYP", "能量": -76.41}'`);
			}
		}
		else if (schema.type === 'array' && schema.items?.type === 'object') {
			try {
				args[key] = JSON.parse(value);
			} catch {
				throw new Error(`--${key} 要写成 JSON 列表，比如 '[{"name": "方法", "type": "select"}]'`);
			}
		} else if (schema.type === 'array') args[key] = [...(args[key] ?? []), ...listOf(key, value)];
		else if (schema.type === 'boolean') {
			if (/^(?:true|yes|1|是)$/iu.test(value.trim())) args[key] = true;
			else if (/^(?:false|no|0|否)$/iu.test(value.trim())) args[key] = false;
			else throw cliError(`--${key} 只接受 true/false、yes/no 或 1/0`, 'INVALID_BOOLEAN');
		}
		else args[key] = value;
	}
	for (const required of operation.input.required ?? []) {
		if (args[required] === undefined) throw cliError(`${commandName(operation.name)} 需要 --${required}`, 'MISSING_REQUIRED', `retainnote help ${commandName(operation.name)}`);
	}
	return args;
}

/**
 * A list of words as given to one flag: a JSON list (`'["量子化学","基组"]'`), else split at commas (`量子化学,基组`, the
 * Chinese comma too). Not at spaces: one tag may have them (`machine learning`).
 */
function listOf(key, value) {
	if (value.trim().startsWith('[')) {
		let list;
		try {
			list = JSON.parse(value);
		} catch {
			throw cliError(`--${key} 写成 JSON 列表时要是合法的 JSON，比如 '["量子化学","基组"]'`, 'INVALID_LIST');
		}
		if (!Array.isArray(list) || !list.every((item) => typeof item === 'string')) throw cliError(`--${key} 的 JSON 列表里只能是字符串`, 'INVALID_LIST');
		return list.map((item) => item.trim()).filter(Boolean);
	}
	return value.split(/[,，]/u).map((item) => item.trim()).filter(Boolean);
}

/** How a list of words is written (help): the three ways, one example each. */
const listHint = (key) => `多个值：逗号分隔 --${key} 量子化学,基组；或写多次 --${key} 量子化学 --${key} 基组；或 JSON 列表 --${key} '["量子化学","基组"]'。空格不分开（一个值里可以有空格）`;

/**
 * The notes are there (their blog/), before an operation looks in them: when not (this copy of the code has no
 * .retainnote-local.json, say a second checkout), said so plainly, and how to set it, not as the first folder missing.
 */
function assertNotes(codeRoot) {
	const blog = retainnoteBlogRoot(codeRoot);
	if (existsSync(blog)) return;
	const { path, from } = notesRootFrom(codeRoot);
	const how = {
		env: `由环境变量 RETAINNOTE_NOTES_DIR 指定`,
		'local-file': `由 ${codeRoot}${LOCAL_FILE} 指定`,
		code: `这份代码（${codeRoot}）没有 ${LOCAL_FILE}，所以当成了笔记文件夹`,
	}[from];
	throw cliError(
		`找不到笔记：${blog} 不存在。笔记文件夹是 ${path}（${how}）。`,
		'NOTES_NOT_FOUND',
		`在 ${codeRoot}${LOCAL_FILE} 里写 {"notes": "笔记文件夹的路径"}，或者设 RETAINNOTE_NOTES_DIR；也可以用已经配好笔记的那份代码里的 bin/retainnote`,
	);
}

function cliError(message, code, hint) {
	return Object.assign(new Error(message), { code, hint });
}

function cloneCommandArguments(words, required) {
	const values = {};
	for (let index = 0; index < words.length; index += 1) {
		const word = words[index];
		if (!word.startsWith('--')) throw cliError(`不认识的参数：${word}`, 'UNKNOWN_ARGUMENT');
		const [name, inline] = word.slice(2).split(/=(.*)/su);
		if (!['id', 'input', 'output', 'url'].includes(name)) throw cliError(`没有参数 --${name}`, 'UNKNOWN_FLAG');
		const value = inline ?? words[(index += 1)];
		if (!value) throw cliError(`--${name} 后面缺少值`, 'MISSING_VALUE');
		values[name] = value;
	}
	for (const name of required) {
		if (!values[name]) throw cliError(`需要 --${name}`, 'MISSING_REQUIRED');
	}
	return values;
}

function localServerUrl(value) {
	let url;
	try {
		url = new URL(value);
	} catch {
		throw cliError('RetainNote 地址无效；请使用本机 HTTP 地址', 'INVALID_RETAINNOTE_URL');
	}
	if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
		throw cliError('对话包命令只连接本机 HTTP RetainNote', 'NON_LOCAL_RETAINNOTE_URL');
	}
	return url.origin;
}

async function cloneBundleCommand(command, words) {
	const exporting = command === 'export-conversation';
	const args = cloneCommandArguments(words, exporting ? ['id', 'output'] : ['input']);
	const server = localServerUrl(args.url ?? process.env.RETAINNOTE_URL ?? 'http://127.0.0.1:4321');
	if (exporting) {
		if (!/^[A-Za-z0-9_-]{1,128}$/u.test(args.id)) throw cliError('--id 格式无效', 'INVALID_CONVERSATION_ID');
		if (existsSync(args.output)) throw cliError('导出目标文件已存在，不会覆盖', 'OUTPUT_ALREADY_EXISTS');
		const response = await fetch(`${server}/api/retainnote/conversations/${encodeURIComponent(args.id)}/clone-bundle`, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
		const result = await response.json().catch(() => ({}));
		if (!response.ok) throw cliError(result.error ?? `RetainNote 返回 HTTP ${response.status}`, result.code ?? `HTTP_${response.status}`);
		const bundle = result.bundle;
		const bundleText = JSON.stringify(bundle);
		if (!bundle || bundle.format !== 'retainnote.conversation-clone' || Buffer.byteLength(bundleText) + 1 > CLONE_BUNDLE_MAX_BYTES) {
			throw cliError('RetainNote 返回的对话包无效或超过 4 MiB', 'INVALID_CLONE_BUNDLE');
		}
		writeFileSync(args.output, `${bundleText}\n`, { flag: 'wx', mode: 0o600 });
		console.log(jsonText({ exported: true, file: args.output, bytes: Buffer.byteLength(bundleText) }));
		return;
	}
	const bytes = readFileSync(args.input);
	if (bytes.length > CLONE_BUNDLE_MAX_BYTES) throw cliError('对话包超过 4 MiB', 'CLONE_BUNDLE_TOO_LARGE');
	let bundle;
	try {
		bundle = JSON.parse(bytes.toString('utf8'));
	} catch {
		throw cliError('对话包不是有效 JSON', 'INVALID_CLONE_BUNDLE');
	}
	if (!bundle || bundle.format !== 'retainnote.conversation-clone' || bundle.version !== 1) throw cliError('不支持此对话包格式或版本', 'INVALID_CLONE_BUNDLE');
	const response = await fetch(`${server}/api/retainnote/conversations/import-bundle`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ bundle }),
		redirect: 'error',
		signal: AbortSignal.timeout(30_000),
	});
	const result = await response.json().catch(() => ({}));
	if (!response.ok) throw cliError(result.error ?? `RetainNote 返回 HTTP ${response.status}`, result.code ?? `HTTP_${response.status}`);
	console.log(jsonText(result, 2));
}

function help(name) {
	if (name === 'export-conversation') return 'retainnote export-conversation --id ID --output FILE [--url URL]\n\n从本机 RetainNote 导出便携对话包；输出文件不会被覆盖。';
	if (name === 'import-conversation') return 'retainnote import-conversation --input FILE [--url URL]\n\n把便携对话包导入本机 RetainNote，并创建新的对话。';
	const operation = name && OPERATIONS.find((entry) => commandName(entry.name) === name || entry.name === name || entry.alias === name);
	if (operation) {
		const lines = [`retainnote ${commandName(operation.name)}${operation.alias ? `（也可以写 retainnote ${operation.alias}${operation.positional ? ` <${operation.positional}>` : ''}）` : ''}`, '', operation.description, ...(operation.name === 'tell_author' ? ['', '安全提示：此命令会向 RetainNote 消息和 QQ 发送通知。默认只预览，实际发送必须添加 --yes。'] : []), ...(operation.name === 'create_page' ? ['', '重试安全：重复执行时使用相同的 --idempotency-key 和其他参数。'] : []), ''];
		for (const [key, schema] of Object.entries(operation.input.properties)) {
			const required = operation.input.required?.includes(key) ? '（必填）' : '';
			lines.push(`  --${key}${required}  ${schema.description ?? ''}${schema.enum ? `（${schema.enum.join(' / ')}）` : ''}`);
			if (schema.type === 'array' && schema.items?.type !== 'object') lines.push(`      ${listHint(key)}`);
		}
		if (operation.name === 'create_page') lines.push('  --idempotency-key  同一创建请求重试时复用的 key');
		return lines.join('\n');
	}
	return [
		`retainnote <命令> [--参数 值 …]：版本 ${packageVersion}。参数值写 - 读标准输入，写 @文件 读那个文件。`,
		'',
		...OPERATIONS.map((entry) => `  ${commandName(entry.name).padEnd(16)} ${entry.description.split(/[。：]/u)[0]}`),
		'',
		'retainnote help <命令>：这个命令的参数。',
		'在命令前加 --json-errors 输出结构化错误，或加 --text-errors 阅读简短提示。',
		'retainnote export-conversation / import-conversation：跨实例对话包。',
	].join('\n');
}

// Piped Node clients keep their structured stderr. The PowerShell shim opts into
// readable errors even when it has to collect a native stream. Parse only a prefix
// so a page body such as "--json-errors" stays intact.
const argv = process.argv.slice(2);
const mode = ['--json-errors', '--text-errors'].includes(argv[0]) ? argv.shift() : undefined;
const [command, ...rest] = argv;
function report(problem) {
	if (mode === '--json-errors' || (!mode && !process.stderr.isTTY)) {
		console.error(jsonText(problem));
		return;
	}
	console.error(`RetainNote · ${problem.error}${problem.hint ? '  ' + problem.hint : ''}`);
	for (const candidate of problem.candidates ?? []) console.error(`  ${Object.values(candidate).filter(Boolean).join('  ')}`);
}
const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
if (command === '--version' || command === '-V' || command === 'version') {
	console.log(packageVersion);
	process.exit(0);
}
if (command === 'commands' && rest.includes('--json')) {
	console.log(jsonText(OPERATIONS.map(({ name, alias, description, input }) => ({ name: commandName(name), operation: name, ...(alias ? { alias } : {}), description, inputSchema: input })), 2));
	process.exit(0);
}
if ((command === 'export-conversation' || command === 'import-conversation') && rest.includes('--help')) {
	console.log(help(command));
	process.exit(0);
}
if (!command || command === 'help' || command === '--help' || command === '-h' || rest.includes('--help') || rest.includes('-h')) {
	console.log(help(rest[0]));
	process.exit(0);
}
const operation = OPERATIONS.find((entry) => commandName(entry.name) === command || entry.name === command || entry.alias === command);
const cloneCommand = command === 'export-conversation' || command === 'import-conversation';
if (!operation && !cloneCommand) {
	report({ error: `不认识的命令：${command}`, code: 'UNKNOWN_COMMAND', hint: 'retainnote help' });
	process.exit(2);
}
try {
	if (cloneCommand) {
		await cloneBundleCommand(command, rest);
		process.exit(0);
	}
	const args = parseArguments(rest, operation);
	if (operation.name === 'tell_author' && args.yes !== true) {
		console.log(jsonText({ dryRun: true, operation: 'tell-author', title: args.title, body: args.body ?? '', message: '预览模式，没有发送。确认发送请添加 --yes。' }, 2));
		process.exit(0);
	}
	delete args.yes;
	// Telling the author goes through the RetainNote that is open: no notes read here.
	if (operation.name !== 'tell_author') assertNotes(root);
	const { createRetainNoteOps } = await import('../src/retainnote/ops/retainnote-ops.mjs');
	const ops = createRetainNoteOps({ root });
	let result;
	if (operation.name === 'create_page' && args.idempotencyKey) {
		const key = args.idempotencyKey;
		delete args.idempotencyKey;
		const ledger = new IdempotencyLedger(cacheFolder(ops.cacheRoot, 'cli-idempotency.json'));
		result = await ledger.run(key, 'create_page', args, () => operation.run(ops, { ...args, slug: args.slug ?? `note-${idempotencyUuid(key, 'create_page')}` }));
	} else {
		result = await operation.run(ops, args);
	}
	console.log(jsonText(result, 2));
	// Attached files still being read: what is read so far is kept, the next search goes on; not waited for here.
	if (operation?.name === 'search_files' && result.indexing) process.stdout.write('', () => process.exit(0));
} catch (error) {
	report({ error: error instanceof Error ? error.message : String(error), code: error?.code ?? 'OPERATION_FAILED', ...errorDetail(error) });
	process.exit(1);
}
