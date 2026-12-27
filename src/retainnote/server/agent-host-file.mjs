import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { cacheFolder } from './own-names.mjs';

/**
 * Where the AI's process says where it is (`{ pid, url, token, version }`): in the cache of the notes it works on (a
 * browser test's, of its own copy), so a main side started again finds it and goes on with it
 * (docs/plans/agent-process.md).
 */
export const agentHostFile = (privateRoot) => cacheFolder(privateRoot, 'agent-host.json');

/**
 * Written by the main side as RetainNote.app quits (its stdin, a pipe from the app, closed): the AI's process goes too.
 * The main side gone without it is being started again (stopped by a signal, by hand or by Vite: its server.json is
 * gone either way), and the AI's process waits for the next one.
 */
export const agentHostQuitFile = (privateRoot) => cacheFolder(privateRoot, 'agent-host.quit');

/** What it says, or null (none, unreadable). */
export function readAgentHostFile(privateRoot) {
	try {
		const found = JSON.parse(readFileSync(agentHostFile(privateRoot), 'utf8'));
		return found && Number.isInteger(found.pid) && typeof found.url === 'string' && typeof found.token === 'string' ? found : null;
	} catch {
		return null;
	}
}

/** Whether the program `pid` runs. */
export function running(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === 'EPERM';
	}
}

/** The code the AI's process runs, by what is in its files: one started on other code says so (its version differs). */
const AI_CODE = [
	'src/retainnote/agent-host.mjs', 'src/retainnote/server/ai', 'src/retainnote/server/notify', 'src/retainnote/server/routes',
	'src/retainnote/server/capabilities', 'src/retainnote/server/rpc.mjs', 'packages/agents', 'packages/agent-protocol',
	// Shared rules moved out of routes and notify still affect the running AI.
	'src/retainnote/server/core/ai-prefixes.mjs', 'src/retainnote/server/core/notice-policy.mjs',
	'src/retainnote/server/api.mjs', 'src/retainnote/server/api-shared.mjs', 'src/retainnote/server/router.mjs',
	'src/retainnote/server/request-origin.mjs',
	// A reused host would keep launching the previous app's CLI and MCP.
	'bin/retainnote.mjs', 'bin/retainnote-mcp.mjs', 'src/retainnote/ops',
];

// Set only by the desktop build, whose two entries run the same bundled AI code.
export const bundledAiVersion = import.meta.retainnoteAiVersion;

export function aiCodeVersion(projectRoot) {
	if (bundledAiVersion) return bundledAiVersion;
	const hash = createHash('sha256');
	const add = (path) => {
		let info;
		try {
			info = statSync(path);
		} catch {
			return;
		}
		if (info.isDirectory()) {
			for (const name of readdirSync(path).sort()) {
				if (name === 'node_modules' || name === 'test' || name.startsWith('.')) continue;
				add(join(path, name));
			}
		} else if (/\.(?:mjs|ts|json)$/u.test(path) && !/\.test\.[a-z]+$/u.test(path)) {
			hash.update(path.slice(projectRoot.length)).update('\0').update(readFileSync(path)).update('\0');
		}
	};
	for (const part of AI_CODE) add(resolve(projectRoot, part));
	return hash.digest('hex').slice(0, 16);
}
