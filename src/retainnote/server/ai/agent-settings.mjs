import { join } from 'node:path';

import { commandWords } from '@blog/process/tasks.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * The AIs the AI panel talks to, over the Agent Client Protocol (@blog/agents/agent-sessions.mjs), each by its adapter (`acp`, in
 * the project's dependencies for these three): pi first, the one the RetainNote is made around (its subagents, words said
 * in between, its tools); Claude Code and Codex under 设置 › AI › 高级, in the panel only once turned on there.
 *
 * Kept in the RetainNote's settings (out of git) as `agents.on`: the ids of those of 高级 turned on. Not said yet: those
 * a conversation kept in chats/ was had with (`used`), as the author had them before. Settings saved before (when the
 * AIs were also started in the terminal and by Alt+Enter) are read as far as they still mean anything: an AI the author
 * added with an adapter of its own is listed after these; its other command lines are let be.
 */

export const AGENT_PRESETS = Object.freeze([
	{ id: 'pi', name: 'pi', acp: 'pi-acp' },
	{ id: 'claude', name: 'Claude', acp: 'claude-agent-acp', install: 'npm install -g @anthropic-ai/claude-code' },
	{ id: 'codex', name: 'Codex', acp: 'codex-acp', install: 'npm install -g @openai/codex' },
]);

/** The AIs of 高级: off the panel till turned on. */
export const ADVANCED = Object.freeze(['claude', 'codex']);

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/u;

/**
 * @typedef {{ id: string, name: string, acp: string, install?: string }} Agent
 */

export class AgentSettings {
	/**
	 * @param {string} settingsFile the RetainNote's settings (.retainnote-settings.json)
	 * @param {{ env?: NodeJS.ProcessEnv }} [options] `RETAINNOTE_TERMINAL_AGENT_DIR`: the browser tests' stand-ins, by their full
	 *   path; `RETAINNOTE_AGENTS_ON`: the AIs of 高级 on when the settings say nothing, the first the default (the tests talk
	 *   to the Claude stand-in first)
	 */
	constructor(settingsFile, { env = process.env } = {}) {
		this.settingsFile = settingsFile;
		this.env = env;
	}

	/**
	 * All the AIs (pi's, 高级's, any the author added), those listed in the panel (`listed`), which of 高级 are on, and
	 * the one a conversation is begun with when the author has chosen none.
	 * @param {() => Promise<string[]> | string[]} [used] the AIs of the conversations kept, for `on` when nothing is saved
	 * @returns {Promise<{ list: Agent[], listed: Agent[], on: string[], default: string }>}
	 */
	async config(used = () => []) {
		const saved = (await readSettings(this.settingsFile)).agents ?? {};
		const added = (Array.isArray(saved.list) ? saved.list : []).filter((agent) => valid(agent) && !AGENT_PRESETS.some((preset) => preset.id === agent.id));
		const list = this.#standIns([...AGENT_PRESETS, ...added.map(({ id, name, acp }) => ({ id, name, acp }))]);
		const testing = ownEnv('AGENTS_ON', this.env) ? ownEnv('AGENTS_ON', this.env).split(',').map((id) => id.trim()) : null;
		const on = (Array.isArray(saved.on) ? saved.on : (testing ?? (await used()))).filter((id) => ADVANCED.includes(id));
		const listed = list.filter((agent) => !ADVANCED.includes(agent.id) || on.includes(agent.id));
		const first = testing?.find((id) => listed.some((agent) => agent.id === id));
		return { list, listed, on: [...new Set(on)], default: first ?? 'pi' };
	}

	/**
	 * Whether a turn RetainNote cut off by going away (restarted, gone wrong) is gone on with once it is back
	 * (AgentSessions.goOnAfterRestart): `agents.goOnAfterRestart`, on unless the author turned it off.
	 */
	async goOnAfterRestart() {
		return (await readSettings(this.settingsFile)).agents?.goOnAfterRestart !== false;
	}

	/** 设置 › AI › 高级: the AIs of 高级, each whether it is on; whether a turn cut off by a restart is gone on with. */
	async shown(used) {
		const { list, on } = await this.config(used);
		return { agents: list.filter((agent) => ADVANCED.includes(agent.id)).map((agent) => ({ id: agent.id, name: agent.name, install: agent.install ?? '', on: on.includes(agent.id) })), goOnAfterRestart: await this.goOnAfterRestart() };
	}

	/** Which of 高级 are on (the others off), and whether a turn cut off by a restart is gone on with; either may be left out. */
	async set(change, used) {
		const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
		if (!change || typeof change !== 'object' || (change.on === undefined && change.goOnAfterRestart === undefined)) throw fail(t('只能打开或关掉 Claude、Codex'));
		if (change.on !== undefined && (!Array.isArray(change.on) || change.on.some((id) => !ADVANCED.includes(id)))) throw fail(t('只能打开或关掉 Claude、Codex'));
		if (change.goOnAfterRestart !== undefined && typeof change.goOnAfterRestart !== 'boolean') throw fail(t('「重启后接着做」只能打开或关掉'));
		await updateSettings(this.settingsFile, (settings) => ({
			...settings,
			agents: { ...(settings.agents ?? {}), ...(change.on !== undefined ? { on: [...new Set(change.on)] } : {}), ...(change.goOnAfterRestart !== undefined ? { goOnAfterRestart: change.goOnAfterRestart } : {}) },
		}));
		return this.shown(used);
	}

	/** Browser tests: the adapters of RETAINNOTE_TERMINAL_AGENT_DIR (stand-ins), by their full path. */
	#standIns(list) {
		const folder = ownEnv('TERMINAL_AGENT_DIR', this.env);
		if (!folder) return list;
		const realPi = ownEnv('E2E_REAL_PI', this.env) === '1';
		return list.map((agent) => {
			if (realPi && agent.id === 'pi') return agent;
			return { ...agent, acp: agent.acp.replace(/^(\S+)/u, (word) => (word.startsWith(folder) ? word : join(folder, word))) };
		});
	}
}

/** Whether `agent`, as saved, is one the panel can talk to: an id, a name, its adapter. */
function valid(agent) {
	if (!agent || typeof agent !== 'object' || !ID.test(agent.id ?? '') || typeof agent.name !== 'string' || !agent.name.trim() || typeof agent.acp !== 'string') return false;
	try {
		return commandWords(agent.acp).length > 0;
	} catch {
		return false;
	}
}
