import { execFile as execFileCallback } from 'node:child_process';
import { access, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/u;
const VERSION_TIMEOUT = 2000;
const VERSION_OUTPUT_LIMIT = 4096;

function requirement(value) {
	if (typeof value !== 'string') return null;
	const match = VERSION.exec(value.trim());
	return match ? match.slice(1).map(Number) : null;
}

function versionOf(output) {
	const match = /(?:^|\s)v?(\d+)\.(\d+)\.(\d+)(?:\s|$)/u.exec(String(output ?? '').trim());
	return match ? match.slice(1).map(Number) : null;
}

function compare(left, right) {
	for (let index = 0; index < 3; index += 1) {
		if (left[index] !== right[index]) return left[index] - right[index];
	}
	return 0;
}

async function executableFile(path, platform) {
	try {
		const info = await stat(path);
		if (!info.isFile()) return false;
		if (platform !== 'win32') await access(path, 0o1);
		return true;
	} catch {
		return false;
	}
}

/** Resolves an executable without asking a shell to interpret it. */
export async function resolveExecutable(command, env = process.env, { cwd = process.cwd(), platform = process.platform } = {}) {
	if (typeof command !== 'string' || !command || command.includes('\0')) return null;
	// Windows: the extensionless candidate is usually an npm shell-script shim, which cannot be spawned; real executables first.
	const extensions = platform === 'win32'
		? [...(env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean), '']
		: [''];
	const candidates = [];
	if (isAbsolute(command)) {
		candidates.push(command);
	} else if (command.includes('/') || command.includes('\\')) {
		candidates.push(resolve(cwd, command));
	} else {
		for (const folder of String(env.PATH ?? '').split(delimiter).filter(Boolean)) {
			for (const extension of extensions) candidates.push(join(folder, extension ? `${command}${extension}` : command));
		}
	}
	for (const candidate of candidates) if (await executableFile(candidate, platform)) return candidate;
	return null;
}

async function reportedVersion(executable, env, runVersion) {
	try {
		const result = await runVersion(executable, ['--version'], {
			env,
			timeout: VERSION_TIMEOUT,
			maxBuffer: VERSION_OUTPUT_LIMIT,
			windowsHide: true,
		});
		return versionOf(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
	} catch {
		return null;
	}
}

/**
 * Advisory checks for trusted ACP catalog metadata. This never runs the Agent's
 * command line and never makes an unresolved executable a launch blocker.
 */
export async function preflightAgent(argv, env, requirements = {}, {
	resolve = resolveExecutable,
	runVersion = execFile,
	cwd = process.cwd(),
	platform = process.platform,
} = {}) {
	const issues = [];
	const executable = await resolve(argv?.[0], env, { cwd, platform });
	if (!executable) {
		issues.push({ kind: 'agent-missing', command: String(argv?.[0] ?? '') });
		return issues;
	}

	for (const [runtime, field, command] of [
		['node', 'nodeRequired', 'node'],
		['uv', 'uvRequired', 'uv'],
	]) {
		const required = requirement(requirements?.[field]);
		if (!required) continue;
		const runtimeExecutable = await resolve(command, env, { cwd, platform });
		if (!runtimeExecutable) {
			issues.push({ kind: 'runtime-missing', runtime, required: requirements[field] });
			continue;
		}
		const actual = await reportedVersion(runtimeExecutable, env, runVersion);
		if (actual && compare(actual, required) < 0) {
			issues.push({ kind: 'runtime-too-old', runtime, required: requirements[field], actual: actual.join('.') });
		}
	}
	return issues;
}
