#!/usr/bin/env node
// RetainNote's operations on the command line, for an AI in a terminal (or the author): one per command,
// its answer as JSON on stdout. `retainnote help` lists them; `retainnote help <command>` tells what one takes.
//
//   retainnote page-tree
//   retainnote create-page --title 基组的选择 --parent hf-project --body @notes.md
//   echo '新的正文' | retainnote update-page --slug hf-basis --body -
//   retainnote move-page --slug hf-basis --parent hf-project --after hf-method
//   retainnote tell "算完了" --body "能垒 12.3 kcal/mol"
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { commandName, OPERATIONS } from '../src/retainnote/ops/operations.mjs';
import { IdempotencyLedger, idempotencyUuid } from '../src/retainnote/ops/idempotency-ledger.mjs';
import { cacheFolder } from '../src/retainnote/server/own-names.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/** `--key value` pairs; a value `-` is stdin, `@path` that file's text; an array (tags) by commas or the flag again. */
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
			value = readFileSync(0, 'utf8');
		}
		else if (value.startsWith('@')) value = readFileSync(value.slice(1), 'utf8');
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
		} else if (schema.type === 'array') args[key] = [...(args[key] ?? []), ...value.split(/[,，]/u).map((item) => item.trim()).filter(Boolean)];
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

function cliError(message, code, hint) {
	return Object.assign(new Error(message), { code, hint });
}

function help(name) {
	const operation = name && OPERATIONS.find((entry) => commandName(entry.name) === name || entry.name === name || entry.alias === name);
	if (operation) {
		const lines = [`retainnote ${commandName(operation.name)}${operation.alias ? `（也可以写 retainnote ${operation.alias}${operation.positional ? ` <${operation.positional}>` : ''}）` : ''}`, '', operation.description, ...(operation.name === 'tell_author' ? ['', '安全提示：此命令会向 RetainNote 消息和 QQ 发送通知。默认只预览，实际发送必须添加 --yes。'] : []), ...(operation.name === 'create_page' ? ['', '重试安全：重复执行时使用相同的 --idempotency-key 和其他参数。'] : []), ''];
		for (const [key, schema] of Object.entries(operation.input.properties)) {
			const required = operation.input.required?.includes(key) ? '（必填）' : '';
			lines.push(`  --${key}${required}  ${schema.description ?? ''}${schema.enum ? `（${schema.enum.join(' / ')}）` : ''}`);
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
	].join('\n');
}

const [command, ...rest] = process.argv.slice(2);
const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
if (command === '--version' || command === '-V' || command === 'version') {
	console.log(packageVersion);
	process.exit(0);
}
if (command === 'commands' && rest.includes('--json')) {
	console.log(JSON.stringify(OPERATIONS.map(({ name, alias, description, input }) => ({ name: commandName(name), operation: name, ...(alias ? { alias } : {}), description, inputSchema: input })), null, 2));
	process.exit(0);
}
if (!command || command === 'help' || command === '--help' || command === '-h' || rest.includes('--help') || rest.includes('-h')) {
	console.log(help(rest[0]));
	process.exit(0);
}
const operation = OPERATIONS.find((entry) => commandName(entry.name) === command || entry.name === command || entry.alias === command);
if (!operation) {
	console.error(JSON.stringify({ error: `不认识的命令：${command}`, code: 'UNKNOWN_COMMAND', hint: 'retainnote help' }));
	process.exit(2);
}
try {
	const args = parseArguments(rest, operation);
	if (operation.name === 'tell_author' && args.yes !== true) {
		console.log(JSON.stringify({ dryRun: true, operation: 'tell-author', title: args.title, body: args.body ?? '', message: '预览模式，没有发送。确认发送请添加 --yes。' }, null, 2));
		process.exit(0);
	}
	delete args.yes;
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
	console.log(JSON.stringify(result ?? null, null, 2));
} catch (error) {
	console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error), code: error?.code ?? 'OPERATION_FAILED', ...(error?.hint ? { hint: error.hint } : {}) }));
	process.exit(1);
}
