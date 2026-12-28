import { readdirSync, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { projectRoot } from '../project-root.mjs';
import { agent as acpAgent, ndJsonStream, PROTOCOL_VERSION, RequestError } from '@agentclientprotocol/sdk';
import { createAgentSession, createBashToolDefinition, DefaultResourceLoader, getAgentDir, ModelRuntime, SessionManager, SettingsManager } from '@earendil-works/pi-coding-agent';

import { saidWhole } from '../../ops/error-detail.mjs';
import { OPERATIONS } from '../../ops/operations.mjs';
import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';
import { findService, PI_MODEL_ENV, PI_SERVICE_ENV, piProviderOf } from './ai-services.mjs';
import { articleGuard } from './article-guard.mjs';
import { capabilityTools } from './capability-tools.mjs';
import { toolTextResult } from './tool-result-policy.mjs';
import { sandboxedBash } from './bash-sandbox.mjs';
import { protectedFileCall } from './protected-files.mjs';
import { fileWorkspace } from '@blog/agents/attachments.mjs';
import { contextTokens, tooLong, USABLE_CONTEXT, withinBudget } from '@blog/agents/context-budget.mjs';
import { plainTextAfterCalls } from '@blog/agents/pi-messages.mjs';
import { READ_ONLY_ENV } from '@blog/agents/inline-ai.mjs';
import { riskOf } from '@blog/agents/risky-commands.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * pi run in the RetainNote's own process, as an ACP agent: what pi-acp does with a pi of its own for each conversation
 * (two processes, about 100 MB each), done here with pi's SDK, so a conversation with pi starts no process at all
 * (its shell commands still do, as they run). The RetainNote speaks to it as to any adapter (@blog/agents/agent-sessions.mjs), over a
 * pair of streams in memory.
 *
 * pi's sessions are kept where pi keeps them (~/.pi/agent/sessions, or PI_CODING_AGENT_DIR's), so a conversation
 * goes on with one begun by pi-acp or pi itself. A conversation on a service of 设置 › AI › 服务 (ai-services.mjs: its id
 * in RETAINNOTE_PI_SERVICE) has it registered as a provider of pi's (its address, key, API, models), read from the
 * settings here (`services`), never put in an environment; it begins on the model RETAINNOTE_PI_MODEL names. On pi's own
 * setting, pi is as ~/.pi has it. The shell commands it runs get the environment the RetainNote gives its AIs
 * (`retainnote` on PATH, the drive).
 *
 * In the RetainNote's process, pi gets more than an adapter can give it:
 * - the RetainNote's operations (ops/operations.mjs: read, search, make, move, publish pages…) as tools of its own, done
 *   here, not through the `retainnote` command; and show_picture, a picture put in the conversation for the author;
 * - where the author is (the article open, the lines selected: `_meta.retainnoteContext` of a prompt) in its system
 *   prompt for that run, not in what the author said (so it is not carried on, turn after turn);
 * - words of the author's while it works (`_retainnote/steer`), taken once its step is done;
 * - a turn gone wrong or stopped, gone on with where it was (`_retainnote/again`), nothing said again;
 * - the conversation gone back to before something the author said (`_retainnote/rewind`), along pi's session tree;
 * - how much of its context is used, after each turn.
 * - its thinking, shown in the panel, asked for in Chinese as its words are (THINK_IN_CHINESE, in every run).
 */

/**
 * Said in its system prompt each run: the RetainNote's operations are its own tools. blog/AGENTS.md (read by Claude Code,
 * Codex and pi alike) names them as the `retainnote` command (`retainnote`, in older notes); once its context was compacted
 * (the calls it had made gone into a summary), pi ran `retainnote check-page` in its shell instead of check_page, and kept on (11-21).
 */
const RETAINNOTE_TOOLS_SAID = `RetainNote 的页面操作你都有现成的工具，直接调用：${[...OPERATIONS.map((operation) => operation.name), 'show_picture'].join('、')}。AGENTS.md 和技能里写的 \`retainnote 某某-某某\` 命令就是这些工具（连字符换成下划线，参数同名），那是给没有这些工具的 AI 用的；你不要在 bash 里跑 retainnote 命令。不熟悉的块先用 block_guide 查写法，不要翻 RetainNote 的源码或安装目录。`; // i18n-ignore: prompt

/** Said in its system prompt each run: models think in English unless asked, and the author reads its thinking. */
const THINK_IN_CHINESE = '你的思考过程（thinking / reasoning）也一律用简体中文写，和回答一样；代码、命令、文件名、公式照原样。'; // i18n-ignore: prompt

/**
 * The subagents there are (pi's subagent extension: `<pi's folder>/agents/*.md`, each its name and what it is for), as
 * said to pi: its tool names none, and pi guessed one there is not (general-purpose, Claude Code's). Empty: none.
 */
export function subagentsSaid(agentDir) {
	let names = [];
	try {
		names = readdirSync(join(agentDir, 'agents')).filter((file) => file.endsWith('.md'));
	} catch {
		return '';
	}
	const agents = names.flatMap((file) => {
		const head = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(readFileSync(join(agentDir, 'agents', file), 'utf8'))?.[1] ?? '';
		const name = /^name:\s*(.+)$/mu.exec(head)?.[1]?.trim();
		const about = /^description:\s*(.+)$/mu.exec(head)?.[1]?.trim();
		return name ? [about ? `${name}（${about}）` : name] : [];
	});
	return agents.length ? `subagent 工具能用的 agent 只有这些：${agents.join('、')}。不要用别的名字（比如 general-purpose）。` : ''; // i18n-ignore: prompt
}

/** The reasoning levels, as the options show them. */
const thinkingNames = () => ({ off: t('不思考'), minimal: t('最少'), low: t('少'), medium: t('中'), high: t('多'), xhigh: t('很多'), max: t('最多') });
/** What each of pi's tools does, as ACP says it; the RetainNote's operations too. */
const KINDS = {
	read: 'read', ls: 'read', write: 'edit', edit: 'edit', bash: 'execute', grep: 'search', find: 'search',
	list_pages: 'read', page_tree: 'read', read_page: 'read', list_templates: 'read', list_trash: 'read', list_history: 'read', read_history: 'read', git_status: 'read', check_page: 'read', preview_page: 'read', block_guide: 'read', check_widgets: 'read', list_apps: 'read', app_status: 'read', list_repos: 'read', show_picture: 'read', read_database: 'read',
	search_pages: 'search', search_passages: 'search', semantic_search: 'search', backlinks: 'search', search_drive: 'search', web_search: 'search', web_fetch: 'fetch',
	read_conversation: 'read', tell_author: 'other',
	list_files: 'read', search_files: 'search', read_page_file: 'read', page_changes: 'read', list_pending_review: 'read', add_file: 'edit',
	create_page: 'edit', clip_url: 'edit', add_repo: 'edit', create_repo: 'edit', remove_repo: 'edit', edit_page: 'edit', edit_blocks: 'edit', move_blocks: 'edit', set_cell: 'edit', update_page: 'edit', create_database: 'edit', set_row_props: 'edit', edit_database: 'edit', move_page: 'edit', rename_page: 'edit', duplicate_page: 'edit', split_page: 'edit', merge_page: 'edit', restore_page: 'edit', restore_history: 'edit',
};
/** The kinds of tool a session that only reads may use. */
const LOOKING = new Set(['read', 'search', 'fetch']);
/** The RetainNote's operations, as the panel names them. */
const operationNames = () => ({
	list_pages: t('列出页面'), page_tree: t('看页面树'), read_page: t('读页面'), list_templates: t('列出页面模板'), search_pages: t('搜页面'), search_passages: t('按词找段落'), semantic_search: t('按意思搜'), backlinks: t('看反向链接'), create_page: t('新建页面'),
	edit_page: t('改页面'), edit_blocks: t('改页面'), move_blocks: t('改页面'), set_cell: t('改表格'), update_page: t('改页面'), move_page: t('移动页面'), rename_page: t('改页面的文件夹名'), duplicate_page: t('复制页面'), split_page: t('拆出子页面'), merge_page: t('并入上级页面'), delete_page: t('删页面'),
	list_trash: t('看回收站'), restore_page: t('恢复页面'), check_page: t('检查页面'), preview_page: t('看页面怎么显示'), block_guide: t('查块的写法'), check_widgets: t('运行交互模块看看'), list_apps: t('列出小程序'), app_status: t('看小程序的状态'), list_repos: t('列出代码仓库'), add_repo: t('添加代码仓库'), create_repo: t('新建代码仓库'), remove_repo: t('从代码仓库移除'), publish_page: t('发布页面'), unpublish_page: t('取消发布'), commit_page: t('提交页面'),
	git_status: t('看 git 状态'), list_history: t('看历史版本'), read_history: t('读历史版本'), restore_history: t('恢复历史版本'), search_drive: t('搜资料库'), show_picture: t('给作者看图'),
	clip_url: t('剪藏网页'), create_database: t('新建数据库'), read_database: t('读数据库'), set_row_props: t('改数据库的值'), edit_database: t('改数据库'), web_fetch: t('读网页'), web_search: t('搜网页'), read_conversation: t('读对话'), tell_author: t('告诉作者'),
	list_files: t('列出附件'), search_files: t('搜附件内容'), read_page_file: t('读附件'), add_file: t('放附件'), page_changes: t('看改了什么'),
});
/**
 * The RetainNote's operations as pi's tools, on the project `cwd` (blog/) is in; and show_picture. `env`: its
 * conversation's (which it is, the RetainNote's address: tell_author's defaults).
 */
function retainnoteTools(cwd, env = {}) {
	const root = env.RETAINNOTE_NOTES_DIR || (basename(cwd) === 'blog' ? dirname(cwd) : cwd);
	let ops = null;
	const names = operationNames();
	const operations = OPERATIONS.map((operation) => ({
		name: operation.name,
		label: names[operation.name] ?? operation.name,
		description: `${operation.description}（RetainNote 的操作，直接用这个工具，不用通过 retainnote 命令）`, // i18n-ignore: for the AI
		parameters: operation.input,
		async execute(_id, params) {
			ops ??= createRetainNoteOps({ root, conversation: env.RETAINNOTE_CONVERSATION || null, url: env.RETAINNOTE_URL || null });
			const result = await saidWhole(() => operation.run(ops, params ?? {}));
			const text = typeof result === 'string' ? result : JSON.stringify(result ?? null, null, 2);
			return toolTextResult(text); // i18n-ignore: for the AI
		},
	}));
	const picture = {
		name: 'show_picture',
		label: names.show_picture,
		description: '把本机的一张图片（png、jpg、gif、webp、svg）显示在和作者的对话里。画了图、要作者看的时候用它；用 read 读图只有你自己看得到，作者看不到。', // i18n-ignore: for the AI
		parameters: { type: 'object', properties: { path: { type: 'string', description: '图片的路径：绝对路径，或相对当前目录' }, caption: { type: 'string', description: '图的说明，一句话' } }, required: ['path'] }, // i18n-ignore: for the AI
		async execute(_id, params) {
			const path = isAbsolute(params.path) ? params.path : resolve(cwd, params.path);
			if (!(await stat(path).catch(() => null))?.isFile()) throw new Error(t('没有这张图：{path}', { path }));
			return { content: [{ type: 'text', text: '已经显示给作者了。' }], details: { path, caption: params.caption ?? '' } }; // i18n-ignore: for the AI
		},
	};
	return [...operations, picture];
}

/** Told a model that takes no pictures. */
const NO_PICTURES = '你现在用的模型看不了图片：用 read 读图片拿不到内容，不要猜图里有什么。要给作者看图，用 show_picture；要你看图，就请作者换一个能看图的模型。'; // i18n-ignore: for the AI

/** Before what is said after a turn the author stopped (as Claude Code marks one). */
const INTERRUPTED = '[用户中断了上一个请求，不要再继续它；只回答下面这句]'; // i18n-ignore: for the AI

/** Told the model when a turn that failed or was stopped is gone on with (重试, 继续): its broken answer is left out. */
const AGAIN = '[上一次回答中途出错或被停下了，没有完成。请从中断的地方接着完成用户上面的请求；已经做完的步骤不用重做。]'; // i18n-ignore: for the AI

/**
 * A run of pi's stopped, and kept stopped until pi is idle: one asked to stop before its first request may begin all
 * the same, and go on (seen with a long answer stopped in its first seconds).
 */
async function stopped(session) {
	for (let tries = 0; tries < 5 && !session.isIdle; tries += 1) {
		await session.abort().catch(() => {});
		if (!session.isIdle) await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

/**
 * A turn of pi's, `run`, followed to its end: stopped by the author, cancelled; its service refusing it (a key not
 * right, a model not to be had), said, as an adapter's error is.
 */
async function turn(entry, run) {
	entry.turning = true;
	entry.spent = null;
	try {
		await compactedIfOver(entry.session);
		await run();
	} catch (error) {
		if (!entry.cancelled) throw said(error instanceof Error ? error.message : String(error));
	} finally {
		entry.turning = false;
	}
	if (entry.cancelled) return { stopReason: 'cancelled', ...spentSaid(entry.spent) };
	const last = entry.session.messages.at(-1);
	if (last?.role === 'assistant' && last.stopReason === 'error') throw said(last.errorMessage || t('pi 的模型没能回答'));
	return { stopReason: 'end_turn', ...spentSaid(entry.spent) };
}

/**
 * What one of pi's answers used (its message's `usage`, as its service said it; the cost pi reckons from its model's
 * prices), added to what the turn has used so far (its compaction's summary, its subagents' own runs not among them).
 */
function spentOn(spent, message) {
	const usage = message?.usage;
	if (message?.role !== 'assistant' || !usage) return spent;
	const sum = spent ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, model: '' };
	const count = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
	return {
		input: sum.input + count(usage.input),
		output: sum.output + count(usage.output),
		cacheRead: sum.cacheRead + count(usage.cacheRead),
		cacheReported: spent?.cacheReported !== false && Number.isFinite(usage.input) && usage.input >= 0 && Number.isFinite(usage.cacheRead) && usage.cacheRead >= 0,
		cacheWrite: sum.cacheWrite + count(usage.cacheWrite),
		cost: sum.cost + count(usage.cost?.total),
		model: message.provider && message.model ? `${message.provider}/${message.model}` : sum.model,
	};
}

/**
 * What a turn used, as ACP says it with the answer (`usage`), and in `_meta.retainnote` the model and what pi reckons it
 * cost (none: a model without prices, not said as free); nothing for a turn of which nothing was said.
 */
function spentSaid(spent) {
	if (!spent) return {};
	return {
		usage: { inputTokens: spent.input, outputTokens: spent.output, cachedReadTokens: spent.cacheRead, cachedWriteTokens: spent.cacheWrite, totalTokens: spent.input + spent.output + spent.cacheRead + spent.cacheWrite },
		_meta: { retainnote: { ...(spent.cacheReported ? {} : { cacheReported: false }), ...(spent.model ? { model: spent.model } : {}), ...(spent.cost > 0 ? { cost: { amount: spent.cost, currency: 'USD' } } : {}) } },
	};
}

/**
 * pi in this process: the stream to speak to it over, and how to stop it (its sessions let go). `trial`: the AI on trial
 * (ai/trial/trial-child.mjs): `refuse(event)` asked before each tool runs (its words: why not; null: it may), `watch(event)`
 * told each of pi's own events.
 */
export function piInProcess(env, { capabilities, capabilityContext, bashSandbox, extraTools = [], services = null, trial = null } = {}) {
	const toAgent = new TransformStream();
	const toClient = new TransformStream();
	const stop = servePi(ndJsonStream(toClient.writable, toAgent.readable), env, capabilities, capabilityContext, bashSandbox, extraTools, services, trial);
	return { stream: ndJsonStream(toAgent.writable, toClient.readable), stop };
}

/** The program pi's extensions start pi again with (its subagent extension: `process.argv[1]`): pi, as this one is. */
const PI_CHILD = join(projectRoot, 'src', 'retainnote', 'server', 'ai', 'pi-child.mjs');

/**
 * What pi started again by pi's extensions is (pi-child.mjs), not the RetainNote: its subagent extension runs
 * `process.argv[1]`, taken for pi's program, which in this process is the RetainNote's server (serve.mjs: each subagent
 * started a second RetainNote). Read only by that extension after the server started (serve.mjs and client-build.mjs read
 * it as they load). The environment of the RetainNote's AIs handed over with it, the keys left out (pi-child.mjs reads them
 * from the settings, not from an environment every program the RetainNote starts would see).
 */
export function childPi(env) {
	process.argv[1] = PI_CHILD;
	// Nor whether a session only reads: its own (servePi's), not handed to pi started again for another.
	const keys = new Set([READ_ONLY_ENV]);
	process.env.RETAINNOTE_PI_CHILD_ENV = JSON.stringify(Object.fromEntries(Object.entries(env).filter(([name, value]) => !keys.has(name) && typeof value === 'string' && process.env[name] !== value)));
}

/**
 * `session` compacted before it is spoken to, if what its service last said it used is past where pi compacts and pi's
 * own count (by characters, after a failure left out) is not: pi would not, and send it all again (@blog/agents/context-budget.mjs).
 * Failing, said in the conversation (compaction_end) and gone on with.
 */
async function compactedIfOver(session) {
	const estimate = session.getContextUsage()?.tokens;
	const model = session.model;
	if (estimate == null || !model) return;
	const { enabled, reserveTokens } = session.settingsManager.getCompactionSettings(model);
	const over = (tokens) => tokens > model.contextWindow - reserveTokens;
	if (enabled && !over(estimate) && over(contextTokens(estimate, session.sessionManager.getBranch()))) await session.compact().catch(() => {});
}

/** Serves pi's sessions as ACP on `stream`; returns how to stop. */
function servePi(stream, env, capabilities, capabilityContext, bashSandbox, extraTools = [], services = null, trial = null) {
	childPi({ ...env, ...(bashSandbox ? { RETAINNOTE_PI_BASH_POLICY: JSON.stringify(bashSandbox) } : {}) });
	const readOnly = env[READ_ONLY_ENV] === '1';
	const agentDir = env.PI_CODING_AGENT_DIR || undefined;
	const sessionDir = agentDir ? join(agentDir, 'sessions') : undefined;
	/** @type {Promise<ModelRuntime> | null} */
	let runtime = null;
	const models = () => {
		runtime ??= (async () => {
			const made = await ModelRuntime.create(agentDir ? { authPath: join(agentDir, 'auth.json'), modelsPath: join(agentDir, 'models.json') } : {});
			// The service of 设置 › AI › 服务 the conversation is on: a provider of pi's, what pi's catalog knows of its
			// models taken in (their windows, prices, thinking).
			const chosen = env[PI_SERVICE_ENV];
			if (chosen && services) {
				const service = findService((await services.kept()).services, chosen, 'pi');
				if (!service) throw said(t('这个对话用的服务已经删掉了：在模型菜单里换一个'));
				const catalog = {};
				for (const model of made.getModels()) (catalog[model.provider] ??= {})[model.id] = model;
				const provider = piProviderOf(service, catalog, await services.modelMetadataFor(service, 'pi'));
				if (!provider) throw said(t('「{name}」没有 pi 能用的接口：在模型菜单里换一个', { name: service.name }));
				made.registerProvider(service.id, provider);
			}
			return made;
		})();
		return runtime;
	};
	/** @type {Map<string, { session: import('@earendil-works/pi-coding-agent').AgentSession, cwd: string, stop: () => void, cancelled: boolean }>} */
	const sessions = new Map();

	/**
	 * A session of pi's (new, or one kept) with the RetainNote's shell and operations, where the author is in its system
	 * prompt; followed: what it does sent as ACP updates.
	 */
	async function open(cwd, manager, client) {
		const modelRuntime = await models();
		// The shell tool as pi's own, its commands given the RetainNote's environment.
		const bash = createBashToolDefinition(cwd, {
			spawnHook: (context) => ({ ...context, env: { ...context.env, ...env } }),
			...(bashSandbox && { operations: sandboxedBash({
				...bashSandbox, agentDir: agentDir ?? getAgentDir(),
				workspace: async () => {
					const page = (await capabilityContext?.())?.session?.page;
					return page ? fileWorkspace(page) : null;
				},
			}) }),
		});
		/** Where the author is, for the next run (its prompt's `_meta.retainnoteContext`). */
		const where = { context: '' };
		/** Its session's id, once it has one (asked of the author with it). */
		const opened = { sessionId: '' };
		const requestOnce = async (toolCall, signal) => {
			const answer = await client.request(
				'session/request_permission',
				{
					sessionId: opened.sessionId,
					toolCall: { ...toolCall, status: 'pending' },
					options: [
						{ optionId: 'allow', name: t('允许这一次'), kind: 'allow_once' },
						{ optionId: 'reject', name: t('不要'), kind: 'reject_once' },
					],
				},
				{ signal },
			).catch(() => null);
			return answer?.outcome?.outcome === 'selected' && answer.outcome.optionId === 'allow';
		};
		const capability = capabilities && capabilityTools(capabilities, {
			context: capabilityContext,
			readOnly,
			requestApproval: (toolCallId, { title, kind = 'other' }, signal) => requestOnce({ toolCallId, title, kind, _meta: { retainnoteDesktopApproval: true } }, signal),
		});
		const resourceLoader = new DefaultResourceLoader({
			cwd,
			// pi's own folder, as pi would take it, unless another is named.
			agentDir: agentDir ?? getAgentDir(),
			extensionFactories: [
				(pi) => {
					pi.on('before_agent_start', async (event) => {
						const options = event.systemPromptOptions;
						options.appendSystemPrompt = [options.appendSystemPrompt, THINK_IN_CHINESE, RETAINNOTE_TOOLS_SAID, await capability?.prompt(), subagentsSaid(agentDir ?? getAgentDir()), where.context].filter(Boolean).join('\n\n');
					});
					// pi asks no one before it runs a command: what may not be done refused, what loses work or stops the
					// RetainNote asked of the author first, as an adapter asks (the panel's 允许/拒绝).
					// What a service refuses in what pi sends, mended each time (@blog/agents/pi-messages.mjs): text after a tool call, plain.
					pi.on('context', (event) => {
						const messages = plainTextAfterCalls(event.messages);
						return messages === event.messages ? undefined : { messages };
					});
					// A failure with the context large, not known to pi for an overflow (a 400, a timeout): told it as one, so pi
					// compacts and tries again once, not the same request three times (context-budget.mjs).
					pi.on('message_end', (event, context) => {
						const message = tooLong(event.message, contextTokens(context.getContextUsage()?.tokens, context.sessionManager.getBranch()));
						return message ? { message } : undefined;
					});
					// An article's text edited as any file, but not its properties, not written over (article-guard.mjs).
					const articles = bashSandbox ? articleGuard({ tools: true }) : null;
					pi.on('tool_result', (event) => articles?.after(event));
					pi.on('tool_call', async (event, context) => {
						const refused = await trial?.refuse(event);
						if (refused) return { block: true, reason: refused };
						// A session that only reads (another AI looking at an answer: InlineAi.take's `readOnly`): what is not
						// reading, searching or fetching refused, whatever it is (a command, a write, a page changed, a subagent).
						const activity = capability?.activity(event.toolName, event.input);
						if (readOnly && !LOOKING.has(activity?.kind ?? KINDS[event.toolName])) return { block: true, reason: t('这次只看不改：不能改文件、不能运行命令，也不能用会改东西的工具；只用读、搜的工具') };
						if (!bashSandbox) return undefined;
						const article = articles.before(event, cwd);
						if (article) return article;
						const protectedPath = await protectedFileCall(event, context.cwd ?? cwd, bashSandbox?.privateFiles);
						if (protectedPath) return protectedPath;
						if (event.toolName !== 'bash' || typeof event.input?.command !== 'string') return undefined;
						const risk = riskOf(event.input.command, cwd);
						if (!risk) return undefined;
						if (risk.refuse) return { block: true, reason: risk.why };
						const allowed = await requestOnce({ toolCallId: event.toolCallId, title: `${event.input.command.split('\n')[0].slice(0, 200)}（${risk.why}）`, kind: 'execute', rawInput: event.input }, context.signal);
						if (allowed) return undefined;
						return { block: true, reason: t('作者没有同意运行这条命令（{why}）：换个做法，或者问作者', { why: risk.why }) };
					});
				},
			],
		});
		const made = await resourceLoader
			.reload()
			// Compacting by a window no larger than its service is likely to take (context-budget.mjs).
			.then(() => createAgentSession({ cwd, agentDir, modelRuntime, resourceLoader, settingsManager: withinBudget(SettingsManager.create(cwd, agentDir)), sessionManager: manager, customTools: [bash, ...retainnoteTools(cwd, env), ...(capability?.definitions ?? []), ...extraTools] }))
			.catch((error) => {
				throw said(error instanceof Error ? error.message : String(error));
			});
		const { session } = made;
		// On a service: the model chosen for it (the one kept in its session, of another service or none, is not).
		const wanted = env[PI_MODEL_ENV];
		if (wanted && `${session.model?.provider}/${session.model?.id}` !== wanted) {
			const at = wanted.indexOf('/');
			const model = modelRuntime.getModel(wanted.slice(0, at), wanted.slice(at + 1));
			if (model) await session.setModel(model).catch(() => {});
		}
		opened.sessionId = session.sessionId;
		const entry = { session, cwd, where, cancelled: false, stopping: Promise.resolve(), stop: () => {}, turning: false, spent: null };
		const send = (update) => void client.notify('session/update', { sessionId: session.sessionId, update }).catch(() => {});
		const watching = trial ? session.subscribe(trial.watch) : () => {};
		const follow = session.subscribe(translator(cwd, send, session, capability?.activity));
		// What each answer of the turn going on used, said with the turn's end (`turn`).
		const counting = session.subscribe((event) => {
			if (event.type === 'message_end' && entry.turning) entry.spent = spentOn(entry.spent, event.message);
		});
		entry.stop = () => {
			watching();
			follow();
			counting();
		};
		sessions.set(session.sessionId, entry);
		return entry;
	}

	/** Its options as ACP has them: the model (pi's `provider/id`), how much it thinks. */
	async function options(session) {
		const available = await (await models()).getAvailable().catch(() => []);
		const current = session.model ? `${session.model.provider}/${session.model.id}` : '';
		// Named as pi's catalog names them (Claude Haiku 4.5), else by its id.
		const choices = available.map((model) => ({ value: `${model.provider}/${model.id}`, name: model.name || `${model.provider}/${model.id}` }));
		if (current && !choices.some((choice) => choice.value === current)) choices.unshift({ value: current, name: current });
		const levels = session.getAvailableThinkingLevels();
		const thinking = thinkingNames();
		return [
			...(choices.length ? [{ type: 'select', id: 'model', category: 'model', name: 'Model', currentValue: current, options: choices }] : []),
			...(levels.length > 1 ? [{ type: 'select', id: 'thought_level', category: 'thought_level', name: 'Thinking', currentValue: session.thinkingLevel, options: levels.map((level) => ({ value: level, name: thinking[level] ?? level })) }] : []),
		];
	}

	const known = (sessionId) => {
		const entry = sessions.get(sessionId);
		if (!entry) throw said(t('没有这个 pi 会话：{sessionId}', { sessionId }));
		return entry;
	};

	/** A request's handler, what it throws said in words (as ACP's own error), not as 「Internal error」. */
	const told = (handler) => async (request) => {
		try {
			return await handler(request);
		} catch (error) {
			throw error instanceof RequestError ? error : said(error instanceof Error ? error.message : String(error));
		}
	};

	const app = acpAgent({ name: 'retainnote-pi' })
		.onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: { loadSession: true, promptCapabilities: { image: true } }, authMethods: [] }))
		.onRequest('session/new', told(async ({ params, client }) => {
			const { session } = await open(params.cwd, SessionManager.create(params.cwd, sessionDir), client);
			return { sessionId: session.sessionId, configOptions: await options(session) };
		}))
		// One kept, gone on with: what was said in it is pi's (not told again; the RetainNote keeps its own).
		.onRequest('session/load', told(async ({ params, client }) => {
			if (sessions.has(params.sessionId)) return { configOptions: await options(known(params.sessionId).session) };
			const kept = (await SessionManager.list(params.cwd, sessionDir)).find((info) => info.id === params.sessionId);
			if (!kept) throw said(t('pi 那边没有这个会话了：{sessionId}', { sessionId: params.sessionId }));
			const { session } = await open(params.cwd, SessionManager.open(kept.path, sessionDir), client);
			return { configOptions: await options(session) };
		}))
		.onRequest('session/prompt', told(async ({ params }) => {
			const entry = known(params.sessionId);
			// One stopped before: really over first, or what is said now would be taken into it (its answer this one's).
			await entry.stopping;
			if (!entry.session.isIdle) await stopped(entry.session);
			// The one before stopped by the author: said so, or the model answers what was asked then (it is unanswered).
			const interrupted = entry.cancelled;
			entry.cancelled = false;
			const where = typeof params._meta?.retainnoteContext === 'string' ? params._meta.retainnoteContext : '';
			// A model that takes no pictures: told so, or it reads one (read) for nothing and guesses.
			const blind = Array.isArray(entry.session.model?.input) && !entry.session.model.input.includes('image');
			entry.where.context = [where, blind ? NO_PICTURES : ''].filter(Boolean).join('\n\n');
			const asked = params.prompt.map((block) => (block.type === 'text' ? block.text : '')).join('');
			const text = interrupted ? `${INTERRUPTED}\n\n${asked}` : asked;
			const images = params.prompt.filter((block) => block.type === 'image').map((block) => ({ type: 'image', data: block.data, mimeType: block.mimeType }));
			return turn(entry, () => entry.session.prompt(text, images.length ? { images } : undefined));
		}))
		// The turn before gone wrong or stopped (重试, 继续): gone on with where it was, nothing said again. Its broken answer
		// is left out of what the model reads (pi-ai drops errored and aborted answers), told so by a message of pi's own
		// kind (not shown as the author's), run as pi runs a turn (its own retries, its compaction).
		.onRequest('_retainnote/again', { parse: (params) => params }, told(async ({ params }) => {
			const entry = known(params.sessionId);
			await entry.stopping;
			if (!entry.session.isIdle) await stopped(entry.session);
			entry.cancelled = false;
			// What it is told to go on with: the RetainNote's own words when it says them (RetainNote restarted, a usage limit reset).
			const content = typeof params.text === 'string' && params.text.trim() ? params.text : AGAIN;
			return turn(entry, () => entry.session.sendCustomMessage({ customType: 'retainnote-again', content, display: false }, { triggerTurn: true }));
		}))
		// The conversation gone back to before the `keep`th thing the author said (回退): pi's session goes back along its
		// tree to just before it (what came after left on a branch of its own, not read). Said not done when what was said
		// there is not what the RetainNote has (a word in between pi never took): the RetainNote then begins it anew.
		.onRequest('_retainnote/rewind', { parse: (params) => params }, told(async ({ params }) => {
			const entry = known(params.sessionId);
			await entry.stopping;
			const { session } = entry;
			if (!session.isIdle) return { done: false };
			const asked = session.sessionManager.getBranch().filter((each) => each.type === 'message' && each.message?.role === 'user');
			const target = asked[Number(params.keep)];
			const start = String(params.text ?? '').trim().slice(0, 40);
			if (!target || !Number.isInteger(params.keep) || (start && !wordsOf(target.message).includes(start))) return { done: false };
			await session.navigateTree(target.id, { summarize: false });
			return { done: true };
		}))
		// The author's words while it works: taken once its step is done.
		.onRequest('_retainnote/steer', { parse: (params) => params }, told(async ({ params }) => {
			const entry = known(params.sessionId);
			// Told just as its turn began (compacting first, its model not yet answering): once it is.
			for (let waited = 0; entry.turning && !entry.session.isStreaming && waited < 5000; waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
			if (entry.session.isStreaming) await entry.session.steer(String(params.text ?? ''));
			else throw said(t('pi 已经做完了：直接说就行'));
			return {};
		}))
		.onNotification('session/cancel', ({ params }) => {
			const entry = sessions.get(params.sessionId);
			if (!entry) return;
			entry.cancelled = true;
			entry.stopping = stopped(entry.session);
		})
		.onRequest('session/set_config_option', told(async ({ params }) => {
			const { session } = known(params.sessionId);
			if (params.configId === 'model') {
				const at = String(params.value).indexOf('/');
				const model = (await models()).getModel(String(params.value).slice(0, at), String(params.value).slice(at + 1));
				if (!model) throw said(t('pi 没有这个模型：{value}', { value: params.value }));
				await session.setModel(model);
			} else if (params.configId === 'thought_level') {
				session.setThinkingLevel(params.value);
			}
			return { configOptions: await options(session) };
		}));
	app.connect(stream);

	return () => {
		for (const entry of sessions.values()) {
			entry.stop();
			// One still working (stopped by force, AgentSession #forceStop): not left running on its own.
			void entry.session.abort().catch(() => {});
			entry.session.dispose();
		}
		sessions.clear();
	};
}

/**
 * pi's events as ACP's updates (as pi-acp has them): its words and thinking as they come, each tool as it is called,
 * runs and ends (a command's output, a file's change as a diff), retries and compaction said.
 */
function translator(cwd, send, session, capabilityActivity) {
	/** The compaction going on, by its id (unique past this translator: the conversation keeps each). */
	let compactionId = '';
	/** Files as they were before a tool changed them, by the tool call. */
	const before = new Map();
	/** When each subagent of a tool call was first seen, and seen done (`<call>/<n>`). */
	const timing = new Map();
	const where = (args) => {
		const path = typeof args?.path === 'string' ? args.path : typeof args?.file_path === 'string' ? args.file_path : null;
		return path ? [{ path: isAbsolute(path) ? path : resolve(cwd, path) }] : undefined;
	};
	return (event) => {
		switch (event.type) {
			case 'message_update': {
				const change = event.assistantMessageEvent;
				if (change?.type === 'text_delta') send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: change.delta } });
				else if (change?.type === 'thinking_delta') send({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: change.delta } });
				return;
			}
			case 'tool_execution_start': {
				const { toolCallId, toolName, args } = event;
				const activity = capabilityActivity?.(toolName, args);
				if (activity) {
					send({ sessionUpdate: 'tool_call', toolCallId, ...activity, status: 'in_progress' });
					return;
				}
				const locations = where(args);
				if ((toolName === 'edit' || toolName === 'write') && locations) {
					let old = null;
					try {
						old = readFileSync(locations[0].path, 'utf8');
					} catch {
						// A new file.
					}
					before.set(toolCallId, { path: locations[0].path, old });
				}
				const named = operationNames()[toolName];
				const title = toolName === 'bash' && typeof args?.command === 'string' ? args.command : named ? [named, args?.slug ?? args?.query ?? args?.title ?? args?.url ?? ''].filter(Boolean).join(' ') : toolName === 'subagent' ? subagentTitle(args) : (delegationTitle(toolName, args) ?? toolName);
				send({ sessionUpdate: 'tool_call', toolCallId, title, kind: KINDS[toolName] ?? 'other', status: 'in_progress', locations, rawInput: args });
				return;
			}
			case 'tool_execution_update': {
				// Subagents at work (pi's subagent extension): each as it is now, for the panel to show apart.
				const agents = subagentsOf(event.partialResult?.details, event.toolCallId, timing, null);
				if (agents) {
					send({ sessionUpdate: 'tool_call_update', toolCallId: event.toolCallId, status: 'in_progress', _meta: { retainnote: { subagents: agents } } });
					return;
				}
				const text = resultText(event.partialResult);
				if (text && !before.has(event.toolCallId)) send({ sessionUpdate: 'tool_call_update', toolCallId: event.toolCallId, status: 'in_progress', content: [{ type: 'content', content: { type: 'text', text } }] });
				return;
			}
			case 'tool_execution_end': {
				const { toolCallId, result, isError } = event;
				const changed = before.get(toolCallId);
				before.delete(toolCallId);
				let content;
				if (changed && !isError) {
					try {
						const now = readFileSync(changed.path, 'utf8');
						if (now !== changed.old) content = [{ type: 'diff', path: changed.path, oldText: changed.old, newText: now }];
					} catch {
						// Gone again.
					}
				}
				const text = resultText(result);
				if (!content && text) content = [{ type: 'content', content: { type: 'text', text } }];
				const agents = subagentsOf(result?.details, toolCallId, timing, isError);
				send({ sessionUpdate: 'tool_call_update', toolCallId, status: isError ? 'failed' : 'completed', ...(content ? { content } : {}), ...(agents ? { _meta: { retainnote: { subagents: agents } } } : {}) });
				// A picture shown to the author: in its words, where the panel draws it.
				if (event.toolName === 'show_picture' && !isError && result?.details?.path) {
					send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n\n![${String(result.details.caption ?? '').replace(/[[\]]/gu, '')}](${result.details.path})\n\n` } });
				}
				return;
			}
			// How much of its context is used, after each turn.
			case 'turn_end': {
				const usage = session?.getContextUsage?.();
				// Of the window pi compacts by (context-budget.mjs), not the model's own: nearly full is said before it compacts.
				const used = contextTokens(usage?.tokens, session?.sessionManager?.getBranch());
				if (used) send({ sessionUpdate: 'usage_update', used, size: Math.min(usage.contextWindow, USABLE_CONTEXT) });
				return;
			}
			case 'auto_retry_start':
				// Passing: gone once the conversation goes on (the panel shows it only while it is the last thing said). Said in
				// _meta: the protocol's notice has no field for it, and what it does not know is dropped on the way.
				send({ sessionUpdate: 'notice', severity: 'info', title: t('模型没回应，{seconds} 秒后再试（第 {attempt}/{max} 次）', { seconds: Math.round((event.delayMs ?? 0) / 1000), attempt: event.attempt, max: event.maxAttempts }), description: event.errorMessage ?? '', _meta: { retainnote: { passing: true, retry: { attempt: event.attempt, max: event.maxAttempts, delayMs: event.delayMs ?? 0, at: Date.now() } } } });
				return;
			case 'auto_retry_end':
				// Why, not said again: the turn's error after it says it.
				if (!event.success) send({ sessionUpdate: 'notice', severity: 'warning', title: t('试了 {attempt} 次，模型还是没回应', { attempt: event.attempt }), description: '' });
				return;
			// Its context compacted (by /compact, nearly full, or too long for its service): a line in the conversation,
			// its summary under it, as the protocol has it.
			case 'compaction_start':
				compactionId = `pi-${Date.now().toString(36)}`;
				send({ sessionUpdate: 'compaction_update', compactionId, status: 'in_progress' });
				return;
			case 'compaction_end': {
				// One that never started: pi giving up on an overflow it compacted for once already (its words English), a line
				// of its own.
				const gaveUp = !compactionId;
				compactionId ||= `pi-${Date.now().toString(36)}`;
				if (event.result?.summary) send({ sessionUpdate: 'compaction_summary_chunk', compactionId, content: { type: 'text', text: event.result.summary } });
				const status = event.aborted ? 'cancelled' : event.result ? 'completed' : 'failed';
				const error = gaveUp && event.reason === 'overflow' ? t('压缩以后还是太长，可以新开一个对话接着做') : (event.errorMessage ?? '');
				send({ sessionUpdate: 'compaction_update', compactionId, status, ...(status === 'failed' ? { error } : {}) });
				compactionId = '';
				return;
			}
			default:
		}
	};
}

/** How much of a subagent's work is kept to be shown: its last steps, the end of what it said. */
const SUBAGENT_STEPS = 40;
const SUBAGENT_OUTPUT = 6000;

/** A call of pi's subagent extension, as the panel names it: one agent, several side by side, or one after another. */
function subagentTitle(args) {
	if (Array.isArray(args?.tasks) && args.tasks.length) return t('{count} 个子代理并行', { count: args.tasks.length });
	if (Array.isArray(args?.chain) && args.chain.length) return t('{count} 个子代理接力', { count: args.chain.length });
	return typeof args?.agent === 'string' ? t('子代理 {name}', { name: args.agent }) : t('子代理');
}

/** A call of the delegation tools (delegation-tools.mjs), as the panel names it; null for any other tool. */
function delegationTitle(name, args) {
	if (name === 'delegate_to_agent') return t('委派给 {agent}', { agent: typeof args?.agentId === 'string' ? args.agentId : t('另一个 AI') });
	if (name === 'get_delegation_status') return args?.waitMs ? t('等子 AI 的结果') : t('看子 AI 做得怎样');
	if (name === 'cancel_delegation') return t('停下一个子 AI');
	return null;
}

/** One of a subagent's tool calls, as a line: the command, the file, what is searched for. */
function stepTitle(name, args) {
	if (name === 'bash' && typeof args?.command === 'string') return args.command.split('\n')[0].slice(0, 200);
	const value = args?.command ?? args?.path ?? args?.file_path ?? args?.pattern ?? args?.query ?? args?.slug ?? args?.url ?? '';
	return [operationNames()[name] ?? name, typeof value === 'string' ? value.split('\n')[0].slice(0, 200) : ''].filter(Boolean).join(' ');
}

/**
 * The subagents of a call of pi's subagent extension (its `details`: `results`, one for each agent, with its messages
 * and usage), each as the panel shows it: what it is doing, its steps so far, how long, how much; null for any other
 * tool. `ended`: whether the call is over (failed: true), null while it runs.
 * @returns {Array<{ id: string, name: string, task: string, status: 'waiting' | 'running' | 'completed' | 'failed', model: string, step: number | null, steps: Array<{ title: string, kind: string, failed: boolean }>, toolUses: number, turns: number, tokens: number, cost: number, doing: string, output: string, error: string, startedAt: number, endedAt: number | null }> | null}
 */
export function subagentsOf(details, callId, timing, ended, now = Date.now()) {
	if (!details || !Array.isArray(details.results) || typeof details.mode !== 'string') return null;
	const results = details.results;
	return results.map((result, index) => {
		const key = `${callId}/${index}`;
		const messages = Array.isArray(result?.messages) ? result.messages : [];
		const calls = [];
		const failedCalls = new Set();
		let said = '';
		for (const message of messages) {
			if (message?.role === 'assistant' && Array.isArray(message.content)) {
				for (const part of message.content) {
					if (part?.type === 'toolCall') calls.push({ id: part.id, name: String(part.name ?? ''), args: part.arguments ?? {} });
					else if (part?.type === 'text' && part.text?.trim()) said = part.text;
				}
			} else if (message?.role === 'toolResult' && message.isError) failedCalls.add(message.toolCallId);
		}
		const answered = new Set(messages.filter((message) => message?.role === 'toolResult').map((message) => message.toolCallId));
		const broke = result?.exitCode > 0 || result?.stopReason === 'error' || result?.stopReason === 'aborted' || Boolean(result?.errorMessage);
		// Parallel ones not done say so (-1); one after another, the last is the one at work; a single one, while the call is.
		const running = ended === null && (details.mode === 'parallel' ? result?.exitCode === -1 : index === results.length - 1);
		// The call failed as a whole: the one at work then (not those before it in a chain) with it.
		const failed = broke || (ended === true && details.mode !== 'parallel' && index === results.length - 1);
		const status = running ? (messages.length ? 'running' : 'waiting') : failed ? 'failed' : 'completed';
		const seen = timing.get(key) ?? { startedAt: now, endedAt: null };
		if (!running && seen.endedAt === null) seen.endedAt = now;
		timing.set(key, seen);
		const pending = [...calls].reverse().find((call) => !answered.has(call.id));
		const usage = result?.usage ?? {};
		return {
			id: key,
			name: String(result?.agent ?? ''),
			task: String(result?.task ?? ''),
			status,
			model: String(result?.model ?? ''),
			step: Number.isInteger(result?.step) ? result.step : null,
			steps: calls.slice(-SUBAGENT_STEPS).map((call) => ({ title: stepTitle(call.name, call.args), kind: KINDS[call.name] ?? 'other', failed: failedCalls.has(call.id) })),
			toolUses: calls.length,
			turns: Number(usage.turns) || 0,
			tokens: (Number(usage.input) || 0) + (Number(usage.output) || 0),
			cost: Number(usage.cost) || 0,
			doing: running ? (pending ? stepTitle(pending.name, pending.args) : said.trim().split('\n').at(-1)?.slice(0, 200) ?? '') : '',
			output: said.length > SUBAGENT_OUTPUT ? `…${said.slice(-SUBAGENT_OUTPUT)}` : said,
			error: broke ? String(result?.errorMessage || result?.stderr || '').trim().slice(-2000) : '',
			startedAt: seen.startedAt,
			endedAt: running ? null : seen.endedAt,
		};
	});
}

/** An error the RetainNote is told the words of (ACP's own, as a thrown Error reaches it only as 「Internal error」). */
const said = (message) => new RequestError(-32603, message);

/** What a tool gave back, as text: its words, or a command's output. */
function resultText(result) {
	if (!result) return '';
	const words = Array.isArray(result.content) ? result.content.map((part) => (part?.type === 'text' ? part.text : '')).join('') : '';
	if (words) return words;
	const details = result.details ?? {};
	return [details.stdout ?? details.output ?? '', details.stderr ?? ''].filter(Boolean).join('\n');
}

/** The words of a message of pi's (its content a string, or parts of which some are text). */
function wordsOf(message) {
	const content = message?.content;
	if (typeof content === 'string') return content;
	return Array.isArray(content) ? content.map((part) => (part?.type === 'text' ? part.text : '')).join('') : '';
}
