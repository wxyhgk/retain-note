import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const STATUSES = new Set(['pending', 'in_progress', 'completed', 'failed', 'interrupted']);
const KNOWN_COMMANDS = new Set([
	'awk', 'bash', 'bun', 'cargo', 'cat', 'cd', 'chmod', 'cp', 'curl', 'diff', 'docker', 'echo', 'fd',
	'find', 'git', 'grep', 'head', 'jq', 'ls', 'make', 'mkdir', 'mv', 'node', 'npm', 'npx', 'perl',
	'pip', 'pip3', 'pnpm', 'printf', 'python', 'python3', 'rg', 'rm', 'sed', 'sh', 'sort', 'tail',
	'tar', 'touch', 'uname', 'uv', 'wc', 'which', 'yarn', 'zsh',
]);
const CONVERSATION_ID = /^chat-\d{8}-\d{6}(?:-\d+)?$/u;
const APPEND = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW;

/** Keep a fixed vocabulary of executable labels. Arguments, raw paths and console output can contain secrets. */
function executableOf(command) {
	const word = Array.isArray(command) ? command[0] : typeof command === 'string' ? command.trimStart().split(/\s/u, 1)[0] : null;
	return KNOWN_COMMANDS.has(word) ? word : null;
}

function exitCodeOf(item) {
	const code = item.exitCode ?? item.rawOutput?.exit_code;
	return Number.isInteger(code) && code >= 0 && code <= 255 ? code : null;
}

/**
 * An append-only log of command transitions reported by live ACP sessions. Adapters may omit the command or its exit
 * code. Interactive terminals, commands inside the agent that it doesn't report, and replayed history are outside
 * this log's scope.
 */
export class ShellAudit {
	#calls = new WeakMap();
	#writing = Promise.resolve();

	constructor(file, { now = () => new Date(), warn = () => {} } = {}) {
		this.file = file;
		this.now = now;
		this.warn = warn;
	}

	/** Called from AgentSessions.changed for each live event. */
	observe(session, event) {
		const item = event.type === 'item' ? event.item : null;
		if (item?.kind !== 'tool' || item.toolKind !== 'execute' || !STATUSES.has(item.status)) return;
		let calls = this.#calls.get(session);
		if (!calls) {
			calls = new Map();
			this.#calls.set(session, calls);
		}
		const before = calls.get(item.id);
		const command = executableOf(item.rawInput?.command) ?? before?.command ?? null;
		const code = exitCodeOf(item) ?? before?.exitCode ?? null;
		if (before?.status === item.status && before.exitCode === code && before.command === command) return;

		const line = {
			at: this.now().toISOString(),
			call: before?.call ?? randomUUID(),
			conversation: CONVERSATION_ID.test(session.id) ? session.id : null,
			command,
			status: item.status,
			exitCode: code,
		};
		calls.set(item.id, line);
		this.#writing = this.#writing
			.then(async () => {
				await mkdir(dirname(this.file), { recursive: true });
				await appendFile(this.file, `${JSON.stringify(line)}\n`, { mode: 0o600, flag: APPEND });
			})
			.catch(() => {
				// A failed write must leave the following audit writes and conversation usable.
				try {
					this.warn('Could not write the shell audit log');
				} catch {}
			});
	}

	settled() {
		return this.#writing;
	}
}
