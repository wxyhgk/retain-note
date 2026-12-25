import { join } from 'node:path';

import { noPushEnv } from '@blog/agents/risky-commands.mjs';
import { troubleKindOf } from '@blog/agents/trouble-kinds.mjs';
import { t } from '@blog/i18n/index.mjs';
import { createChatWorkspace, removeChatWorkspace } from './chat-workspaces.mjs';
import { modelOfValue, OWN } from './ai-services.mjs';
import { NO_PUSH_HELPER } from './retainnote-agents.mjs';
import { DEEPSEEK, OPENCODE, profileOf } from './agent-settings.mjs';
import { ACCOUNT_PROVIDER } from './deepseek-account.mjs';

/** Runtime predicates retained for callers; configured agents use explicit profiles. */
export const isClaude = (agent) => profileOf(agent).service === 'claude';
export const isPi = (agent) => profileOf(agent).service === 'pi';
export const isCodex = (agent) => agent?.id === 'codex';

/**
 * Which of the AIs that take the services of 设置 › AI › 服务 (ai-services.mjs) `agent` is: Claude Code, Codex, pi,
 * OpenCode; null for the others (DeepSeek Harness, its account; those connected from the registry, their own setup).
 * @returns {import('./ai-services.mjs').Kind | null}
 */
export function kindOf(agent) {
	if (!agent) return null;
	if (isClaude(agent)) return 'claude';
	if (isPi(agent)) return 'pi';
	if (isCodex(agent)) return 'codex';
	if (agent.id === OPENCODE) return 'opencode';
	return null;
}

/**
 * The model a conversation on a service has now, as its AI's model option names it: the option's, when it is one of
 * the service's (pi and OpenCode change it themselves), else the one it was started with (Claude Code's option says
 * `default`).
 */
export function currentModelOf(session) {
	const value = session.configOptions.find((option) => option.category === 'model' && option.type === 'select')?.currentValue;
	const choices = session.models?.choices;
	if (typeof value === 'string' && (!Array.isArray(choices) || choices.some((choice) => choice.value === value))) return value;
	return typeof session.models?.current === 'string' ? session.models.current : typeof value === 'string' ? value : null;
}

/** Only recover from the relay's explicit rejection of the latest Codex turn. */
function codexConflict(session) {
	if (!isCodex(session.agent)) return false;
	const from = session.items.findLastIndex((item) => item.kind === 'user' && !item.steer);
	const error = from < 0 ? null : session.items.slice(from + 1).findLast((item) => item.kind === 'error');
	return troubleKindOf(error?.message) === 'codex-session-conflict';
}

/**
 * How the AI panel's conversations are begun and gone on with, as the panel's routes (routes/conversations.mjs) and the
 * scheduled tasks (automations.mjs) both do: the AIs there are, the service each talks to, and the environment it is
 * started in (the notes, the drive, no pushing).
 * @param {{
 *   blogRoot: string,
 *   conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions,
 *   agentSettings: import('./agent-settings.mjs').AgentSettings,
 *   aiServices: import('./ai-services.mjs').AiServices,
 *   deepseekAccount: import('./deepseek-account.mjs').DeepSeekAccount,
 *   opencode?: import('./opencode-program.mjs').OpenCodeProgram | null,
 *   drive: import('../drive/drive.mjs').Drive,
 *   programEnv: (slug: string | null, driveRoot: string | null) => Record<string, string>,
 * }} where
 */
export function panelConversations({ blogRoot, conversations, agentSettings, aiServices, deepseekAccount, opencode = null, drive, programEnv }) {
	const prepared = new Map();
	/** The AIs of the conversations kept: those of 设置 › AI on for an author who has not said (agent-settings.mjs). */
	const used = async () => (await conversations.list()).map((entry) => entry.agent?.id).filter(Boolean);
	/** All the AIs, to go on with a conversation had with one off the panel now; the panel lists those `listed`. */
	const agents = async () => (await agentSettings.config(used)).list;
	/** pi as the project has it (node_modules/.bin), never asking the network as it starts. */
	const piBase = () => ({ PI_ACP_PI_COMMAND: join(conversations.binFolder, 'pi'), PI_OFFLINE: '1' });
	/**
	 * The service `agent` talks to and what it is started with for it: for the AIs that take the services, the
	 * conversation's (`service`, with the `model` it had; none: the one the AI used last; `named`: the name the
	 * conversation kept of it, said if it is gone).
	 */
	const serviceOf = async (agent, { service = null, model = null, named = null } = {}) => {
		const kind = kindOf(agent);
		if (kind === 'opencode' && opencode) await opencode.ensure();
		if (kind) {
			const started = await aiServices.start(kind, service, model, { named });
			const base = kind === 'pi' ? piBase() : kind === 'opencode' && opencode ? opencode.acpEnv() : {};
			return { env: { ...base, ...started.env }, models: started.models };
		}
		// DeepSeek Harness (deepseek-account.mjs): its home, signed in to the account; the account's models shown.
		if (agent.id === DEEPSEEK && deepseekAccount) {
			const status = await deepseekAccount.status();
			if (!status.installed) throw Object.assign(new Error(t('还没有下载 DeepSeek：在 设置 › AI 里点「用 DeepSeek 账号登录」')), { statusCode: 409 });
			if (!status.signedIn) throw Object.assign(new Error(t('还没有登录 DeepSeek 账号：在 设置 › AI 里点「用 DeepSeek 账号登录」')), { statusCode: 409 });
			return { env: deepseekAccount.acpEnv(), models: { id: ACCOUNT_PROVIDER, name: t('DeepSeek 账号'), provider: ACCOUNT_PROVIDER } };
		}
		return { env: {}, models: null };
	};
	/**
	 * How `agent` is paid for, as 同时问 tags it (by the service its new conversations begin on): `free` (OpenCode's free
	 * models), `metered` (a service's API key: by use; pi's own setting, its keys), `account` (a subscription or the AI's
	 * own login: Claude's account, DeepSeek's, Codex's and the other ACP AIs', which sign in themselves).
	 * @returns {Promise<'free' | 'metered' | 'account'>}
	 */
	const billingOf = async (agent) => {
		if (agent.id === DEEPSEEK) return 'account';
		const kind = kindOf(agent);
		if (!kind) return 'account';
		const { service } = await aiServices.last(kind);
		if (service !== OWN[kind]) return 'metered';
		return kind === 'opencode' ? 'free' : kind === 'pi' ? 'metered' : 'account';
	};
	/** What `agent` is started with: in blog/, the drive named, git pushing left to the author, its service's. */
	const startOf = async (agent, { shellSandbox = false, service: chosen = null, model = null, named = null, slug = null } = {}) => {
		const service = await serviceOf(agent, { service: chosen, model, named });
		return {
			agent,
			env: {
				...programEnv(slug, await drive.root()),
				...noPushEnv(process.env, { helper: NO_PUSH_HELPER }),
				...service.env,
			},
			models: service.models,
			shellSandbox: profileOf(agent).shellSandbox && shellSandbox,
		};
	};
	/** The AI `id`, if the panel can talk to it. */
	const agentOf = async (id) => (await agents()).find((candidate) => candidate.id === id) ?? null;
	return {
		used,
		agents,
		agentOf,
		aiServices,
		serviceOf,
		billingOf,
		startOf,
		/** How a conversation with the AI `id` is begun: a reserved fresh workspace, or its own new one. */
		async begun(id, options) {
			const agent = await agentOf(id);
			if (!agent) throw Object.assign(new Error(t('没有能在面板里用的 AI「{id}」', { id })), { statusCode: 404 });
			const reservation = options?.cwd ? null : prepared.get(id);
			if (reservation) {
				clearTimeout(reservation.timer);
				prepared.delete(id);
			}
			const started = await startOf(agent, { ...options, slug: options?.slug ?? reservation?.slug ?? null });
			return { ...started, cwd: options?.cwd ?? reservation?.cwd ?? await createChatWorkspace(blogRoot) };
		},
		/** Prepares a distinct folder and warm Agent for the next ordinary conversation. */
		async prepareNext(id, options) {
			// A speculative warm-up must not retry failed downloads or create empty workspaces.
			if (id === OPENCODE && opencode && !opencode.find()) return;
			const previous = prepared.get(id);
			if (previous) {
				clearTimeout(previous.timer);
				await removeChatWorkspace(blogRoot, previous.cwd).catch(() => false);
			}
			const begun = await this.begun(id, { ...options, cwd: await createChatWorkspace(blogRoot) });
			const reservation = { cwd: begun.cwd, slug: options?.slug ?? null, timer: null };
			reservation.timer = setTimeout(() => {
				if (prepared.get(id) !== reservation) return;
				prepared.delete(id);
				void removeChatWorkspace(blogRoot, reservation.cwd).catch(() => false);
			}, 90_100);
			reservation.timer.unref?.();
			prepared.set(id, reservation);
			conversations.prepare(begun);
		},
		async close() {
			const reservations = [...prepared.values()];
			prepared.clear();
			for (const reservation of reservations) clearTimeout(reservation.timer);
			await Promise.all(reservations.map(({ cwd }) => removeChatWorkspace(blogRoot, cwd).catch(() => false)));
		},
		/**
		 * A conversation to speak to: one over (kept in chats/, its agent gone) gone on with, its agent started again; on
		 * the service it ran on (`service`: another; none kept: its AI's own setting), with the model it had (`model`:
		 * another of the service's).
		 */
		async awake(id, { service = null, model = null, retry = false, readOnly = false } = {}) {
			const session = await conversations.find(id);
			const reconnect = retry && !session.handoffPending && codexConflict(session);
			if (reconnect) session.sleep();
			// Its agent being started (another AI or model just chosen): spoken to once it is, not refused meanwhile.
			if (session.state === 'starting') await session.ready();
			if (!['saved', 'closed', 'failed'].includes(session.state)) return session;
			const agent = await agentOf(session.agent.id);
			if (!agent) throw Object.assign(new Error(t('「{name}」不能在面板里用了：新开一个对话', { name: session.agent.name })), { statusCode: 404 });
			const shellSandbox = profileOf(agent).shellSandbox && session.shellSandbox;
			session.shellSandbox = shellSandbox;
			const kind = kindOf(agent);
			const kept = session.models?.id && session.models.id !== ACCOUNT_PROVIDER ? session.models.id : null;
			const other = Boolean(service && service !== kept);
			const serviced = kind ? { service: service ?? kept ?? OWN[kind], model: model ?? (other ? null : currentModelOf(session)), named: other ? null : session.models?.name ?? null } : {};
			const begun = await startOf(agent, { shellSandbox, ...serviced });
			if (readOnly) begun.env = { ...begun.env, RETAINNOTE_READ_ONLY: '1' };
			if (reconnect || (kind === 'codex' && other && service !== (kept ?? OWN.codex))) session.forgetNativeSession();
			// Begun on another service, or on a model asked for: not put back on the model it had (as its other options are).
			if (kind && (model || other)) session.configOptions = session.configOptions.filter((option) => option.category !== 'model');
			return conversations.wake(session, begun);
		},
		/**
		 * Another model of the service a conversation runs on: kept for its AI's new conversations; Claude Code and Codex
		 * take no model they do not know (their own), so they are started again with it, the conversation resumed. Null when
		 * it is not that (pi and OpenCode are told it as any option).
		 */
		async chooseModel(id, configId, value) {
			let session = await conversations.find(id);
			// The conversation names its AI (its id, its name): which kind it is, as the AIs there are say.
			const kind = kindOf(await agentOf(session.agent.id));
			if (!kind || !session.models?.id) return null;
			// One read back from chats/ on a service: its models known once it is woken on it.
			if (!session.models.choices) session = await this.awake(id);
			const option = session.configOptions.find((entry) => entry.id === configId);
			const choices = session.models?.choices;
			if (!Array.isArray(choices) || option?.category !== 'model' || typeof value !== 'string') return null;
			if (!choices.some((choice) => choice.value === value)) throw Object.assign(new Error(t('「{service}」没有模型 {model}', { service: session.models.name, model: value })), { statusCode: 400 });
			await aiServices.use(kind, session.models.id, value).catch(() => {});
			if (kind === 'pi' || kind === 'opencode') return null;
			if (session.state === 'running' || session.state === 'starting') throw Object.assign(new Error(t('它还在做事：等它做完再换')), { statusCode: 409 });
			if (currentModelOf(session) === value && !['saved', 'closed', 'failed'].includes(session.state)) return session;
			session.sleep();
			return this.awake(id, { model: value });
		},
	};
}
