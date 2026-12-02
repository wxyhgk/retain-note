import { noPushEnv } from '@blog/agents/risky-commands.mjs';
import { t } from '@blog/i18n/index.mjs';
import { PiModels } from './panel-models.mjs';
import { CODEX_OWN, CodexServices, isCodexService } from './codex-services.mjs';
import { NO_PUSH_HELPER } from './retainnote-agents.mjs';
import { DEEPSEEK, OPENCODE, profileOf } from './agent-settings.mjs';
import { ACCOUNT_PROVIDER } from './deepseek-account.mjs';

/** Runtime predicates retained for callers; configured agents use explicit profiles. */
export const isClaude = (agent) => profileOf(agent).service === 'claude';
export const isPi = (agent) => profileOf(agent).service === 'pi';
/** Codex, whose service is each conversation's (codex-services.mjs). */
export const isCodex = (agent) => agent?.id === 'codex';

/**
 * How the AI panel's conversations are begun and gone on with, as the panel's routes (routes/conversations.mjs) and the
 * scheduled tasks (automations.mjs) both do: the AIs there are, the service each talks to, and the environment it is
 * started in (the notes, the drive, no pushing).
 * @param {Pick<import('../routes/index.mjs').RetainNote, 'blogRoot' | 'conversations' | 'agentSettings' | 'panelModels' | 'deepseekAccount' | 'drive' | 'programEnv'>} retainnote
 */
export function panelConversations({ blogRoot, conversations, agentSettings, panelModels, deepseekAccount, opencode = null, drive, programEnv }) {
	/** The AIs of the conversations kept: those of 设置 › AI on for an author who has not said (agent-settings.mjs). */
	const used = async () => (await conversations.list()).map((entry) => entry.agent?.id).filter(Boolean);
	/** All the AIs, to go on with a conversation had with one off the panel now; the panel lists those `listed`. */
	const agents = async () => (await agentSettings.config(used)).list;
	const piModels = new PiModels(panelModels.settingsFile, conversations.binFolder);
	const codexServices = new CodexServices(panelModels.settingsFile, { fetch: panelModels.fetch });
	/**
	 * The service `agent` talks to and what it is started with for it; Codex's is the conversation's (`service`, with the
	 * `model` it had: none, the one used last).
	 */
	const serviceOf = async (agent, { service = null, model = null } = {}) => {
		const profile = profileOf(agent);
		if (isCodex(agent)) return codexServices.start(service, model);
		if (profile.service === 'claude') return { env: await panelModels.env(), models: await panelModels.models() };
		if (profile.service === 'pi') return { env: await piModels.env(), models: await piModels.service() };
		// DeepSeek Harness (deepseek-account.mjs): its home, signed in to the account; the account's models shown.
		if (agent.id === DEEPSEEK && deepseekAccount) {
			const status = await deepseekAccount.status();
			if (!status.installed) throw Object.assign(new Error(t('还没有下载 DeepSeek：在 设置 › AI 里点「用 DeepSeek 账号登录」')), { statusCode: 409 });
			if (!status.signedIn) throw Object.assign(new Error(t('还没有登录 DeepSeek 账号：在 设置 › AI 里点「用 DeepSeek 账号登录」')), { statusCode: 409 });
			return { env: deepseekAccount.acpEnv(), models: { id: ACCOUNT_PROVIDER, name: t('DeepSeek 账号'), provider: ACCOUNT_PROVIDER } };
		}
		// OpenCode (opencode-program.mjs): the one found here, on its own setup and free models.
		if (agent.id === OPENCODE && opencode) {
			if (!opencode.find()) throw Object.assign(new Error(t('还没有下载 OpenCode：在 设置 › AI 里点「下载 OpenCode」，下好就能用，不用登录')), { statusCode: 409 });
			return { env: opencode.acpEnv(), models: null };
		}
		return { env: {}, models: null };
	};
	/**
	 * How `agent` is paid for, as 同时问 tags it: `free` (OpenCode's free models), `metered` (a service's API key: by
	 * use), `account` (a subscription or the AI's own login: Claude's account, DeepSeek's, Codex's and the other ACP
	 * AIs', which sign in themselves).
	 * @returns {Promise<'free' | 'metered' | 'account'>}
	 */
	const billingOf = async (agent) => {
		const profile = profileOf(agent);
		if (agent.id === OPENCODE) return 'free';
		if (agent.id === DEEPSEEK) return 'account';
		if (profile.service === 'claude') {
			const models = await panelModels.models();
			return !models || models.id === 'claude-account' ? 'account' : 'metered';
		}
		if (profile.service === 'pi') return 'metered';
		// Codex on a service with a key (the one a new conversation begins on) is paid by use; on its own login, an account.
		if (isCodex(agent)) return (await codexServices.last()) === CODEX_OWN ? 'account' : 'metered';
		return 'account';
	};
	/** What `agent` is started with: in blog/, the drive named, git pushing left to the author, its service's. */
	const startOf = async (agent, { shellSandbox = false, service: chosen = null, model = null } = {}) => {
		const service = await serviceOf(agent, { service: chosen, model });
		return {
			agent,
			env: {
				...programEnv(null, await drive.root()),
				...noPushEnv(process.env, { helper: NO_PUSH_HELPER }),
				...service.env,
			},
			models: service.models,
			shellSandbox: profileOf(agent).shellSandbox && shellSandbox,
		};
	};
	/** The model a conversation had (its model option), to be woken with again. */
	const modelOf = (session) => {
		const value = session.configOptions.find((option) => option.category === 'model' && option.type === 'select')?.currentValue;
		return typeof value === 'string' ? value : null;
	};
	/** The AI `id`, if the panel can talk to it. */
	const agentOf = async (id) => (await agents()).find((candidate) => candidate.id === id) ?? null;
	return {
		used,
		agents,
		agentOf,
		piModels,
		codexServices,
		serviceOf,
		billingOf,
		startOf,
		/** How a conversation with the AI `id` is begun (refused, 404, if there is no such AI). */
		async begun(id, options) {
			const agent = await agentOf(id);
			if (!agent) throw Object.assign(new Error(t('没有能在面板里用的 AI「{id}」', { id })), { statusCode: 404 });
			return { ...(await startOf(agent, options)), cwd: blogRoot };
		},
		/**
		 * A conversation to speak to: one over (kept in chats/, its agent gone) gone on with, its agent started again; Codex
		 * on the service it ran on (`service`: another), with the model it had (`model`: another of the service's).
		 */
		async awake(id, { service = null, model = null } = {}) {
			const session = await conversations.find(id);
			// Its agent being started (another AI or model just chosen): spoken to once it is, not refused meanwhile.
			if (session.state === 'starting') await session.ready();
			if (!['saved', 'closed', 'failed'].includes(session.state)) return session;
			const agent = await agentOf(session.agent.id);
			if (!agent) throw Object.assign(new Error(t('「{name}」不能在面板里用了：新开一个对话', { name: session.agent.name })), { statusCode: 404 });
			const shellSandbox = profileOf(agent).shellSandbox && session.shellSandbox;
			session.shellSandbox = shellSandbox;
			const codex = isCodex(agent) ? { service: service ?? (isCodexService(session.models?.id) ? session.models.id : null), model: model ?? modelOf(session) } : {};
			return conversations.wake(session, await startOf(agent, { shellSandbox, ...codex }));
		},
		/**
		 * The model of a conversation of Codex on a service of its own changed: Codex takes no model it does not know
		 * (OpenAI's), so it is started again with this one, the conversation resumed. Null when that is not so (the model
		 * set as any option is).
		 */
		async chooseModel(id, configId, value) {
			let session = await conversations.find(id);
			// One read back from chats/ on a service of its own: its models known once it is woken on it.
			if (isCodex(session.agent) && isCodexService(session.models?.id) && session.models.id !== CODEX_OWN && !session.models.choices) session = await this.awake(id);
			const option = session.configOptions.find((entry) => entry.id === configId);
			const choices = session.models?.choices;
			if (!isCodex(session.agent) || !Array.isArray(choices) || option?.category !== 'model' || typeof value !== 'string') return null;
			if (!choices.some((choice) => choice.value === value)) throw Object.assign(new Error(t('「{service}」没有模型 {model}', { service: session.models.name, model: value })), { statusCode: 400 });
			if (session.state === 'running' || session.state === 'starting') throw Object.assign(new Error(t('它还在做事：等它做完再换')), { statusCode: 409 });
			if (option.currentValue === value && !['saved', 'closed', 'failed'].includes(session.state)) return session;
			session.sleep();
			return this.awake(id, { model: value });
		},
	};
}
