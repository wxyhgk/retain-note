import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { DelegationStore } from '../../../../packages/agents/delegation-store.mjs';
import { DelegationManager, TERMINAL } from '../../../../packages/agents/delegation-manager.mjs';
import { READ_ONLY_ENV } from '@blog/agents/inline-ai.mjs';
import { GroupChatManager } from '../../../../packages/agents/group-chat-manager.mjs';
import { TurnCheckpoints } from '@blog/agents/turn-checkpoints.mjs';
import { listPlugins } from '@blog/kernel/node.mjs';
import { articleBundlePaths, chatsRootOf, preferencesFileOf } from '../../../articles/bundle-paths.mjs';
import { articleSummary } from '../../../articles/schemas.mjs';
import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { FileRepository } from '../files/file-repository.mjs';
import { AnswerRendering } from './answer-rendering.mjs';
import { noteLeave } from './note-tools.mjs';
import { checkNoteWrite } from './note-write-check.mjs';
import { conversationHandle } from './conversation-handle.mjs';
import { createSettingsCapability } from '../capabilities/settings.mjs';
import { AgentModelSettings } from './agent-model-settings.mjs';
import { conversationFilesCapability } from '../capabilities/files.mjs';
import { createAcpAgentCatalogCapability } from './acp-agent-catalog.mjs';
import { OpenCodeCredentials } from './opencode-credentials.mjs';
import { ShellAudit } from '../system/shell-audit.mjs';
import { retainnoteEnv, ownEnv, codeCache } from '../own-names.mjs';
import { AgentMemory } from './agent-memory.mjs';
import { AiUsage } from './ai-usage.mjs';
import { agentDispatch } from './automation-dispatch.mjs';
import { Automations } from './automations.mjs';
import { AnswerFolds } from './answer-folds.mjs';
import { ChatDigest } from './chat-digest.mjs';
import { ChatFiling } from './chat-filing.mjs';
import { ChatLibrary, libraryFileOf } from './chat-library.mjs';
import { ChatSettled } from './chat-settled.mjs';
import { MemoryDream } from './memory-dream.mjs';
import { MemorySuggest } from './memory-suggest.mjs';
import { kindOf, panelConversations } from './panel-conversations.mjs';
import { createDelegationTools } from './delegation-tools.mjs';
import { createTimerTools } from './timer-tools.mjs';
import { DelegationAccess } from './delegation-access.mjs';
import { AiServices } from './ai-services.mjs';
import { createChatWorkspace } from './chat-workspaces.mjs';
import { workspaceCheckpoints } from './workspace-checkpoints.mjs';
import { CHAT_MODEL_SETUP, chatModelApproval, mayConfigureChatModels, modelSetupOperations } from './chat-model-setup.mjs';
import { ModelMetadata, modelMetadataFile } from './model-metadata.mjs';
import { DeepSeekAccount } from './deepseek-account.mjs';
import { OpenCodeProgram, openCodeFolder } from './opencode-program.mjs';
import { retainnoteChatPage, retainnoteTell } from './retainnote-agents.mjs';
import { withPageLocks } from '../articles/page-lock.mjs';
import { filesByPage } from '../articles/to-review.mjs';
import { acpCatalogProfile, DEEPSEEK, OPENCODE, profileOf } from './agent-settings.mjs';
import { ACCOUNT_PROVIDER } from './deepseek-account.mjs';
import { modsApprovalTitle, modsLeave } from '../mods/mods-capability.mjs';

/** How long after a conversation's turn the pages it changed are still taken for its own (watch_page: not told it). */
const WATCH_OWN_WRITES = 10_000;

/** What each AI is good at, a line for another AI choosing whom to delegate to. */
const STRENGTHS = {
	pi: 'RetainNote 里的 pi：读写笔记、用页面工具、在命令沙盒里跑命令', // i18n-ignore: for the AI
	claude: 'Claude Code：仔细推理、长代码、改多个文件、审查', // i18n-ignore: for the AI
	codex: 'Codex：写代码和调试、跑测试', // i18n-ignore: for the AI
	'deepseek-harness': 'DeepSeek：中文写作和推理', // i18n-ignore: for the AI
	opencode: 'OpenCode：免费模型，适合查找、整理这类简单的事', // i18n-ignore: for the AI
};

function resolveDelegationContextRefs(refs, parentSession) {
	const byId = new Map(parentSession.items.map((item) => [item.id, item]));
	return refs.map((ref) => {
		const match = /^conversation-item:([a-z0-9._-]{1,128})$/u.exec(ref);
		if (!match) throw Object.assign(new Error(t('不支持这个委派上下文引用')), { statusCode: 400 });
		const item = byId.get(match[1]);
		if (!item || !['user', 'message', 'thought'].includes(item.kind)) throw Object.assign(new Error(t('委派上下文引用不存在或不可共享')), { statusCode: 404 });
		return `${item.kind === 'user' ? '作者' : 'Agent'}：${item.text}`; // i18n-ignore: for the AI
	});
}

/**
 * The RetainNote's AI put together (src/retainnote/server/modules/ai.mjs asks for it, the routes are given its parts): the AI panel's
 * conversations (@blog/agents' AgentSessions, told as the RetainNote tells: retainnote-agents.mjs) and what goes on around them:
 * what a turn changed, put back; what it used; 记忆 and 记住这条？; a conversation settled, titled, filed, its 要点;
 * the notices (消息, QQ), what an AI tells the author itself; 定时任务, 每天简报, 论文推荐.
 *
 * How they are told of each other, here only:
 * - a turn begun (`beforeTurn`): the memory, and the notices sent since the conversation last spoke (QQ's), told with it;
 * - a turn over (`turnOver`): the memory shows what it wrote, the notices say the turn is over (session-notices.mjs),
 *   the conversation settles a while later (titled, filed, its 要点: chat-filing.mjs, chat-digest.mjs), and an archived
 *   one spoken in again comes out of the archive;
 * - `automating`: the conversations a scheduled task's run goes on in (agentDispatch adds them): told of by the task,
 *   not again by session-notices;
 * - `fromQQ`: the conversations whose turn was asked from the phone (QQ, Telegram: the assistant adds them): their end
 *   told there, not again here.
 *
 * The notices (消息, QQ, Telegram, the 助手, 每天简报, 论文推荐) are not made here: `notices` makes them (notify/assemble.mjs,
 * given by src/retainnote/server/modules/ai.mjs), told of the conversations through `Notices` below, so the AI does not know them.
 *
 * Made with nothing running: `start()` once the server listens (the browser tests' `testing`: only QQ, to its stand-in,
 * and the scheduled tasks when a test asks for them), `stop()` as it closes.
 *
 * @param {{
 *   projectRoot: string,
 *   blogRoot: string,
 *   settingsFile: string,
 *   testing: boolean,
 *   agentSettings: import('./agent-settings.mjs').AgentSettings,
 *   aiSettings: import('./ai-settings.mjs').AiSettings,
 *   localeSettings: import('../locale-settings.mjs').LocaleSettings,
 *   appearanceSettings?: import('../appearance-settings.mjs').AppearanceSettings,
 *   pluginSettings?: import('../plugin-settings.mjs').PluginSettings,
 *   embeddingSettings: import('../semantic/embedding-settings.mjs').EmbeddingSettings,
 *   warn: (message: string) => void,
 *   notices: (shared: { automating: Set<string>, fromPhone: Set<string> }) => Notices,
 *   main: MainSide,
 * }} where
 */
export function assembleAi({ projectRoot, blogRoot, settingsFile, testing, agentSettings, aiSettings, localeSettings, appearanceSettings, pluginSettings, embeddingSettings, warn, notices: makeNotices, main }) {
	const { capabilities, programEnv, articles, toReview = null, drive } = main;
	// The pages' attached files (a conversation's file sent on): read from disk, as the rest of the RetainNote does.
	const files = new FileRepository(blogRoot);
	// The title of a page, as its page says it (a conversation filed by what it was about; a timer's page).
	const articleTitle = async (slug) => articleSummary(await readFile(articleBundlePaths(blogRoot, slug).markdown, 'utf8'), '').title || null;
	// A finished answer as HTML (its macros, its links to pages), kept in the RetainNote's cache.
	const answerRendering = new AnswerRendering({ articles, cacheDirectory: codeCache(projectRoot, 'answers') });
	// The AI panel's conversations, with the agents' ACP adapters of the project's dependencies.
	// Kept in chats/ beside blog/ (out of git), each a page (written as an article's draft: retainnote-agents.mjs);
	// the browser tests' beside their copy of blog/.
	const chats = new ChatStore(chatsRootOf(blogRoot), { page: retainnoteChatPage });
	// 对话的整理: folders of the conversations and how each is placed, beside them (chats/library.json, out of git).
	const chatLibrary = new ChatLibrary({ file: libraryFileOf(chatsRootOf(blogRoot)) });
	// A conversation settled (its last turn over a while ago): its title, folder and 要点 tidied then.
	const settled = new ChatSettled();
	// The notes before and after each of their turns (what a turn changed, put back), in the RetainNote's cache (out of git).
	const checkpoints = new TurnCheckpoints(blogRoot, codeCache(projectRoot, 'turn-checkpoints'), {}, {
		// Put back as any other change to a page: not while something writes it.
		exclusive: (path, task) => {
			const [slug, inside] = path.split('/', 2);
			return inside && SLUG_PATTERN.test(slug) ? withPageLocks(blogRoot, slug, task) : task();
		},
	});
	// A conversation's own working folder (a 子 AI's: its parent's) kept the same way, within limits (workspace-checkpoints.mjs).
	const ownFolders = workspaceCheckpoints(blogRoot);
	// The notes kept once, soon after it starts: the first turn then waits for what changed since, not for all of them.
	let initialCheckpoint = null;
	let initialCheckpointTaken = false;
	let stopped = false;
	let delegationManager = null;
	// pi served in this process (pi-agent.mjs), not started as pi-acp: its SDK loaded when first asked for.
	const inProcess = async (env, { shellSandbox = false } = {}) => {
		const id = ownEnv('CONVERSATION', env);
		const { piInProcess } = await import('./pi-agent.mjs');
		const settingsRoot = dirname(settingsFile);
		// Protect remaining copies of private settings alongside the active file.
		const settingsNames = await readdir(settingsRoot);
		const privateFiles = [
			settingsFile,
			resolve(settingsRoot, '.retainnote-rule-extensions'),
			...settingsNames.filter((name) => name.startsWith('.') && name.endsWith('-settings.json') && resolve(settingsRoot, name) !== settingsFile)
				.map((name) => resolve(settingsRoot, name)),
		];
		const bashSandbox = {
			roots: [...new Set([blogRoot, settingsRoot])],
			privateFiles,
			protectedPaths: [
				...privateFiles,
				resolve(projectRoot, '.git'), resolve(projectRoot, '.retainnote-local.json'),
				resolve(settingsRoot, '.retainnote-cache'), codeCache(projectRoot),
				resolve(projectRoot, 'src'), resolve(projectRoot, 'packages'), resolve(projectRoot, 'plugins'),
				resolve(projectRoot, 'bin'), resolve(projectRoot, 'tools'), resolve(projectRoot, 'node_modules'),
				resolve(projectRoot, 'third_party'), resolve(projectRoot, 'package.json'), resolve(projectRoot, 'package-lock.json'),
			],
		};
		return piInProcess(env, {
			capabilities,
			// The services of 设置 › AI › 服务, read here (their keys never in pi's environment).
			services: aiServices,
			extraTools: id && delegationManager ? await conversationToolsFor(conversations.get(id), { readOnly: env[READ_ONLY_ENV] === '1' }) : [],
			bashSandbox: shellSandbox ? bashSandbox : undefined,
			capabilityContext: () => {
				if (!id) return null;
				try {
					const session = conversations.get(id);
					const desktop = desktopTurns.has(session) && !fromQQ.has(id) && !automating.has(id);
					const canWrite = () => desktopTurns.has(session) && !fromQQ.has(id) && !automating.has(id);
					return { session, conversation: conversationHandle(session), desktop, readOnly: !desktop, canWrite, canWriteChatModels: () => mayConfigureChatModels(session, canWrite()) };
				} catch {
					return null;
				}
			},
		});
	};
	// The agents told where the author is as the RetainNote says it (retainnote-agents.mjs: the article open, its ai/brief.md).
	// What each of their turns used, as the agent says it (设置 › AI › 用量), in the RetainNote's cache (out of git).
	const aiUsage = new AiUsage(codeCache(projectRoot, 'ai-usage.jsonl'));
	// The conversations a scheduled task's run goes on in (agentDispatch adds them): told of by the task, not by the notices.
	const automating = new Set();
	// The conversations whose turn was asked from the phone (QQ, Telegram: the 助手 adds them): its end told there, not again here.
	const fromQQ = new Set();
	// 消息 and all that tells the author (notify/assemble.mjs): told of the conversations as they go.
	const notices = makeNotices({ automating, fromPhone: fromQQ });
	const desktopTurns = new WeakSet();
	const markDesktopTurn = (session, desktop) => {
		if (desktop) desktopTurns.add(session);
		else desktopTurns.delete(session);
	};
	// 设置 › AI › 服务: the services the panel's AIs talk to, each used by every AI that speaks what it speaks.
	const aiServices = new AiServices(settingsFile, {
		codexCatalog: testing ? null : resolve(dirname(settingsFile), '.retainnote-cache', 'codex-service-catalogs'),
		modelMetadata: testing ? null : new ModelMetadata(modelMetadataFile(settingsFile)),
	});
	const agentModelSettings = new AgentModelSettings();
	// 用 DeepSeek 账号登录: RetainNote's own DeepSeek Harness, downloaded when wanted (deepseek-account.mjs).
	// Signed in, it is among the panel's AIs (设置 › AI on).
	const deepseekAccount = new DeepSeekAccount(codeCache(projectRoot, 'dsh'), {
		whenSignedIn: async () => {
			const { on } = await agentSettings.config(panel.used);
			if (!on.includes(DEEPSEEK)) await agentSettings.set({ on: [...on, DEEPSEEK] }, panel.used);
		},
	});
	// Never use the author's cache or reach a registry from isolated servers.
	const isolated = testing || process.env.E2E_ISOLATED === '1' || Boolean(process.env.NODE_TEST_CONTEXT);
	const opencode = isolated
		? new OpenCodeProgram(null, { env: { ...process.env, RETAINNOTE_OPENCODE_PROGRAM: process.env.RETAINNOTE_OPENCODE_PROGRAM ?? '' } })
		: new OpenCodeProgram(openCodeFolder(), { legacy: codeCache(projectRoot, 'opencode') });
	const opencodeCredentials = new OpenCodeCredentials({ program: opencode });
	/**
	 * Whether the author lets a capability be used (the registry's, the main side's, asks this): the conversation's
	 * 允许/拒绝 card, worded for what is asked. `context` is the conversation's (`session`, `desktop`, `requestApproval`).
	 */
	const approveCapability = ({ id, access, context, args }) => {
		if (id === CHAT_MODEL_SETUP) {
			if (context?.canWriteChatModels?.() !== true) return false;
			return context.requestApproval?.({ title: chatModelApproval(args), kind: 'edit' });
		}
		if (id === 'acp-agents.connect') {
			const mcp = acpCatalogProfile(args.id).supportsMcpServers ? t('同时转发 RetainNote MCP 工具') : t('不转发 RetainNote MCP 工具');
			const checksum = args.sha256 ? `SHA-256 ${args.sha256}` : t('（ACP 目录未公布 SHA-256）');
			const artifact = args.distribution === 'binary'
				? `${args.platform}: ${args.archive} ${checksum}`
				: `${args.distribution}: ${args.package}`;
			const detail = `${args.id} ${args.version} (${artifact}; ${mcp})`;
			return context?.requestApproval?.({ title: t('接入 ACP Agent：{agent}', { agent: detail }), kind: 'edit' });
		}
		if (id === 'files.send_to_qq') {
			const name = args.attachmentId
				? context?.session?.items.find((item) => item.kind === 'attachment' && item.id === args.attachmentId)?.name
				: typeof args.slug === 'string' && typeof args.path === 'string' && `${args.slug}/${args.path}`;
			if (!context?.desktop || !name) return false;
			const shown = [...name.replace(/[\p{Cc}\p{Cf}]/gu, ' ')].slice(0, 220).join('');
			return context.requestApproval?.({ title: t('发送到已绑定的 QQ：{name}', { name: shown }), kind: 'edit' });
		}
		// 改装: which mod, what of it (mods-capability.mjs).
		if (id.startsWith('mods.')) return context?.requestApproval?.({ title: modsApprovalTitle(id, args), kind: 'edit' });
		return context?.requestApproval?.({ title: id, kind: access === 'write' ? 'edit' : 'read' });
	};
	const settingsCapability = createSettingsCapability({
		localeSettings,
		appearanceSettings,
		notifier: notices.notifier,
		aiSettings,
		embeddingSettings,
		aiServices,
		modelSetup: modelSetupOperations({
			aiServices,
			agentModelSettings,
			unmanagedModelAgents: async () => (await panel.agents()).filter((agent) => !kindOf(agent) && agent.id !== DEEPSEEK).map(({ id, name }) => ({
				id,
				name,
				why: agentModelSettings.supports(id) ? t('RetainNote 有这个 Agent 的原生配置写入器') : t('这个 ACP Agent 使用自己的模型配置，RetainNote 尚无对应写入器'),
				...(agentModelSettings.supports(id) ? { useInstead: 'agents.set_model' } : {}),
			})),
		}),
		pluginsShown: pluginSettings && (async () => {
			const disabled = new Set(await pluginSettings.disabled());
			return listPlugins(projectRoot).map(({ id }) => ({ id, enabled: !disabled.has(id) }));
		}),
		reportChange: ({ id, title, body }) => notices.inbox.add({ kind: 'settings-change', title, body, key: id }, 'here'),
	});
	capabilities.register(settingsCapability.capability);
	// The official ACP registry's AIs: connected by an AI (its capability) or from 设置 › AI (routes/conversations.mjs).
	// Browser tests: RETAINNOTE_ACP_REGISTRY_FILE, a registry of their own, not the network's.
	const registryFile = ownEnv('ACP_REGISTRY_FILE');
	const acpCatalog = createAcpAgentCatalogCapability({
		agentSettings,
		cacheFolder: codeCache(projectRoot, 'acp-agents'),
		...(registryFile ? { fetchImpl: async () => new Response(await readFile(registryFile), { headers: { 'content-type': 'application/json' } }) } : {}),
	});
	capabilities.register(acpCatalog);
	const shellAudit = new ShellAudit(codeCache(projectRoot, 'shell-audit.jsonl'), { warn });
	// 记住这条？: after a turn, a preference the author said offered to be remembered in .agents/memory/preferences.md (memory-suggest.mjs).
	// The browser tests' asks only a stand-in on this machine: a key a test typed for DeepSeek is never tried on DeepSeek.
	// 记忆: what the AIs remember across conversations, beside the preferences (agent-memory.mjs): told as each turn
	// begins, what a turn wrote into it shown after it (记下了, to be undone); each change kept in 改动记录, beside the
	// conversations (chats/memory-history.json: out of git).
	const memory = new AgentMemory({ folder: dirname(preferencesFileOf(blogRoot)), settingsFile, historyFile: resolve(chatsRootOf(blogRoot), 'memory-history.json') });
	const memorySuggest = new MemorySuggest({ settingsFile, preferencesFile: preferencesFileOf(blogRoot), localOnly: testing, memory });
	// 整理记忆: each night the memory gone over with the day's conversations, changes proposed (memory-dream.mjs),
	// kept beside the conversations (chats/memory-dream.json). Not on its own in the browser tests (by hand only,
	// of a stand-in on this machine).
	const memoryDream = new MemoryDream({ settingsFile, memory, chatsRoot: chatsRootOf(blogRoot), notesRoot: blogRoot, file: resolve(chatsRootOf(blogRoot), 'memory-dream.json'), localOnly: testing });
	// 待看 (articles/to-review.mjs): what each turn changed of the pages (its `changes` item), named by the conversation;
	// what was then put back (撤销), let go. Turns of 问问 and of the editor's AI are not listed, so not told here.
	const turnBegan = new Map();
	const changesSeen = new Set();
	const reviewed = (session, event) => {
		if (!toReview || event.type !== 'item' || event.item?.kind !== 'changes') return;
		const { item } = event;
		const by = { conversation: session.id, title: session.title || '', agent: session.agent?.name ?? '' };
		if (!changesSeen.has(item.id)) {
			changesSeen.add(item.id);
			for (const [slug, files] of filesByPage(item.files ?? [])) void toReview.touched(slug, { files, by, since: turnBegan.get(session.id) ?? null }).catch(() => {});
			return;
		}
		const undone = (item.undone ?? []).map((path) => ({ path, status: 'deleted' }));
		for (const [slug, files] of filesByPage(undone)) void toReview.undone(slug, files.map((file) => file.path)).catch(() => {});
	};
	const startupTiming = ownEnv('ACP_STARTUP_TIMING') === '1'
		? (event) => process.stderr.write(`[retainnote.acp.startup] ${JSON.stringify(event)}\n`)
		: null;
	const conversations = new AgentSessions({
		binFolder: resolve(projectRoot, 'node_modules', '.bin'),
		startupTiming,
		store: chats,
		checkpoints,
		workspaceCheckpoints: ownFolders,
		inProcess,
		tell: retainnoteTell,
		usage: aiUsage,
		// 改装: the leave an agent asks for the RetainNote MCP's own mods tools, given (the RetainNote asks the author itself
		// before a change, mods-capability.mjs), and for its tools that write notes (note-tools.mjs): asked once, not twice.
		leaveGiven: (_session, call, options, tool) => modsLeave(call, options, tool) ?? noteLeave(call, options, tool),
		mcpServersOf: (_session, agent) => {
			const { RETAINNOTE_URL: url, RETAINNOTE_NOTES_DIR: notes } = programEnv(null, null);
			if (!url || agent.mcpDisabled || !profileOf(agent).supportsMcpServers) return [];
			return [{
				name: 'retainnote', command: process.execPath, args: [resolve(projectRoot, 'bin/retainnote-mcp.mjs')],
				env: [
					{ name: 'RETAINNOTE_URL', value: url },
					{ name: 'RETAINNOTE_MCP_PANEL_READ_ONLY', value: '1' },
					...(testing ? [{ name: 'RETAINNOTE_BLOG_DIR', value: blogRoot }] : []),
					...(notes ? [{ name: 'RETAINNOTE_NOTES_DIR', value: notes }] : []),
					// Its delegation tools and those that write notes (each asked of the RetainNote first, note-tools.mjs): which conversation it is of, and the token that
					// says so (delegation-access.mjs), good only while that conversation is at a turn that may delegate.
					{ name: 'RETAINNOTE_CONVERSATION', value: _session.id },
					{ name: 'RETAINNOTE_DELEGATION_TOKEN', value: delegationAccess.tokenOf(_session.id) },
				],
			}];
		},
		afterTurn: (session, turn) => {
			turnEnded.set(session.id, Date.now());
			if (!automating.has(session.id) && !fromQQ.has(session.id)) {
				void checkNoteWrite(session, turn, checkpoints, articles).catch(error => warn('note check: ' + error.message));
			}
			const answerIds = turn.filter((item) => item.kind === 'message').map((item) => item.id);
			if (answerIds.length) void answerRendering.renderFor(session, answerIds).catch((error) => warn(`answer html: ${error instanceof Error ? error.message : error}`));
			void memorySuggest.afterTurn(session, turn);
			if (!automating.has(session.id) && !fromQQ.has(session.id)) void chatFiling.titleAfterTurn(session, turn);
		},
		// What the memory tells; the notices put in the conversation since it last spoke (the 助手's: assistant.mjs), told once.
		beforeTurn: async (session) => {
			turnBegan.set(session.id, Date.now());
			return { ...(await memory.beforeTurn(session)), ...notices.beforeTurn(session) };
		},
		// Which conversation an agent's program is of (tell_author's, `retainnote tell`'s, by default).
		envOf: (session) => retainnoteEnv({ CONVERSATION: session.id }),
		turnOver: (session) => {
			desktopTurns.delete(session);
			void memory.turnOver(session);
			notices.turnOver(session);
			settled.turnOver(session);
			// Spoken in again: an archived conversation is in use, so out of the archive (kept as whoever archived it).
			void chatLibrary
				.placed(session.id)
				.then((placed) => (placed.archived ? chatLibrary.place([session.id], { archived: false }, { by: placed.by === 'ai' ? 'ai' : 'you' }) : null))
				.catch(() => {});
		},
		queuedPromptStarted: (session, desktop) => markDesktopTurn(session, desktop),
		prepareQueuedPrompt: (session) => conversations.saveNow(session),
		changed: (session, event) => {
			shellAudit.observe(session, event);
			notices.changed(session, event);
			reviewed(session, event);
		},
	});
	// 要点: what a conversation came to, made by the cheap model once it settles (chat-digest.mjs); the browser tests'
	// asks only a stand-in on this machine.
	const chatDigest = new ChatDigest({ settingsFile, library: chatLibrary, conversations, localOnly: testing });
	settled.on((session) => chatDigest.settled(session));
	// 回答折叠 by the cheap model, asked as the author reads an answer folded (answer-folds.mjs); the browser tests' asks
	// only a stand-in on this machine.
	const answerFolds = new AnswerFolds({ settingsFile, chatsRoot: chatsRootOf(blogRoot), conversations, localOnly: testing });
	// 对话整理: settled conversations titled and filed by the cheap model, old ones archived each day (chat-filing.mjs).
	// The browser tests' asks only a stand-in on this machine, and archives nothing on its own.
	const chatFiling = new ChatFiling({
		settingsFile,
		file: resolve(chatsRootOf(blogRoot), 'chat-filing.json'),
		library: chatLibrary,
		conversations,
		articleTitle,
		localOnly: testing,
	});
	settled.on((session) => chatFiling.settled(session));
	// How the AI panel's conversations are begun and gone on with: by its routes, and by the scheduled tasks.
	const panel = panelConversations({ blogRoot, conversations, agentSettings, aiServices, deepseekAccount, opencode, drive, programEnv });
	const groupChats = new GroupChatManager({ sessions: conversations, resolveAgent: panel.agentOf, startAgent: (agent) => panel.startOf(agent, { shellSandbox: true }), cwd: () => createChatWorkspace(blogRoot) });
	// What goes on on its own (a turn cut off by a restart, one a usage limit stopped, once it resets) speaks to the
	// conversation as the panel does: its agent started again if it is asleep.
	conversations.awake = (id) => panel.awake(id);
	const delegationAccess = new DelegationAccess();
	const delegations = new DelegationManager({
		sessions: conversations,
		startupTiming,
		store: new DelegationStore(resolve(chatsRootOf(blogRoot), 'delegations.json')),
		startAgent: async (agent, options) => ({ ...(await panel.startOf(agent, options)), cwd: blogRoot }),
		wakeSession: (id, options) => panel.awake(id, options),
		canHandoff: async (parent) => !fromQQ.has(parent.id) && !automating.has(parent.id)
			&& !(await chatLibrary.placed(parent.id))?.archived
			&& (await agentSettings.config(panel.used)).listed.some((agent) => agent.id === parent.agent.id),
		resolveContextRefs: resolveDelegationContextRefs,
		// An AI that is paid by use (a service's API key: Claude Code's, pi's), delegated to by an AI: the author asked first.
		askFirst: async (agent) => {
			const { models } = await panel.serviceOf(agent).catch(() => ({ models: null }));
			return Boolean(models) && models.id !== ACCOUNT_PROVIDER && models.id !== 'claude-account';
		},
		// All the 子 AI given in a turn over: a line in the parent conversation (once it is not at work), to their card.
		allDone: (parentId, turn, records) => void delegationsOver(parentId, turn, records).catch(() => {}),
	});
	async function delegationsOver(parentId, turn, records) {
		const session = await conversations.find(parentId);
		const done = records.filter((record) => record.status === 'completed').length;
		const item = {
			kind: 'notice',
			id: `delegations-${turn ?? parentId}`,
			severity: 'info',
			title: done === records.length ? t('{count} 个子 AI 都做完了', { count: records.length }) : t('{count} 个子 AI 都结束了（{done} 个做完）', { count: records.length, done }),
			description: '',
			delegations: { turn: turn ?? '', ids: records.map((record) => record.id) },
		};
		const put = () => (session.item(item.id) ? session.putItem(item) : session.addItem(item));
		if (session.state !== 'running' && session.state !== 'starting') return put();
		// At work (its answer streaming): put after it, not in the middle of it.
		const stop = session.subscribe((event) => {
			if (event.type !== 'session' || session.state === 'running' || session.state === 'starting') return;
			queueMicrotask(() => stop());
			put();
		});
	}
	delegationManager = delegations;
	/**
	 * Whether `session`'s turn now may delegate: one the author began at the desktop (not from QQ, not a scheduled
	 * task's), or a 子 AI at its task (its task given in such a turn: the author's own, or an AI's that could).
	 */
	async function canDelegate(session) {
		if (desktopTurns.has(session) && !fromQQ.has(session.id) && !automating.has(session.id)) return true;
		const task = (await delegations.store.list()).find((record) => record.childConversationId === session.id && !TERMINAL.has(record.status));
		return Boolean(task) && !TERMINAL.has(task.status);
	}
	/** The AIs that can be delegated to (those of the panel), each with what it is good at, whether paid by use. */
	async function delegationCatalog() {
		const { listed } = await agentSettings.config(panel.used);
		return Promise.all(listed.map(async (agent) => ({
			id: agent.id,
			name: agent.name,
			strength: STRENGTHS[agent.id] ?? (typeof agent.description === 'string' && agent.description.trim() ? agent.description.trim().split(/(?<=[。.!?！？])\s*/u)[0].slice(0, 120) : '接入的 ACP Agent'), // i18n-ignore: for the AI
			paid: await delegations.askFirst(agent).catch(() => false),
			canDelegate: agent.id === 'pi' || profileOf(agent).supportsMcpServers,
		})));
	}
	/**
	 * The delegation tools of `session` (delegation-tools.mjs), the same for pi (in this process) and for the AIs that
	 * have them by the RetainNote MCP (routes/conversations.mjs's /agent-delegation/*). `readOnly`: it only reads.
	 */
	async function delegationToolsFor(session, { readOnly = false } = {}) {
		return createDelegationTools({
			manager: delegations,
			parentSession: session,
			resolveAgent: async (agentId) => (await agentSettings.config(panel.used)).listed.find((agent) => agent.id === agentId) ?? null,
			canDelegate,
			agents: await delegationCatalog(),
			readOnly: readOnly || session.readOnly === true,
		});
	}
	/** When each conversation set its own timers (set_timer: at most so many a day), as long as this server runs. */
	const timerSets = new Map();
	/**
	 * The timer tools of `session` (timer-tools.mjs: set_timer, watch_page, list_timers, cancel_timer), its own reminders kept as
	 * 定时任务; none set by a conversation that only reads, nor by a 子 AI (its conversation is its task's).
	 */
	function timerToolsFor(session, { readOnly = false } = {}) {
		return createTimerTools({
			automations,
			session,
			readOnly: readOnly || session.readOnly === true,
			sets: timerSets,
			pageOf: async (slug) => {
				try {
					return (await articleTitle(slug)) || slug;
				} catch {
					return null;
				}
			},
			mayNot: async (asking) => ((await delegations.store.list()).some((record) => record.childConversationId === asking.id) ? t('委派出去的子任务不能设定时：让派你来的 AI 设') : null),
		});
	}
	/** When each conversation's last turn ended: what it wrote then may be told by the blog watcher a moment after. */
	const turnEnded = new Map();
	/**
	 * Pages changed (the blog watcher's): told the watches of them (watch_page), but not those of a conversation at a
	 * turn, or just done with one (its own writes).
	 */
	const pagesChanged = (changes, pages) =>
		automations.noted(changes, {
			pages,
			busy: (id) => {
				let state = null;
				try {
					state = conversations.get(id).state;
				} catch {
					// Not loaded now: not at a turn.
				}
				return state === 'running' || state === 'starting' || Date.now() - (turnEnded.get(id) ?? 0) < WATCH_OWN_WRITES;
			},
		});
	/** What a conversation's AI has beyond the notes' operations: its delegation tools and its timers (pi's here, the others' by the MCP). */
	async function conversationToolsFor(session, options = {}) {
		return [...(await delegationToolsFor(session, options)), ...timerToolsFor(session, options)];
	}
	// 定时任务: kept beside the conversations they go on in (chats/automations.json: the author's, out of the
	// public repository's git, as chats/ is), not in .retainnote-cache (the code's, thrown away with it). Looked for
	// once the server listens; the browser tests' only with their stand-in AIs, never a real one.
	// A run that found something, or failed, told the author where they are (the notices').
	const automations = new Automations({
		file: resolve(chatsRootOf(blogRoot), 'automations.json'),
		dispatch: agentDispatch({ panel, conversations, running: automating }),
		ended: (task, run, outcome) => notices.automationEnded(task, run, outcome),
	});
	// The notices' part that needs the conversations (the 助手, QQ, Telegram, 每天简报, 论文推荐: notify/assemble.mjs).
	const connected = notices.connect({ conversations, panel, agentSettings, chatLibrary, memory, automations });
	capabilities.register(conversationFilesCapability({ delivery: { files, ...connected.delivery } }));

	const said = (error) => (error instanceof Error ? error.message : String(error));
	const onPageStarted = () => {
		if (stopped || initialCheckpointTaken || initialCheckpoint !== null) return;
		initialCheckpoint = setTimeout(() => {
			initialCheckpoint = null;
			initialCheckpointTaken = true;
			void checkpoints.take().catch(() => {});
		}, 5000);
		initialCheckpoint.unref();
	};
	return {
		/** What the routes are given (routes/index.mjs). */
		parts: { aiUsage, answerRendering, conversations, delegations, delegationAccess, delegationToolsFor: conversationToolsFor, groupChats, aiServices, deepseekAccount, opencode, acpCatalog, opencodeCredentials, panel, automations, ...connected.parts, memory, memoryDream, chatLibrary, chatFiling, chatDigest, answerFolds, settled, memorySuggest, markDesktopTurn, isDesktopTurn: (session) => desktopTurns.has(session) && !fromQQ.has(session.id) && !automating.has(session.id), undoCapabilitySetting: settingsCapability.undo, hasCapabilitySettingUndo: settingsCapability.hasUndo, onPageStarted },
		/** What runs on its own, begun once the server listens. */
		start() {
			if (!isolated) opencode.preload(async () => (await agentSettings.config()).on.includes(OPENCODE));
			if (!testing) memoryDream.start();
			if (!testing) chatFiling.start();
			connected.start();
			if (!testing || ownEnv('TERMINAL_AGENT_DIR')) void automations.start().catch((error) => warn(said(error)));
			// Back after going away: the turns it cut off gone on with (unless turned off in 设置 › AI; not an archived
			// conversation's), and those a usage limit stopped waited on. Not in the browser tests, whose chats are made up.
			if (!testing) {
				void agentSettings
					.goOnAfterRestart()
					.then(async (restart) => {
						const children = new Set((await delegations.store.list()).map((record) => record.childConversationId).filter(Boolean));
						await conversations.goOnAfterRestart({ restart, skip: async (id) => children.has(id) || (await chatLibrary.placed(id).catch(() => null))?.archived === true });
						await delegations.recover();
					})
					.catch((error) => warn(`restart: ${said(error)}`));
			}
		},
		/** Whether the author lets a capability be used: the registry (the main side's) asks this. */
		approveCapability,
		/** Tells the author something (a plugin's notice: plugins/job's calculation over), as the RetainNote's notices do. */
		notify: (notice) => notices.notifier.send(notice),
		/**
		 * A conversation as the main side's routes see it (改装's 撤销): its handle (conversation-handle.mjs). Not one
		 * going on: 404.
		 * @param {string} id
		 */
		conversation: (id) => conversationHandle(conversations.get(id)),
		/**
		 * A conversation's turn, for what the main side does in it at its AI's asking (the RetainNote MCP's mods_* tools),
		 * the conversation named with its token: null when the token is not its own. `atDesk`: at work in a turn the
		 * author began here; `askAuthor`: its 允许/拒绝 card.
		 * @param {string} id
		 * @param {string} token
		 */
		turnOf(id, token) {
			if (!delegationAccess.verify(id, token)) return null;
			const session = conversations.get(id);
			return {
				conversation: conversationHandle(session),
				atDesk: () => session.state === 'running' && desktopTurns.has(session) && !fromQQ.has(id) && !automating.has(id),
				askAuthor: (asked, signal) => session.askAuthor(asked, signal),
			};
		},
		/**
		 * What the AI side tells the page among the main side's events (routes/events.mjs's /events): each `(data, name)`.
		 * A follower is told `conversation-list` as it begins (the list may have changed while it was away): each one,
		 * once these are passed on from another process too.
		 */
		events: {
			/** @param {(data: object, name: string) => void} listener */
			subscribe(listener) {
				const stops = [
					// A conversation's 要点 begun or made (chat-digest.mjs): `{ id }`.
					chatDigest.subscribe((id) => listener({ id }, 'chat-digest')),
					// The conversations' folders changed (chat-library.mjs): the sidebar lists them anew.
					chatLibrary.subscribe(() => listener({}, 'chat-library')),
					conversations.subscribeList(() => listener({}, 'conversation-list')),
					// 消息 (notify/notice-inbox.mjs): one added (`{"type":"added","item":{…},"unread":3}`) or read.
					notices.inbox.subscribe((event) => listener(event, 'notice')),
				];
				return () => stops.forEach((stop) => stop());
			},
		},
		/** The first AI turn takes its own snapshot; warm the checkpoint repository after the page is visible. */
		onPageStarted,
		/** Pages changed on disk (the blog watcher's `[{ slug, paths }]`; `pages`: the pages with their parents): the AIs' watches told. */
		pagesChanged,
		/** All of it stopped, the conversations closed (an AI left alone would go on writing). */
		stop() {
			stopped = true;
			opencode.stop();
			clearTimeout(initialCheckpoint);
			initialCheckpoint = null;
			automations.stop();
			memoryDream.stop();
			connected.stop();
			settled.stop();
			delegations.close();
			groupChats.closeAll();
			chatFiling.stop();
			conversations.closeAll();
			void panel.close().catch((error) => warn(`chat workspace cleanup: ${said(error)}`));
		},
	};
}

/**
 * What tells the author of the AI's conversations (made by notify/assemble.mjs; the AI knows only this shape).
 * @typedef {object} Notices
 * @property {{ send(notice: object): Promise<unknown>, settings(): Promise<any>, set(...args: any[]): Promise<any>, stop(): void }} notifier
 *   what is sent to the author where they are (设置 › 连接's kinds, read and changed by the settings capability)
 * @property {{ add(notice: object, where?: string): unknown, subscribe(listener: (event: object) => void): () => void }} inbox 消息
 * @property {(session: any) => Record<string, unknown>} beforeTurn what to tell the conversation with its next turn
 * @property {(session: any) => void} turnOver
 * @property {(session: any, event: any) => void} changed
 * @property {(task: any, run: any, outcome: any) => void} automationEnded a 定时任务's run ended
 * @property {(ai: { conversations: AgentSessions, panel: any, agentSettings: any, chatLibrary: any, memory: any, automations: any }) => {
 *   parts: Record<string, unknown>, delivery: Record<string, unknown>, start(): void, stop(): void,
 * }} connect the part that needs the conversations, made once they are: its parts given to the routes
 */

/**
 * What the AI uses of the rest of the RetainNote (the main side; one process now, two later: docs/plans/agent-process.md).
 * Only this: what the AI needs of the main side goes through here, so that it can be asked across processes.
 * @typedef {object} MainSide
 * @property {import('../capabilities/registry.mjs').CapabilityRegistry} capabilities the registry: the AI's own capabilities
 *   registered into it; whether one may be used, asked of the AI (`approveCapability`)
 * @property {(slug: string | null, driveRoot: string | null) => Record<string, string>} programEnv the environment of a
 *   program run for an AI (the RetainNote's address, the notes, the page open)
 * @property {{ list(): Promise<any[]>, read(slug: string): Promise<any>, readMacros(slug: string): Promise<any> }} articles
 *   the pages, read only
 * @property {(slug: string) => string} [articleFolder] where a page's files are
 * @property {{ list(): Promise<any[]> }} [repositories] 代码仓库, read only
 * @property {{ touched(slug: string, change: object): Promise<unknown>, undone(slug: string, paths: string[]): Promise<unknown> } | null} [toReview]
 *   待看: the pages a turn changed, and those it put back
 * @property {import('../drive/drive.mjs').Drive} drive 资料库 (to be made by the AI's process itself, of the same settings, once it has one)
 */
