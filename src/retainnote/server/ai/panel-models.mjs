import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Whether the Claude Code and Codex the panel starts (the project's own, in `binFolder`) have an account logged in,
 * as their own commands say: `{ claude: { loggedIn, plan }, codex: { loggedIn, how } }`. Run with this server's
 * Node, so a Mac app's short PATH does not matter.
 * @param {string} binFolder the project's node_modules/.bin
 */
export async function accountsLoggedIn(binFolder) {
	const run = async (name, args) => {
		try {
			const program = await realpath(join(binFolder, name));
			return await new Promise((resolve) => {
				execFile(process.execPath, [program, ...args], { timeout: 20_000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => resolve({ ok: !error, out: `${stdout}${stderr}` }));
			});
		} catch {
			return { ok: false, out: '', missing: true };
		}
	};
	const [claude, codex] = await Promise.all([run('claude-agent-acp', ['--cli', 'auth', 'status', '--json']), run('codex', ['login', 'status'])]);
	let claudeStatus = { loggedIn: false, plan: '', missing: Boolean(claude.missing) };
	try {
		const said = JSON.parse(claude.out.slice(claude.out.indexOf('{')));
		claudeStatus = { loggedIn: said.loggedIn === true, plan: typeof said.subscriptionType === 'string' ? said.subscriptionType : said.authMethod ?? '', missing: false };
	} catch {
		// Not logged in, or not there: as above.
	}
	const how = /ChatGPT/iu.test(codex.out) ? 'ChatGPT' : /API key/iu.test(codex.out) ? 'API key' : '';
	return { claude: claudeStatus, codex: { loggedIn: codex.ok && /logged in/iu.test(codex.out) && !/not logged in/iu.test(codex.out), how, missing: Boolean(codex.missing) } };
}
