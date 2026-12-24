import { execFile } from 'node:child_process';
import { basename, join } from 'node:path';

/**
 * What an agent left running after its turn: a calculation it started in the background (`xtb … &`, Claude Code's
 * run_in_background, a `nohup crest …`) goes on in the agent's own process group, so stopping the agent when its
 * conversation is idle (AgentSessions #tidy) would stop it too. Found by looking at the processes there are: those of
 * the agent's group, or under it, that are not the agent itself (its adapter, the CLI it drives, their node, the MCP
 * servers they start).
 *
 * None of the agents say over ACP what they left running: Claude Code's background shell is a tool call that is over
 * ("Command running in background with ID: …"), Codex says nothing of its background terminals, and pi's bash runs in
 * this process. So the processes are what is gone by, for all of them alike.
 *
 * The idea (an agent with work in the background kept, up to 4 hours, each sign of it going on counting again) is
 * t3code's (ProviderSessionManager.ts, ProviderAdapter.ts `hasPendingBackgroundWork`; MIT, Copyright (c) 2026 T3 Tools
 * Inc.; THIRD_PARTY_NOTICES.md); how it is found here is this file's own.
 */

/**
 * The programs that are the agent itself (its adapter, the CLI it drives, node running them or the MCP servers they
 * start; macOS's `caffeinate` Claude Code keeps the Mac awake with), by name. A shell is never among them: a shell still
 * there after the turn is running something it started.
 */
const AGENT_PROGRAMS = new Set(['node', 'bun', 'deno', 'claude', 'claude-agent-acp', 'codex', 'codex-acp', 'opencode', 'dsh', 'pi', 'pi-acp', 'ps', 'uv', 'uvx', 'npx', 'npm', 'caffeinate']);

/**
 * @typedef {{ pid: number, ppid: number, pgid: number, command: string, rssKiB?: number }} ProcessRow
 */

/**
 * The processes `leader` left running (its group's, or under it), not the agent's own: each with what it runs. None
 * when there is no leader (pi in this process).
 * @param {ProcessRow[]} processes all there are
 * @param {number | null | undefined} leader the agent's adapter, the leader of its group
 * @returns {ProcessRow[]}
 */
export function leftRunning(processes, leader) {
	if (!leader) return [];
	const children = new Map();
	for (const row of processes) {
		if (!children.has(row.ppid)) children.set(row.ppid, []);
		children.get(row.ppid).push(row);
	}
	const under = new Set();
	const stack = [leader];
	while (stack.length) {
		const pid = stack.pop();
		for (const child of children.get(pid) ?? []) {
			if (under.has(child.pid)) continue;
			under.add(child.pid);
			stack.push(child.pid);
		}
	}
	return processes.filter((row) => row.pid !== leader && (row.pgid === leader || under.has(row.pid)) && !theAgent(row.command));
}

/** Whether `command` is the agent itself (or a helper of its: an MCP server it started), not work it left. */
export function theAgent(command) {
	const words = String(command ?? '').trim().split(/\s+/u);
	const program = basename(words[0] ?? '');
	if (!program || AGENT_PROGRAMS.has(program)) return true;
	// An MCP server it started (python -m notes_mcp, uvx some-mcp…).
	return words.slice(1).some((word) => /mcp/iu.test(basename(word)));
}

/** Windows has parent process IDs but no POSIX process groups. Only request the executable name, never command lines. */
export function windowsProcesses(rows) {
	return rows.flatMap(row => {
		const command = String(row.Name ?? '').replace(/\.exe$/iu, '').toLowerCase();
		if (!command || !row.ProcessId || command === 'conhost' || command === 'openconsole') return [];
		return [{ pid: row.ProcessId, ppid: row.ParentProcessId, pgid: row.ProcessId, command, rssKiB: Math.round(Number(row.WorkingSetSize || 0) / 1024) }];
	});
}

/**
 * The processes of this machine, from CIM on Windows and ps on macOS/Linux. None when the system cannot be queried.
 * @returns {Promise<ProcessRow[]>}
 */
export function listProcesses() {
	return new Promise((resolve) => {
		if (process.platform === 'win32') {
			if (!process.env.SystemRoot) return resolve([]);
			const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
			const script = '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,WorkingSetSize | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize | ConvertTo-Json -Compress';
			execFile(shell, ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 5000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
				if (error) return resolve([]);
				try {
					resolve(windowsProcesses([].concat(JSON.parse(stdout))));
				} catch {
					resolve([]);
				}
			});
			return;
		}
		execFile('ps', ['-Ao', 'pid=,ppid=,pgid=,rss=,command='], { timeout: 5000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
			if (error) return resolve([]);
			const rows = [];
			for (const line of String(stdout).split('\n')) {
				const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
				if (match) rows.push({ pid: Number(match[1]), ppid: Number(match[2]), pgid: Number(match[3]), rssKiB: Number(match[4]), command: match[5].trim() });
			}
			resolve(rows);
		});
	});
}

/** What a process left running is said as: its program and the start of its words. */
export function shownCommand(command) {
	const words = String(command ?? '').trim().split(/\s+/u);
	const said = [basename(words[0] ?? ''), ...words.slice(1)].join(' ');
	return said.length > 80 ? `${said.slice(0, 79)}…` : said;
}
