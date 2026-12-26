import { join } from 'node:path';
import { projectRoot } from '../project-root.mjs';

import { commandWords } from '@blog/process/tasks.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * The AIs the AI panel talks to, over the Agent Client Protocol (@blog/agents/agent-sessions.mjs): built-in agents and
 * additional ACP commands installed from the official catalog. RetainNote keeps their launch command and compatibility
 * profile in local settings. Pi remains the default; other registered agents can be enabled in the panel.
 *
 * Kept in the RetainNote's settings (out of git) as `agents.on`: the ids of those turned on in 设置 › AI. Not said yet: those
 * a conversation kept in chats/ was had with (`used`), as the author had them before. Settings saved before (when the
 * AIs were also started in the terminal and by Alt+Enter) are read as far as they still mean anything: an AI the author
 * added with an adapter of its own is listed after these; its other command lines are let be.
 */

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const DEEPSEEK_HARNESS_ACP = join(projectRoot, 'bin', 'retainnote-deepseek-harness-acp.mjs');
const OPENCODE_ACP = join(projectRoot, 'bin', 'retainnote-opencode-acp.mjs');
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u;

function validPinnedPackage(value, kind) {
	if (typeof value !== 'string' || value.length > 300 || /\s/u.test(value)) return false;
	if (kind === 'uvx') {
		const marker = value.lastIndexOf('==');
		const name = value.slice(0, marker);
		return marker > 0 && /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9._,-]+\])?$/u.test(name) && VERSION.test(value.slice(marker + 2));
	}
	const marker = value.startsWith('@') ? value.indexOf('@', value.indexOf('/') + 1) : value.lastIndexOf('@');
	const name = value.slice(0, marker);
	return marker > 0 && /^(?:@[a-z0-9][a-z0-9._-]{0,213}\/)?[a-z0-9][a-z0-9._-]{0,213}$/u.test(name) && VERSION.test(value.slice(marker + 1));
}

function versionInPinnedPackage(value, kind) {
	if (!validPinnedPackage(value, kind)) return null;
	if (kind === 'uvx') return value.slice(value.lastIndexOf('==') + 2);
	const marker = value.startsWith('@') ? value.indexOf('@', value.indexOf('/') + 1) : value.lastIndexOf('@');
	return value.slice(marker + 1);
}

/** Validated distribution metadata saved beside a registered custom agent. */
export function customAgentDistribution(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value) || !['npx', 'uvx'].includes(value.kind)
		|| !validPinnedPackage(value.package, value.kind) || typeof value.version !== 'string' || !VERSION.test(value.version)
		|| versionInPinnedPackage(value.package, value.kind) !== value.version) return null;
	if (value.args !== undefined && (!Array.isArray(value.args) || value.args.length > 32
		|| value.args.some((arg) => typeof arg !== 'string' || arg.length > 500))) return null;
	if (value.nodeRequired !== undefined && (value.kind !== 'npx' || typeof value.nodeRequired !== 'string' || !VERSION.test(value.nodeRequired))) return null;
	if (value.uvRequired !== undefined && (value.kind !== 'uvx' || typeof value.uvRequired !== 'string' || !VERSION.test(value.uvRequired))) return null;
	if (!['official', 'custom'].includes(value.source)) return null;
	return {
		kind: value.kind,
		package: value.package,
		version: value.version,
		args: value.args ?? [],
		source: value.source,
		...(value.nodeRequired ? { nodeRequired: value.nodeRequired } : {}),
		...(value.uvRequired ? { uvRequired: value.uvRequired } : {}),
	};
}

// Adapted from Codeg's Apache-2.0 ACP registry and wire-delivery gate
// (src-tauri/src/acp/registry.rs and connection.rs). Unknown catalog IDs stay off.
const ACP_WIRE_MCP_COMPATIBILITY = Object.freeze({
	'claude-acp': { accepts: true, delivers: true },
	'codex-acp': { accepts: true, delivers: true },
	gemini: { accepts: true, delivers: true },
	'openclaw-acp': { accepts: false, delivers: false },
	opencode: { accepts: true, delivers: true },
	cline: { accepts: true, delivers: false },
	hermes: { accepts: true, delivers: true },
	'codebuddy-code': { accepts: true, delivers: true },
	'kimi-code': { accepts: true, delivers: true },
	'pi-acp': { accepts: true, delivers: false },
	'grok-build': { accepts: true, delivers: true },
	cursor: { accepts: true, delivers: true },
	'deepseek-acp': { accepts: true, delivers: true },
	'qoder-cli': { accepts: true, delivers: true },
	antigravity: { accepts: true, delivers: true },
	'kiro-cli': { accepts: true, delivers: true },
	'codeg-zcode-acp': { accepts: true, delivers: true },
	'codeg-trae-cli': { accepts: true, delivers: true },
	'codeg-command-code': { accepts: true, delivers: true },
	'codeg-minimax-code': { accepts: true, delivers: true },
});

export function acpCatalogProfile(id) {
	const compatibility = ACP_WIRE_MCP_COMPATIBILITY[id];
	const acceptsMcpServers = compatibility?.accepts === true;
	const deliversMcpServers = compatibility?.delivers === true;
	return {
		acceptsMcpServers,
		deliversMcpServers,
		supportsMcpServers: acceptsMcpServers && deliversMcpServers,
		verified: compatibility !== undefined,
	};
}

export const AGENT_PRESETS = Object.freeze([
	{ id: 'pi', name: 'pi', acp: 'pi-acp', service: 'pi', supportsMcpServers: false, shellSandbox: true, testingAdapter: true },
	{ id: 'claude', name: 'Claude', acp: 'claude-agent-acp', install: 'npm install -g @anthropic-ai/claude-code', service: 'claude', supportsMcpServers: true, shellSandbox: false, testingAdapter: true },
	{ id: 'codex', name: 'Codex', acp: 'codex-acp', install: 'npm install -g @openai/codex', service: 'native', supportsMcpServers: true, shellSandbox: false, testingAdapter: true },
	// DeepSeek Harness on a DeepSeek account (bin/retainnote-deepseek-harness-acp.mjs; signed in and downloaded from
	// 设置 › AI when there is no DeepSeek Harness.app: deepseek-account.mjs).
	{ id: 'deepseek-harness', name: 'DeepSeek', acp: JSON.stringify(DEEPSEEK_HARNESS_ACP), service: 'native', supportsMcpServers: true, shellSandbox: false, enabledByDefault: true, testingAdapter: false },
	// OpenCode found on this machine, on its free models: no account, no key (bin/retainnote-opencode-acp.mjs,
	// opencode-program.mjs). One added from the ACP registry before (the same id) gives way to it.
	{ id: 'opencode', name: 'OpenCode', acp: JSON.stringify(OPENCODE_ACP), service: 'native', supportsMcpServers: true, shellSandbox: false, enabledByDefault: true, testingAdapter: false },
]);

/** The id of DeepSeek Harness among the AIs. */
export const DEEPSEEK = 'deepseek-harness';

/** The id of OpenCode among the AIs. */
export const OPENCODE = 'opencode';

/**
 * @typedef {{ id: string, name: string, acp: string, install?: string, service?: 'pi' | 'claude' | 'native', supportsMcpServers?: boolean, mcpDisabled?: boolean, shellSandbox?: boolean }} Agent
 */

export class AgentSettings {
	/**
	 * @param {string} settingsFile the RetainNote's settings (.retainnote-settings.json)
	 * @param {{ env?: NodeJS.ProcessEnv }} [options] `RETAINNOTE_TERMINAL_AGENT_DIR`: the browser tests' stand-ins, by their full
	 *   path; `RETAINNOTE_AGENTS_ON`: the AIs on when the settings say nothing, the first the default (the tests talk
	 *   to the Claude stand-in first)
	 */
	constructor(settingsFile, { env = process.env } = {}) {
		this.settingsFile = settingsFile;
		this.env = env;
	}

	/**
	 * All the AIs (pi, RetainNote's others, any the author added), those listed in the panel (`listed`), which are on, and
	 * the one a conversation is begun with when the author has chosen none.
	 * @param {() => Promise<string[]> | string[]} [used] the AIs of the conversations kept, for `on` when nothing is saved
	 * @returns {Promise<{ list: Agent[], listed: Agent[], on: string[], default: string }>}
	 */
	async config(used = () => []) {
		const saved = (await readSettings(this.settingsFile)).agents ?? {};
		const added = (Array.isArray(saved.list) ? saved.list : []).filter((agent) => valid(agent) && !AGENT_PRESETS.some((preset) => preset.id === agent.id));
		const disabled = new Set(Array.isArray(saved.mcpDisabled) ? saved.mcpDisabled : []);
		const list = this.#standIns([...AGENT_PRESETS, ...added.map((agent) => {
			const distribution = customAgentDistribution(agent.distribution);
			return {
				id: agent.id,
				name: agent.name,
				acp: agent.acp,
				service: agent.service ?? profileOf({ acp: agent.acp }).service,
				supportsMcpServers: acpCatalogProfile(agent.id).supportsMcpServers,
				shellSandbox: profileOf({ acp: agent.acp }).shellSandbox,
				...(distribution ? {
					distribution,
					...(distribution.nodeRequired ? { nodeRequired: distribution.nodeRequired } : {}),
					...(distribution.uvRequired ? { uvRequired: distribution.uvRequired } : {}),
				} : {}),
				...(agent.description ? { description: agent.description } : {}),
				...(agent.repository ? { repository: agent.repository } : {}),
			};
		})]).map((agent) => disabled.has(agent.id) ? { ...agent, mcpDisabled: true } : agent);
		const testing = ownEnv('AGENTS_ON', this.env) ? ownEnv('AGENTS_ON', this.env).split(',').map((id) => id.trim()) : null;
		const selectable = list.filter((agent) => agent.id !== 'pi');
		const selected = Array.isArray(saved.on)
			? saved.on
			: [...(testing ?? (await used())), ...(testing ? [] : list.filter((agent) => agent.enabledByDefault === true).map(({ id }) => id)), ...added.filter((agent) => agent.enabled !== false).map(({ id }) => id)];
		const on = [...new Set(selected)].filter((id) => selectable.some((agent) => agent.id === id));
		const listed = list.filter((agent) => agent.id === 'pi' || on.includes(agent.id));
		const first = testing?.find((id) => listed.some((agent) => agent.id === id));
		// A new conversation's AI: the one the author chose (通用 › 新对话默认用; `panelDefault`, not the old `default`,
		// Alt+Enter's, let go), else OpenCode (free, no login) when it is on, else pi.
		const chosen = typeof saved.panelDefault === 'string' && listed.some((agent) => agent.id === saved.panelDefault) ? saved.panelDefault : null;
		const fallback = listed.some((agent) => agent.id === OPENCODE) ? OPENCODE : 'pi';
		return { list, listed, on: [...new Set(on)], default: first ?? chosen ?? fallback };
	}

	/**
	 * Whether a turn RetainNote cut off by going away (restarted, gone wrong) is gone on with once it is back
	 * (AgentSessions.goOnAfterRestart): `agents.goOnAfterRestart`, on unless the author turned it off.
	 */
	async goOnAfterRestart() {
		return (await readSettings(this.settingsFile)).agents?.goOnAfterRestart !== false;
	}

	/** 设置 › AI: the AIs besides pi, each whether it is on; whether a turn cut off by a restart is gone on with. */
	async shown(used) {
		const { list, on, default: panelDefault } = await this.config(used);
		return {
			// What a new conversation is begun with (通用 › 新对话默认用).
			panelDefault,
			agents: list.filter((agent) => agent.id !== 'pi').map((agent) => ({
				id: agent.id,
				name: agent.name,
				install: agent.install ?? '',
				on: on.includes(agent.id),
				...(agent.distribution ? { distribution: agent.distribution } : {}),
				// What one connected from the ACP registry says of itself: shown where it is set up (设置 › AI).
				...(agent.description ? { description: agent.description } : {}),
				...(agent.repository ? { repository: agent.repository } : {}),
			})),
			goOnAfterRestart: await this.goOnAfterRestart(),
		};
	}

	/** Which registered ACP Agents are on (pi is always on), and whether a turn cut off by a restart is gone on with. */
	async set(change, used) {
		const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
		if (!change || typeof change !== 'object' || (change.on === undefined && change.goOnAfterRestart === undefined && change.panelDefault === undefined)) throw fail(t('AI 设置无效'));
		const { list, listed } = await this.config(used);
		const selectable = list.filter((agent) => agent.id !== 'pi');
		if (change.on !== undefined && (!Array.isArray(change.on) || change.on.some((id) => !selectable.some((agent) => agent.id === id)))) throw fail(t('AI 名单无效'));
		if (change.goOnAfterRestart !== undefined && typeof change.goOnAfterRestart !== 'boolean') throw fail(t('「重启后接着做」只能打开或关掉'));
		// One of those in the panel (pi, or one on), or one turned on in the same change.
		const inPanel = (id) => id === 'pi' || listed.some((agent) => agent.id === id) || (Array.isArray(change.on) && change.on.includes(id));
		if (change.panelDefault !== undefined && (typeof change.panelDefault !== 'string' || !inPanel(change.panelDefault))) throw fail(t('默认的 AI 要是 AI 面板里有的'));
		await updateSettings(this.settingsFile, (settings) => ({
			...settings,
			agents: { ...(settings.agents ?? {}), ...(change.on !== undefined ? { on: [...new Set(change.on)] } : {}), ...(change.goOnAfterRestart !== undefined ? { goOnAfterRestart: change.goOnAfterRestart } : {}), ...(change.panelDefault !== undefined ? { panelDefault: change.panelDefault } : {}) },
		}));
		return this.shown(used);
	}

	async setMcpEnabled(id, enabled) {
		await updateSettings(this.settingsFile, (settings) => {
			const agents = settings.agents ?? {};
			const disabled = new Set(Array.isArray(agents.mcpDisabled) ? agents.mcpDisabled : []);
			if (enabled) disabled.delete(id);
			else disabled.add(id);
			return { ...settings, agents: { ...agents, mcpDisabled: [...disabled] } };
		});
	}

	/** Register a user-approved Agent Client Protocol command from the ACP catalog. */
	async addCustom(agent) {
		const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
		if (!valid(agent)) throw fail(t('ACP Agent 配置无效'));
		if (AGENT_PRESETS.some((preset) => preset.id === agent.id)) throw fail(t('内置 Agent 不能作为自定义 Agent 重复添加'), 409);
		const added = {
			id: agent.id,
			name: agent.name.trim(),
			acp: agent.acp,
			service: agent.service ?? 'native',
			supportsMcpServers: acpCatalogProfile(agent.id).supportsMcpServers,
			...(agent.distribution ? { distribution: customAgentDistribution(agent.distribution) } : {}),
			...(typeof agent.description === 'string' && agent.description.trim().length > 0 && agent.description.length <= 500 ? { description: agent.description } : {}),
			...(typeof agent.repository === 'string' && /^https:\/\//u.test(agent.repository) ? { repository: agent.repository.slice(0, 500) } : {}),
		};
		if (agent.distribution && !added.distribution) throw fail(t('ACP Agent 分发清单无效'));
		const previouslyOn = (await this.config()).on;
		await updateSettings(this.settingsFile, (settings) => {
			const agents = settings.agents ?? {};
			const list = Array.isArray(agents.list) ? agents.list : [];
			if (list.some((entry) => entry.id === added.id)) throw fail(t('这个 ACP Agent 已经接入了'), 409);
			return {
				...settings,
				agents: {
					...agents,
					list: [...list, added],
					on: [...new Set([...(Array.isArray(agents.on) ? agents.on : previouslyOn), added.id])],
				},
			};
		});
		return (await this.config()).list.find(({ id }) => id === added.id);
	}

	/** Browser tests: the adapters of RETAINNOTE_TERMINAL_AGENT_DIR (stand-ins), by their full path. */
	#standIns(list) {
		const folder = ownEnv('TERMINAL_AGENT_DIR', this.env);
		if (!folder) return list;
		const realPi = ownEnv('E2E_REAL_PI', this.env) === '1';
		return list.map((agent) => {
			if (agent.testingAdapter === false) return agent;
			if (realPi && agent.id === 'pi') return agent;
			return { ...agent, acp: agent.acp.replace(/^(\S+)/u, (word) => (word.startsWith(folder) ? word : join(folder, word))) };
		});
	}
}

/** Whether `agent`, as saved, is one the panel can talk to: an id, a name, its adapter. */
function valid(agent) {
	if (!agent || typeof agent !== 'object' || !ID.test(agent.id ?? '') || typeof agent.name !== 'string' || !agent.name.trim() || typeof agent.acp !== 'string') return false;
	if (agent.service !== undefined && !['pi', 'claude', 'native'].includes(agent.service)) return false;
	if (agent.supportsMcpServers !== undefined && typeof agent.supportsMcpServers !== 'boolean') return false;
	if (agent.description !== undefined && (typeof agent.description !== 'string' || agent.description.length > 500)) return false;
	if (agent.repository !== undefined && (typeof agent.repository !== 'string' || agent.repository.length > 500 || !/^https:\/\//u.test(agent.repository))) return false;
	if (agent.distribution !== undefined && !customAgentDistribution(agent.distribution)) return false;
	try {
		return commandWords(agent.acp).length > 0;
	} catch {
		return false;
	}
}

/** Runtime compatibility comes from the configured profile; unknown ACP agents use native defaults. */
export function profileOf(agent) {
	if (agent && ['pi', 'claude', 'native'].includes(agent.service)
		&& typeof agent.supportsMcpServers === 'boolean' && typeof agent.shellSandbox === 'boolean') {
		return { service: agent.service, supportsMcpServers: agent.supportsMcpServers, shellSandbox: agent.shellSandbox };
	}
	return {
		service: ['pi', 'claude'].includes(agent?.service) ? agent.service : 'native',
		supportsMcpServers: agent?.supportsMcpServers === true,
		shellSandbox: agent?.shellSandbox === true,
	};
}
