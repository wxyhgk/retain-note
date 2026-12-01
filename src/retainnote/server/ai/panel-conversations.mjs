import { noPushEnv } from '@blog/agents/risky-commands.mjs';
import { t } from '@blog/i18n/index.mjs';
import { PiModels } from './panel-models.mjs';
import { NO_PUSH_HELPER } from './retainnote-agents.mjs';
import { DEEPSEEK, OPENCODE, profileOf } from './agent-settings.mjs';
import { ACCOUNT_PROVIDER } from './deepseek-account.mjs';

/** Runtime predicates retained for callers; configured agents use explicit profiles. */
export const isClaude = (agent) => profileOf(agent).service === 'claude';
export const isPi = (agent) => profileOf(agent).service === 'pi';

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
	const serviceOf = async (agent) => {
		const profile = profileOf(agent);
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
		return 'account';
	};
	/** What `agent` is started with: in blog/, the drive named, git pushing left to the author, its service's. */
	const startOf = async (agent, { shellSandbox = false } = {}) => {
		const service = await serviceOf(agent);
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
	/** The AI `id`, if the panel can talk to it. */
	const agentOf = async (id) => (await agents()).find((candidate) => candidate.id === id) ?? null;
	return {
		used,
		agents,
		agentOf,
		piModels,
		serviceOf,
		billingOf,
		startOf,
		/** How a conversation with the AI `id` is begun (refused, 404, if there is no such AI). */
		async begun(id, options) {
			const agent = await agentOf(id);
			if (!agent) throw Object.assign(new Error(t('没有能在面板里用的 AI「{id}」', { id })), { statusCode: 404 });
			return { ...(await startOf(agent, options)), cwd: blogRoot };
		},
		/** A conversation to speak to: one over (kept in chats/, its agent gone) gone on with, its agent started again. */
		async awake(id) {
			const session = await conversations.find(id);
			// Its agent being started (another AI or model just chosen): spoken to once it is, not refused meanwhile.
			if (session.state === 'starting') await session.ready();
			if (!['saved', 'closed', 'failed'].includes(session.state)) return session;
			const agent = await agentOf(session.agent.id);
			if (!agent) throw Object.assign(new Error(t('「{name}」不能在面板里用了：新开一个对话', { name: session.agent.name })), { statusCode: 404 });
			const shellSandbox = profileOf(agent).shellSandbox && session.shellSandbox;
			session.shellSandbox = shellSandbox;
			return conversations.wake(session, await startOf(agent, { shellSandbox }));
		},
	};
}
