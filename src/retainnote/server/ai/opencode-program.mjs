import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { ownEnv } from '../own-names.mjs';

/**
 * OpenCode (opencode.ai) as one of the AI panel's AIs: free models of its own (OpenCode Zen's free tier), no account,
 * no key; tried here with no login at all (`opencode acp`, its config in an empty folder): seven free models offered,
 * one chosen, answered. What the free models are given may be used by their makers to improve them (OpenCode says so).
 *
 * The OpenCode found on this machine is used: the one its installer puts in ~/.opencode/bin, or one on the PATH. npm's
 * `opencode-ai` is an older line (1.x) than the installer's (2.x) and was not tried, so nothing is downloaded yet.
 */
export const OPENCODE_SITE = 'https://opencode.ai';

/** Run OpenCode's ACP: the launcher (bin/retainnote-opencode-acp.mjs) is given the program found, as JSON. */
export const OPENCODE_COMMAND_ENV = 'RETAINNOTE_OPENCODE_COMMAND';

const executable = (path) => {
	try {
		accessSync(path, constants.X_OK);
		return statSync(path).isFile();
	} catch {
		return false;
	}
};

export class OpenCodeProgram {
	/**
	 * @param {{ env?: NodeJS.ProcessEnv, home?: string, run?: typeof execFile }} [options] `RETAINNOTE_OPENCODE_PROGRAM`:
	 *   the tests' stand-in (set and empty: none found, as on a machine without OpenCode)
	 */
	constructor({ env = process.env, home = homedir(), run = execFile } = {}) {
		this.env = env;
		this.home = home;
		this.run = run;
		/** @type {Map<string, string | null>} the version of each program asked, once */
		this.versions = new Map();
	}

	/**
	 * Where OpenCode is: the tests' stand-in; its installer's (~/.opencode/bin/opencode); the PATH's. Null: not here.
	 * @returns {{ source: 'test' | 'installer' | 'path', program: string } | null}
	 */
	find() {
		if ('RETAINNOTE_OPENCODE_PROGRAM' in this.env) {
			const standIn = ownEnv('OPENCODE_PROGRAM', this.env);
			return standIn ? { source: 'test', program: standIn } : null;
		}
		const installed = join(this.home, '.opencode', 'bin', 'opencode');
		if (executable(installed)) return { source: 'installer', program: installed };
		for (const folder of String(this.env.PATH ?? '').split(delimiter)) {
			if (folder && executable(join(folder, 'opencode'))) return { source: 'path', program: join(folder, 'opencode') };
		}
		return null;
	}

	/** Its version (`opencode --version`, e.g. `2.0.16`), asked once; null when it does not say. */
	version(program) {
		if (this.versions.has(program)) return Promise.resolve(this.versions.get(program));
		return new Promise((resolve) => {
			this.run(program, ['--version'], { timeout: 10_000, env: this.env }, (error, stdout) => {
				const found = error ? null : (/\d+\.\d+\.\d+[\w.+-]*/u.exec(String(stdout ?? ''))?.[0] ?? null);
				this.versions.set(program, found);
				resolve(found);
			});
		});
	}

	/** What 设置 › 模型和账号 and the AI panel show: whether OpenCode is here, which, its version. */
	async status() {
		const found = this.find();
		return { installed: Boolean(found), source: found?.source ?? null, version: found ? await this.version(found.program) : null, site: OPENCODE_SITE };
	}

	/** What the panel's OpenCode is started with: the program found (the launcher runs it with `acp`). */
	acpEnv() {
		const found = this.find();
		return found ? { [OPENCODE_COMMAND_ENV]: JSON.stringify([found.program]) } : {};
	}
}
