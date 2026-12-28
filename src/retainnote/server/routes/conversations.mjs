import { randomUUID } from 'node:crypto';
import { otherReviewer, reviewBatch, reviewTask } from '../../ai/team-review.ts';
import { idempotencyUuid } from '../../ops/idempotency-ledger.mjs';
import { createSendReceipts, checkSendId } from '../ai/send-receipts.mjs';
import { needsNoteWorkflow, NOTE_WORKFLOW } from '../ai/note-workflow.mjs';
import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { Asides } from '@blog/agents/ai-aside.mjs';
import { featuresOf } from '@blog/agents/conversation-events.ts';
import { InlineAi } from '@blog/agents/inline-ai.mjs';
import { SessionImport, sessionRoots } from '@blog/agents/session-import.mjs';
import { CHAT_FILE_LIMIT, openGeneratedFile } from '@blog/agents/attachments.mjs';
import { accountsLoggedIn } from '../ai/panel-models.mjs';
import { kindOf } from '../ai/panel-conversations.mjs';
import { isChatWorkspace, removeChatWorkspace, resolveChatWorkspace } from '../ai/chat-workspaces.mjs';
import { AGENT_PRESETS, OPENCODE } from '../ai/agent-settings.mjs';
import { retainnoteSideSession } from '../ai/retainnote-agents.mjs';
import { transcriptOf } from '../ai/chat-digest.mjs';
import { followChildSteps } from '../ai/delegation-steps.mjs';
import { refuse, reply, sendEvents, sendFile, sendJson } from '../api.mjs';
import { attachedPaths, filesSaid } from '../articles/attached-names.mjs';
import { byteRange, FileRepository, resourceContentType } from '../files/file-repository.mjs';
import { textFileLanguage } from '@blog/markdown/code-files/languages.mjs';
import { officeKind } from '@blog/office/kinds.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';

/** How big a picture given with what is said may be. */
const PICTURE_LIMIT = 20 * 1024 * 1024;
/** How much of the lines selected goes with what is said (a whole book selected: its start, said to be cut). */
const SELECTION_MAX = 20_000;
const WORDS_MAX = 2000;
/** Other conversations named with @ in what is said: how many, and how much of each (characters) goes in its file. */
const CHATS_MAX = 3;
const CHAT_WORDS_MAX = 32_000;
/** The pictures an AI's answer may show from this machine, by extension. */
const PICTURES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const INLINE_MEDIA = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.heic', '.mp4', '.mov', '.m4v', '.webm', '.mp3', '.m4a', '.wav', '.aac', '.flac', '.ogg', '.opus', '.csv', '.tsv']);

/**
 * The AI panel's conversations (@blog/agents/agent-sessions.mjs): the agents it can talk to (those with an ACP adapter) and the
 * conversations going on; one begun, in the open article's folder or the repository; what it is told, stopped,
 * the leave it asks answered, its options (model, mode, effort) set; followed as events; closed.
 * Returns the AI in the editor's sessions (InlineAi), which other routes ask the panel's AI once with.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'blogRoot' | 'conversations' | 'answerRendering' | 'delegations' | 'groupChats' | 'chatLibrary' | 'memory' | 'memorySuggest' | 'agentSettings' | 'deepseekAccount' | 'opencode' | 'acpCatalog' | 'opencodeCredentials' | 'panel' | 'articles' | 'articleFolder' | 'repositories' | 'markDesktopTurn'>} retainnote
 */
export function conversationRoutes(api, { blogRoot, conversations, answerRendering = null, delegations = null, groupChats = null, chatLibrary, memory, memorySuggest, agentSettings, deepseekAccount, opencode, acpCatalog, opencodeCredentials, panel, articles, articleFolder, repositories, markDesktopTurn }) {
	const { used, agents, aiServices, startOf, awake, billingOf } = panel;
	const acceptOnce = createSendReceipts(blogRoot);
	openCodeProviderRoutes(api, opencodeCredentials);

	api.get('/conversations', async () => {
		const known = await agentSettings.config(used);
		return {
			// pi first, those turned on in 设置 › AI after it; which ones talk to the services of 设置 › AI (their
			// models listed by service in the model menu).
			// How each is paid for (同时问's 免费 / 按量 / 账号).
			agents: await Promise.all(known.listed.map(async (agent) => ({ id: agent.id, name: agent.name, kind: kindOf(agent) ?? 'other', ...(billingOf ? { billing: await billingOf(agent).catch(() => null) } : {}) }))),
			default: known.default,
			conversations: await conversations.list(),
		};
	});
	// Those in memory only, as they are now (at work, waiting for the author, how the last turn ended): the chat list asks
	// for them again and again, without chats/ read.
	api.get('/conversations/live', () => ({ conversations: conversations.live() }));
	api.get('/conversations/:id/delegations', async ({ params }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		return { delegations: await delegations.list(params.id) };
	});
	/**
	 * The author's own (同时问几个 AI): what they said given to other AIs too, each a 子 AI of this conversation, only
	 * reading (`readOnly`, as the panel always asks; RETAINNOTE_READ_ONLY, leave refused); with what was said just before
	 * it here, for them to know what it is about. From this computer only.
	 */
	api.post('/conversations/:id/delegations', async ({ params, request, json }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上让别的 AI 一起回答'));
		const { agents: wanted, task, readOnly = true, requestId } = await json();
		checkSendId(requestId);
		if (typeof task !== 'string' || !task.trim()) throw refuse(400, t('要说让它们做什么'));
		if (typeof readOnly !== 'boolean') throw refuse(400, t('只读设置无效'));
		if (!Array.isArray(wanted) || wanted.length < 1 || wanted.length > 3) throw refuse(400, t('一次让 1 到 3 个 AI 一起回答'));
		const known = await agents();
		const chosen = wanted.map((entry) => {
			const agent = known.find((candidate) => candidate.id === entry?.id);
			if (!agent) throw refuse(404, t('没有能在面板里用的 AI「{id}」', { id: String(entry?.id ?? '') }));
			const model = typeof entry.model === 'string' && entry.model ? { value: entry.model, name: typeof entry.modelName === 'string' && entry.modelName ? entry.modelName : entry.model } : null;
			if (entry.role !== undefined && (typeof entry.role !== 'string' || entry.role.length > 500)) throw refuse(400, t('分工最多 500 个字符'));
			const role = entry.role?.trim();
			if (role && !readOnly) throw refuse(400, t('同时问的分工只支持只读任务'));
			return { agent, model, role };
		});
		const parent = await conversations.find(params.id);
		// What was said before the author's latest words here (its last few), given as context.
		const asked = parent.items.findLastIndex((item) => item.kind === 'user' && !item.steer);
		const contextRefs = parent.items.slice(0, Math.max(asked, 0)).filter((item) => (item.kind === 'user' || item.kind === 'message') && item.text?.trim()).slice(-4).map((item) => `conversation-item:${item.id}`).filter((ref) => /^conversation-item:[a-z0-9._-]{1,128}$/u.test(ref));
		const made = [];
		// Retry a partly accepted batch without starting its earlier children again.
		for (const [index, { agent, model, role }] of chosen.entries()) {
			const key = requestId ? idempotencyUuid(requestId, `delegate:${params.id}:${index}`) : randomUUID();
			// Kettu src/agent-host/roles/format.ts roleBlock. Only this child's task receives its instructions.
			const individual = role ? `你的分工（只读）\n${role}\n\n共同问题\n${task.trim()}` : task.trim(); // i18n-ignore: for the AI
			made.push(await delegations.start({ parentSession: parent, agent, task: individual, ...(role ? { role } : {}), idempotencyKey: `author-${key}`, contextRefs, origin: 'author', readOnly, model }));
		}
		return reply(201, { delegations: made });
	});
	// Only the local author's explicit action may start a review. Rebuild a settled batch from server records.
	api.post('/conversations/:id/delegations/review', async ({ params, request, json }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上让别的 AI 一起回答'));
		const { turn, agent: wanted, model, modelName } = await json();
		const agent = (await agents()).find((candidate) => candidate.id === wanted);
		if (!agent) throw refuse(404, t('没有能在面板里用的 AI「{id}」', { id: String(wanted ?? '') }));
		if (typeof turn !== 'string' || (model !== undefined && (typeof model !== 'string' || !model || model.length > 512))) throw refuse(400, t('请选择复核模型'));
		const parent = await conversations.find(params.id);
		const batch = reviewBatch(parent.items, turn, await delegations.list(params.id), parent.agent);
		if (parent.groupChat || ['starting', 'running'].includes(parent.state) || !batch) throw refuse(409, t('请等多个 AI 提交结论后再复核，同一组结论只复核一次'));
		if (!otherReviewer(batch, agent.id, model)) throw refuse(400, t('请选择未参与回答的模型'));
		const key = idempotencyUuid(JSON.stringify(batch.sources), `review:${params.id}:${turn}`);
		return delegations.start({
			parentSession: parent, parentItemId: turn, agent, origin: 'author', readOnly: true,
			idempotencyKey: `review-${key}`, task: reviewTask(batch), reviewOf: batch.sources,
			model: model ? { value: model, name: typeof modelName === 'string' && modelName ? modelName.slice(0, 160) : model } : null,
		});
	});
	// Only the local author may arrange another model turn or reuse a child's context.
	api.post('/conversations/:id/delegations/:taskId/handoff', async ({ params, request, json }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上安排汇总'));
		const { enabled } = await json();
		if (typeof enabled !== 'boolean') throw refuse(400, t('请选择是否安排汇总'));
		return delegations.handoff.request(params.taskId, params.id, enabled);
	});
	api.post('/conversations/:id/delegations/:taskId/follow-up', async ({ params, request, json }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上追问子 AI'));
		const { text, requestId } = await json();
		checkSendId(requestId);
		if (!requestId || typeof text !== 'string' || !text.trim() || text.length > 4000) throw refuse(400, t('请填写 1 到 4000 个字符的追问'));
		const old = await delegations.get(params.taskId, params.id);
		if (!old) throw refuse(404, t('没有这个委派任务'));
		const agent = (await agentSettings.config(used)).listed.find((candidate) => candidate.id === old.agentId);
		if (!agent) throw refuse(403, t('原任务的 AI 未启用'));
		const parent = await conversations.find(params.id);
		const key = idempotencyUuid(requestId, `follow-up:${params.id}:${old.id}`);
		return delegations.followUp(old.id, parent, agent, text, `follow-up-${key}`);
	});
	// A paid AI an AI delegated to: the author's yes (同意), from this computer only.
	api.post('/conversations/:id/delegations/:taskId/approve', async ({ params, request }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上同意委派任务'));
		return delegations.approve(params.taskId, params.id);
	});
	api.get('/conversations/:id/delegations/:taskId', async ({ params }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		const record = await delegations.get(params.taskId, params.id);
		if (!record) throw refuse(404, t('没有这个委派任务'));
		return record;
	});
	api.get('/conversations/:id/delegations/:taskId/events', async ({ params, query }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		const beforeId = query.has('beforeId') ? parsePositiveQueryInteger(query.get('beforeId'), 'beforeId') : undefined;
		const limit = query.has('limit') ? parsePositiveQueryInteger(query.get('limit'), 'limit') : 50;
		if (limit > 200) throw refuse(400, t('事件条数上限是 200'));
		if (!await delegations.get(params.taskId, params.id)) throw refuse(404, t('没有这个委派任务'));
		const events = await delegations.listEvents(params.taskId, params.id, { beforeId, limit });
		return { events };
	});
	api.post('/conversations/:id/delegations/:taskId/cancel', async ({ params, request }) => {
		if (!delegations) throw refuse(503, t('委派任务暂不可用'));
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上取消委派任务'));
		const record = await delegations.cancel(params.taskId, params.id);
		if (!record) throw refuse(404, t('没有这个委派任务'));
		return record;
	});
	// The conversations with these words in their title or in what was said (搜索对话).
	api.get('/conversations/search', async ({ query }) => ({ results: await conversations.search(query.get('q') ?? '') }));
	// One conversation as the list says it (404 if there is none): what the panel opens by its id alone, without the
	// whole list read (every conversation of chats/, hundreds of KB) to find it.
	api.get('/conversations/:id/summary', async ({ params }) => (await conversations.find(params.id)).summary());
	api.get('/conversations/:id/rendered-answers', async ({ params, query }) => {
		if (!answerRendering) throw refuse(503, t('AI 回答预渲染暂不可用'));
		const ids = query.getAll('item');
		const session = await conversations.find(params.id);
		return answerRendering.renderFor(session, ids.length ? ids : null);
	});
	api.get('/conversations/:id/clone-bundle', async ({ params }) => ({ bundle: await conversations.exportClone(params.id) }));
	api.post('/conversations/import-bundle', async ({ json }) => {
		const { bundle } = await json();
		if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) throw refuse(400, t('对话包格式不正确'));
		return reply(201, { conversation: await conversations.importClone(bundle, { cwd: blogRoot }) });
	});
	// 设置 › AI: the AIs besides pi, each on or off; 重启后接着做.
	api.get('/agents', () => agentSettings.shown(used));
	api.put('/agents', async ({ json }) => {
		const change = await json();
		const saved = await agentSettings.set(change, used);
		if (change.on?.includes(OPENCODE) && opencode) opencode.preload(async () => (await agentSettings.config()).on.includes(OPENCODE), 0);
		return saved;
	});
	// 接入更多 AI (设置 › AI): the official ACP registry's AIs (acp-agent-catalog.mjs's capability, as an AI connects
	// one), the one the author chose connected: their click here is the approval an AI asks for. From another device, no.
	api.get('/agents/catalog', async ({ query }) => ({ agents: await acpCatalog.operations.search.execute({ query: query.get('q') ?? '' }, {}) }));
	api.post('/agents/catalog/connect', async ({ json, request }) => {
		if (request.headers['x-retainnote-remote']) throw Object.assign(new Error(t('只能在这台电脑上接入 AI')), { statusCode: 403 });
		return acpCatalog.operations.connect.execute(await json(), { desktop: true });
	});
	// A conversation gets its own empty folder by default. Its notes are reachable through RetainNote tools; an explicitly
	// chosen article or registered code repository becomes its working directory.
	api.post('/conversations', async ({ json }) => {
		const { agent: wanted, page, shellSandbox = false, workspace } = await json();
		if (typeof shellSandbox !== 'boolean') throw refuse(400, t('沙盒设置无效'));
		const cwd = workspace === undefined ? undefined : await resolveChatWorkspace({ blogRoot, workspace, articles, articleFolder, repositories });
		const slug = workspace?.type === 'article' ? workspace.slug : null;
		const begun = await panel.begun(wanted, { shellSandbox, ...(cwd ? { cwd } : {}), ...(slug ? { slug } : {}) });
		const session = await conversations.start(begun);
		if (page === true) await conversations.makePage(session);
		// The next ordinary chat gets a separate empty folder as well, so its warm Agent cannot inherit this one's files.
		if ((workspace === undefined || workspace?.type === 'chat') && typeof panel.prepareNext === 'function') await panel.prepareNext(wanted, { shellSandbox });
		return reply(201, session.summary());
	});
	api.post('/group-chats', async ({ json }) => {
		if (!groupChats) throw refuse(503, t('群聊暂不可用'));
		const { agents: members, maxRounds } = await json();
		const enabled = await agentSettings.config(used);
		if (!Array.isArray(members) || members.some((id) => !enabled.listed.some((agent) => agent.id === id))) {
			throw refuse(403, t('群聊只能使用已在 AI 面板启用的 Agent'));
		}
		const session = await groupChats.create(members, maxRounds);
		return reply(201, session.summary());
	});
	// Gone on with by another service (of 设置 › AI › 服务, or the AI's own setting: with its `model`) or another agent:
	// its agent started again for it, what was said kept (told to another agent where it is). The service is the
	// conversation's own, and the one a new conversation of its AI begins on; another AI begins on the one it used last.
	api.post('/conversations/:id/switch', async ({ params, json }) => {
		const { agent: wanted, provider, model } = await json();
		const session = await conversations.find(params.id);
		if (session.pendingModel || session.state === 'running' || session.state === 'starting') throw refuse(409, t('它还在做事：等它做完再换'));
		const agent = (await agents()).find((candidate) => candidate.id === (typeof wanted === 'string' && wanted ? wanted : session.agent.id));
		if (!agent) throw refuse(404, t('没有能在面板里用的 AI「{id}」', { id: wanted }));
		const kind = kindOf(agent);
		const chosenModel = typeof model === 'string' && model ? model : null;
		let service = null;
		if (kind && typeof provider === 'string' && provider) {
			if (!(await aiServices.usable(kind, provider))) throw refuse(404, t('没有这个服务：在「设置 › AI」里这个 AI 的页面加'));
			await aiServices.use(kind, provider, chosenModel ?? '');
			service = provider;
		} else if (kind && agent.id !== session.agent.id) service = (await aiServices.last(kind)).service;
		session.sleep();
		if (agent.id !== session.agent.id) session.handTo(agent);
		return (await awake(params.id, kind ? { service, model: chosenModel } : {})).summary();
	});
	/**
	 * The page's account of where the author is, made the agent's: each article by its file from blog/, as it is there,
	 * and its ai/brief.md if it has one (blog/AGENTS.md: read it first), so the agent need not try for one not there.
	 */
	const contextOf = async (asked) => {
		if (!asked || typeof asked !== 'object') return {};
		const named = Array.isArray(asked.mentions) ? asked.mentions : [];
		const wantsArticle = typeof asked.article === 'string' || typeof asked.open === 'string' || named.length > 0;
		const known = new Map(wantsArticle ? (await articles.list()).map((entry) => [entry.slug, entry]) : []);
		const article = async (slug) => {
			const found = typeof slug === 'string' ? known.get(slug) : null;
			if (!found) return null;
			const brief = join(articleFolder(slug), 'ai', 'brief.md');
			const hasBrief = await access(brief).then(() => true, () => false);
			const attached = filesSaid(await attachedPaths(new FileRepository(blogRoot), slug).catch(() => []));
			return { slug, title: found.title || slug, path: relative(blogRoot, join(articleFolder(slug), 'index.md')), brief: hasBrief ? relative(blogRoot, brief) : null, briefFile: hasBrief ? brief : null, ...(attached ? { attached } : {}) };
		};
		const open = await article(asked.article);
		// The page open, given or not (its chip not clicked): told which it is, by its title and file, not its words.
		const shown = typeof asked.open === 'string' ? await article(asked.open) : null;
		const opened = shown ? { slug: shown.slug, title: shown.title, path: shown.path, ...(shown.attached ? { attached: shown.attached } : {}) } : null;
		const selection = open && asked.selection && Number.isInteger(asked.selection.start) && Number.isInteger(asked.selection.end) && typeof asked.selection.text === 'string'
			? {
					start: asked.selection.start,
					end: asked.selection.end,
					text: asked.selection.text.slice(0, SELECTION_MAX),
					...(asked.selection.text.length > SELECTION_MAX ? { cut: true } : {}),
					// The words selected, when they are a part of those lines (a phrase of a paragraph).
					...(typeof asked.selection.words === 'string' && asked.selection.words.trim() ? { words: asked.selection.words.slice(0, WORDS_MAX) } : {}),
				}
			: null;
		const mentions = (await Promise.all(named.map(article))).filter(Boolean).filter((entry) => entry.path !== open?.path);
		// What the widgets in the answers told of themselves (note.tell): a few, each its title and its value as JSON, not long.
		const widgets = (Array.isArray(asked.widgets) ? asked.widgets : [])
			.slice(-8)
			.map((widget) => ({ title: typeof widget?.title === 'string' ? widget.title.slice(0, 100) : '', state: JSON.stringify(widget?.state ?? null) ?? 'null' }))
			.filter((widget) => widget.state.length <= 8000);
		return { ...(open ? { article: open } : {}), ...(opened ? { open: opened } : {}), ...(selection ? { selection } : {}), ...(mentions.length ? { mentions } : {}), ...(widgets.length ? { widgets } : {}) };
	};
	/**
	 * The conversations `ids` (not `self`), each what was said in it (chat-digest.mjs transcriptOf: its turns, long ones
	 * cut, within CHAT_WORDS_MAX), kept as a file of `session`'s (keepFile): their paths. One gone is left out.
	 */
	async function chatFiles(session, ids, self) {
		const wanted = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id && id !== self))].slice(0, CHATS_MAX);
		const paths = [];
		for (const id of wanted) {
			try {
				const other = await conversations.find(id);
				const title = other.summary().title || t('新对话');
				const { text } = transcriptOf(other.items, { title, max: CHAT_WORDS_MAX });
				const told = `另一个对话「${title}」里说过的话（作者让你参考）：\n\n${text}\n`; // i18n-ignore: for the AI
				const name = `对话-${title.replace(/[\\/:*?"<>|\n]+/gu, ' ').trim().slice(0, 60) || id}.md`; // i18n-ignore: a file the AI reads
				paths.push(session.keepFile(name, Buffer.from(told, 'utf8')));
			} catch {
				// Gone (deleted meanwhile): not given.
			}
		}
		return paths;
	}
	api.get('/conversations/:id/events', async ({ params, query, request, response }) => {
		// One kept in chats/ is read back, shown as it was left.
		const session = await conversations.find(params.id);
		// Back after losing its connection: the last event it had (the browser's own retry says it, Last-Event-ID; a
		// stream opened again by the page, `since`), so only what it missed is sent (conversation-events.ts).
		const since = String(request.headers['last-event-id'] ?? '') || query.get('since') || null;
		// What the page takes beyond what every page is sent (`?features=output,pages,digests`: conversation-events.ts):
		// a phone's, an iPad's, not all of a long conversation at once.
		const features = featuresOf(query.get('features'));
		sendEvents(request, response, (send) => {
			// Each event with its cursor as its id: what the browser says it had when it comes back.
			const stop = session.subscribe((event, cursor) => send(event, undefined, cursor), { since, features });
			// Its 子 AI with it (their card), not in a stream of their own: a browser keeps only six to a server.
			// What each is doing (its latest step, the files it changed): from its own conversation, here too.
			const stopTasks = delegations ? followTasks(delegations, params.id, send, conversations) : () => {};
			return () => {
				stop();
				stopTasks();
			};
		});
	}, { streams: true });
	// The page of items before `before` (a page that holds only the latest, `features=pages`, scrolled up), and one item
	// whole (a tool call it holds as a digest, opened).
	api.get('/conversations/:id/items', async ({ params, query }) => {
		const page = (await conversations.find(params.id)).pageBefore(query.get('before') || null, { digests: query.get('digests') === '1' });
		if (!page) throw refuse(404, t('这个对话里没有这一条'));
		return page;
	});
	api.get('/conversations/:id/items/:item', async ({ params }) => {
		const item = (await conversations.find(params.id)).item(params.item);
		if (!item) throw refuse(404, t('这个对话里没有这一条'));
		return { item };
	});
	api.post('/conversations/:id/prompt', async ({ params, request, json }) => {
		const body = await json();
		const desktop = !request.headers['x-retainnote-remote'];
		const action = body.steer === true ? 'steer' : body.queue === true ? 'queue' : 'prompt';
		const receipt = await acceptOnce(params.id, `${desktop ? 'desktop' : 'remote'}:${action}`, body, () => acceptPrompt(params, desktop, body));
		return reply(202, receipt);
	});
	async function acceptPrompt(params, desktop, { text, context, steer, queue, pictures, files, quotes, pastes, chats, rewind }) {
		const existing = await conversations.find(params.id);
		if (rewind !== undefined) {
			if (existing.groupChat || steer || queue || typeof rewind?.item !== 'string' || typeof rewind.version !== 'string' || typeof rewind.tail !== 'string') throw refuse(400, t('改问的位置无效'));
			existing.prepareReplacement(rewind);
		}
		if (existing.groupChat) {
			if (!groupChats) throw refuse(503, t('群聊暂不可用'));
			if (context || steer || queue || pictures?.length || files?.length || quotes?.length || pastes?.length || chats?.length) {
				throw refuse(400, t('群聊目前只接受纯文字消息'));
			}
			const { running } = await groupChats.say(params.id, text);
			void running.catch(() => {});
			return { id: params.id };
		}
		const session = await awake(params.id);
		// Said while it works (to one that takes it): taken as soon as it can be.
		if (steer === true && session.state === 'running') {
			if (!desktop) markDesktopTurn?.(session, false);
			session.steer(text);
		}
		// Asked to say where in the notes what it answers comes from (retainnote-agents.mjs CITE_RULE).
		else {
			// Other conversations named with @ (or dragged in): each what was said in it, a file given with what is said.
			const given = [...(Array.isArray(files) ? files : []), ...(await chatFiles(session, chats, params.id))];
			const where = { ...(await contextOf(context)), ...(isChatWorkspace(blogRoot, session.cwd) ? { workspace: 'chat' } : {}), cite: true };
			// ACP keeps the citation preamble only once. Carry the workflow with each relevant request, including queued ones.
			if (needsNoteWorkflow(text, where)) where.rules = [NOTE_WORKFLOW];
			const with_ = { pictures: Array.isArray(pictures) ? pictures : [], files: given, quotes: Array.isArray(quotes) ? quotes : [], pastes: Array.isArray(pastes) ? pastes : [] };
			if (queue === true && (session.state === 'running' || session.state === 'starting')) {
				const queued = session.queuePrompt(text, where, with_, { desktop });
				await conversations.saveNow?.(session);
				return { id: params.id, queued: true, queueId: queued.id, pendingCount: queued.pendingCount };
			}
			if (rewind) await conversations.replacePrompt(session, text, where, with_, rewind);
			else session.prompt(text, where, with_);
			markDesktopTurn?.(session, desktop);
		}
		return { id: params.id };
	}
	api.post('/conversations/:id/queue/:prompt/cancel', async ({ params }) => {
		const session = await conversations.find(params.id);
		if (!session.cancelQueuedPrompt(params.prompt)) throw refuse(404, t('没有这条排队消息'));
		await conversations.saveNow?.(session);
		return { id: params.id, queueId: params.prompt, cancelled: true };
	});
	api.post('/conversations/:id/queue/resume', async ({ params, request }) => {
		const session = await awake(params.id);
		if (!(await session.resumeQueuedPrompts())) throw refuse(409, t('没有等待发送的排队消息'));
		await conversations.saveNow?.(session);
		markDesktopTurn?.(session, !request.headers['x-retainnote-remote']);
		return reply(202, { id: params.id, resumed: true });
	});
	// The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): nothing said again.
	api.post('/conversations/:id/again', async ({ params, request }) => {
		const session = await awake(params.id, { retry: true });
		session.again();
		markDesktopTurn?.(session, !request.headers['x-retainnote-remote']);
		return reply(202, { id: params.id });
	});
	// A turn its usage limit stopped: gone on with when that resets, or not (`auto`, 到点自动接着做).
	api.post('/conversations/:id/limit/:item', async ({ params, json }) => {
		const { auto } = await json();
		if (typeof auto !== 'boolean') throw Object.assign(new Error(t('要说到点接着做还是不接着做')), { statusCode: 400 });
		return (await conversations.find(params.id)).setLimit(params.item, { auto });
	});
	// Gone back to before something the author said (回退): it and what came after taken out, the files the turns since
	// changed put back too when asked (`files`); what was said there given back, to be changed and said again.
	api.post('/conversations/:id/rewind', async ({ params, json }) => {
		const { item, files } = await json();
		if (typeof item !== 'string') throw refuse(400, t('要说回到哪一句'));
		return conversations.rewind(params.id, item, { files: files === true });
	});
	// A conversation of its own from this one, through the turn of `item` (另开对话); this one left as it is.
	api.post('/conversations/:id/fork', async ({ params, json }) => {
		const { item } = await json();
		if (typeof item !== 'string') throw refuse(400, t('要说从哪一条另开'));
		return reply(201, await conversations.fork(params.id, item));
	});
	// What a turn changed (its `changes` item): a file of it, before and after (`where=workspace`: of the conversation's
	// own folder); put back (some, or all), those changed again since named first unless `force`. `paths`: the notes',
	// `workspace`: its own folder's; neither: all of both.
	api.get('/conversations/:id/changes/:item', async ({ params, query }) => (await conversations.find(params.id)).changeOf(params.item, query.get('path') ?? '', { where: query.get('where') === 'workspace' ? 'workspace' : 'notes' }));
	api.post('/conversations/:id/changes/:item/undo', async ({ params, json }) => {
		const { paths, workspace, force } = await json();
		const strings = (list) => (Array.isArray(list) ? list.filter((path) => typeof path === 'string') : null);
		return (await conversations.find(params.id)).undo(params.item, strings(paths), { force: force === true, workspace: strings(workspace) });
	});
	api.post('/conversations/:id/cancel', ({ params }) => {
		const session = conversations.get(params.id);
		if (session.groupChat) {
			groupChats?.cancel(params.id);
			return { id: params.id, cancelled: true };
		}
		session.cancel();
		return { id: params.id };
	});
	api.post('/conversations/:id/permissions/:permission', async ({ params, request, json }) => {
		const { option } = await json();
		conversations.get(params.id).answer(params.permission, typeof option === 'string' ? option : null, { remote: Boolean(request.headers['x-retainnote-remote']) });
		return { id: params.id };
	});
	// A question it asked (a form), answered: what was chosen, or skipped.
	api.post('/conversations/:id/questions/:question', async ({ params, json }) => {
		const { action, content } = await json();
		if (!['accept', 'decline', 'cancel'].includes(action)) throw refuse(400, t('回答要是 accept、decline 或 cancel'));
		conversations.get(params.id).reply(params.question, { action, ...(action === 'accept' ? { content: content && typeof content === 'object' ? content : {} } : {}) });
		return { id: params.id };
	});
	// A picture given with what is said (pasted, dropped): kept in the conversation's folder, its path to send it by.
	api.post('/conversations/:id/pictures', async ({ params, query, request }) => {
		if (Number(request.headers['content-length']) > PICTURE_LIMIT) throw refuse(413, t('图片超过 {limit} MB', { limit: PICTURE_LIMIT / 1024 / 1024 }));
		const chunks = [];
		let size = 0;
		for await (const chunk of request) {
			size += chunk.length;
			if (size > PICTURE_LIMIT) throw refuse(413, t('图片超过 {limit} MB', { limit: PICTURE_LIMIT / 1024 / 1024 }));
			chunks.push(chunk);
		}
		const session = await conversations.find(params.id);
		return reply(201, { path: session.keepPicture(Buffer.concat(chunks), query.get('type') ?? '') });
	}, { body: 'application/octet-stream' });
	// A file given with what is said (a PDF, a table, an output): kept in the conversation's folder, its path told the AI.
	api.post('/conversations/:id/files', async ({ params, query, request }) => {
		const tooBig = () => refuse(413, t('文件超过 {limit} MB', { limit: CHAT_FILE_LIMIT / 1024 / 1024 }));
		if (Number(request.headers['content-length']) > CHAT_FILE_LIMIT) throw tooBig();
		const chunks = [];
		let size = 0;
		for await (const chunk of request) {
			size += chunk.length;
			if (size > CHAT_FILE_LIMIT) throw tooBig();
			chunks.push(chunk);
		}
		const session = await conversations.find(params.id);
		return reply(201, { path: session.keepFile(query.get('name') ?? '', Buffer.concat(chunks)) });
	}, { body: 'application/octet-stream' });
	api.get('/conversations/:id/attachments/:item/:name', async ({ params, query, request, response }) => {
		const session = await conversations.find(params.id);
		const item = session.item(params.item);
		if (item?.kind !== 'attachment' || params.name !== item.name) throw refuse(404, t('没有这个对话文件'));
		const { handle, size } = await openGeneratedFile(session.page, item);
		try {
			const fallback = item.name.replace(/[^\x20-\x7e]|["\\]/gu, '_');
			const name = encodeURIComponent(item.name.toWellFormed()).replace(/['()*]/gu, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
			const extension = extname(item.name).toLowerCase();
			const previewable = INLINE_MEDIA.has(extension) || officeKind(item.name) !== null || Boolean(textFileLanguage(item.name));
			const disposition = query.get('inline') === '1' && previewable ? 'inline' : 'attachment';
			response.setHeader('Content-Disposition', `${disposition}; filename="${fallback}"; filename*=UTF-8''${name}`);
			const range = byteRange(request.headers.range, size);
			const previewTypes = { '.aac': 'audio/aac', '.flac': 'audio/flac', '.heic': 'image/heic', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg; codecs=opus', '.wav': 'audio/wav' };
			const contentType = previewTypes[extension] ?? resourceContentType(item.name);
			await sendFile(response, { body: range === 'unsatisfiable' ? null : handle.createReadStream(range ?? {}), contentType, size, range });
		} finally {
			await handle.close();
		}
	}, { streams: true });
	api.post('/conversations/:id/options', async ({ params, json }) => {
		const { configId, value } = await json();
		if (typeof configId !== 'string' || (typeof value !== 'string' && typeof value !== 'boolean')) throw refuse(400, t('要给出选项和它的值'));
		const { id } = params;
		const session = await conversations.find(id);
		const apply = async () => {
			// Codex and Claude on a service of their own are started again with the other model.
			const restarted = await panel.chooseModel?.(id, configId, value);
			if (restarted) return restarted.summary();
			return (await awake(id)).configure(configId, value);
		};
		if (session.pendingModel?.applying) throw refuse(409, t('正在切换下轮模型，请稍候'));
		if (session.state === 'running' && session.configOptions.some((option) => option.id === configId && option.category === 'model')) {
			return session.reserveModel(configId, value, apply);
		}
		return apply();
	});
	// A conversation of the AI tab opened as a page (问答为主): its page made if it has none yet.
	api.post('/conversations/:id/page', async ({ params }) => {
		const session = await conversations.find(params.id);
		// Listed once something is said in it: one not spoken to is not made a page of.
		if (!session.madePage && session.pageThrough === null && session.items.some((item) => item.kind === 'user')) await conversations.makePage(session);
		return session.summary();
	});
	// A picture an AI's answer shows from this machine (a plot it drew in ai/work/…): its path as written, absolute
	// or from blog/ (where the agents work).
	api.get('/conversations/picture', async ({ query, request, response }) => {
		const written = (query.get('path') ?? '').replace(/^file:\/\//u, '');
		const path = isAbsolute(written) ? written : resolve(blogRoot, written);
		const contentType = PICTURES[extname(path).toLowerCase()];
		if (!contentType) throw refuse(415, t('只显示图片（png、jpg、gif、webp、svg）'));
		const info = await stat(path).catch(() => null);
		if (!info?.isFile()) throw refuse(404, t('没有这张图：{path}', { path: written }));
		void request;
		await sendFile(response, { body: createReadStream(path), contentType, size: info.size, range: null });
	}, { streams: true });
	// Its goal (/goal): set, paused, gone on with, cleared; kept with it, told its agent from the next thing said.
	api.post('/conversations/:id/goal', async ({ params, json }) => {
		const { action, objective } = await json();
		if (!['set', 'pause', 'resume', 'clear'].includes(action)) throw refuse(400, t('不认识的 /goal 命令'));
		const session = await conversations.find(params.id);
		const before = session.goal;
		session.setGoal(action === 'set' ? { action, objective: typeof objective === 'string' ? objective : '' } : { action });
		if (before !== session.goal) await conversations.saveNow(session);
		return session.summary();
	});
	// 记住这条？ after a turn: 记住 (`keep`), the preference added to .agents/memory/preferences.md; 不用, taken out and not
	// offered again (memory-suggest.mjs). Whether it is offered at all (设置 › AI › 记忆), and the model it asks.
	api.post('/conversations/:id/memory/:item', async ({ params, json }) => {
		const { keep } = await json();
		if (typeof keep !== 'boolean') throw refuse(400, t('要说记住还是不用'));
		const session = await conversations.find(params.id);
		return keep ? memorySuggest.remember(session, params.item) : memorySuggest.decline(session, params.item);
	});
	// 记下了 after a turn (what the AI wrote into its memory): 撤销, each file put back as it was (agent-memory.mjs).
	api.post('/conversations/:id/remembered/:item/undo', async ({ params }) => memory.undo(await conversations.find(params.id), params.item));
	api.get('/memory-suggest', () => memorySuggest.shown());
	api.put('/memory-suggest', async ({ json }) => memorySuggest.set(await json()));
	// Named by the author; the order they dragged them into.
	api.post('/conversations/:id/title', async ({ params, json }) => conversations.rename(params.id, (await json()).title));
	api.put('/conversations/order', async ({ json }) => conversations.reorder((await json()).ids));
	// A conversation gone: its folder of chats/ too, and its own working folder (with its turns kept), unless another
	// conversation still works there (one made from it, 另开对话; it made from another; a 子 AI in its parent's).
	api.post('/conversations/:id/delete', async ({ params }) => {
		groupChats?.close(params.id);
		const session = await conversations.find(params.id).catch(() => null);
		await conversations.remove(params.id);
		const shared = session?.cwd ? await conversations.folderInUse(session.cwd, { except: params.id }).catch(() => true) : false;
		if (!shared) await removeChatWorkspace(blogRoot, session?.cwd).catch(() => false);
		// Its place among the folders, and its 要点, forgotten with it.
		await chatLibrary?.forget(params.id).catch(() => {});
		return { id: params.id };
	});
	// Whether the accounts (Claude's, ChatGPT's) are logged in.
	api.get('/panel-models/accounts', () => accountsLoggedIn(conversations.binFolder));
	// The services of 设置 › AI (ai-services.mjs), added on an AI's page, the key of each kept here (never shown); one
	// tried (its models listed, a word asked by each API) before it is saved; one saved given to another AI too; its
	// models listed again; what is changed of it without asking it; one taken from an AI (let go once none has it); which
	// one each AI's new conversations begin on; what the model menu offers an AI.
	api.get('/ai-services', () => aiServices.shown());
	api.post('/ai-services', async ({ json }) => aiServices.save(await json()));
	api.post('/ai-services/check', async ({ json }) => aiServices.check(await json()));
	api.post('/ai-services/configure', async ({ json }) => aiServices.configure(await json()));
	api.post('/ai-services/models', async ({ json }) => aiServices.models(await json()));
	api.post('/ai-services/test', async ({ json }) => aiServices.testModel(await json()));
	api.post('/ai-services/use', async ({ json }) => {
		const { agent, service, model } = await json();
		return aiServices.use(String(agent ?? ''), String(service ?? ''), typeof model === 'string' ? model : '');
	});
	api.get('/ai-services/for/:agent', ({ params }) => aiServices.forAgent(params.agent));
	api.post('/ai-services/:id/update', async ({ params, json }) => aiServices.update(params.id, await json()));
	api.post('/ai-services/:id/refresh', async ({ params, json }) => {
		const body = await json().catch(() => ({}));
		return aiServices.refresh(params.id, body?.protocol, body?.kind);
	});
	api.post('/ai-services/:id/add', async ({ params, json }) => aiServices.addTo(params.id, String((await json())?.agent ?? '')));
	api.post('/ai-services/:id/delete', async ({ params, json }) => {
		const agent = (await json().catch(() => ({})))?.agent;
		return aiServices.remove(params.id, typeof agent === 'string' ? agent : null);
	});
	// 用 DeepSeek 账号登录 (deepseek-account.mjs): whether it is downloaded and signed in; downloading it; signing in (the
	// DeepSeek page to open, the rest in status); a sign-in let go; signing out. The author's language and time zone go
	// with a sign-in (DeepSeek's page is in it).
	api.get('/deepseek-account', () => deepseekAccount.status());
	api.post('/deepseek-account/install', () => deepseekAccount.install());
	api.post('/deepseek-account/sign-in', async ({ json }) => deepseekAccount.signIn(await json().catch(() => ({}))));
	api.post('/deepseek-account/cancel', () => deepseekAccount.cancelSignIn());
	api.post('/deepseek-account/sign-out', async ({ json }) => deepseekAccount.signOut(await json().catch(() => ({}))));
	// OpenCode on its free models (opencode-program.mjs): whether it is on this machine; turned on among the panel's AIs
	// (免费用 OpenCode, for those whose AIs on were saved before it was there).
	api.get('/opencode', () => opencode.status());
	// RetainNote's own OpenCode downloaded (its progress in the status).
	api.post('/opencode/install', () => opencode.install());
	api.post('/opencode/use', async () => {
		const shown = await opencode.install();
		const { on } = await agentSettings.config(panel.used);
		if (!on.includes(OPENCODE)) await agentSettings.set({ on: [...on, OPENCODE] }, panel.used);
		return shown;
	});

	// The AI in the editor (@blog/agents/inline-ai.mjs): a session of the AI chosen made ready; one thing asked; stopped.
	const inline = new InlineAi({
		sessions: conversations,
		cwd: blogRoot,
		start: async (agentId) => {
			const agent = (await agents()).find((candidate) => candidate.id === agentId);
			if (!agent) throw refuse(404, t('没有能用的 AI「{id}」', { id: agentId }));
			return startOf(agent);
		},
	});
	api.post('/inline/warm', async ({ json }) => {
		const { agent } = await json();
		void inline.warmWriting(String(agent ?? '')).catch(() => {});
		return { agent };
	});
	api.post('/inline', async ({ json, request, response }) => {
		const asked = await json();
		const text = (value) => (typeof value === 'string' ? value : '');
		if (asked.mode !== 'rewrite' && asked.mode !== 'write') throw refuse(400, t('mode 只能是 rewrite 或 write'));
		if (!text(asked.instruction).trim()) throw refuse(400, t('要说明让 AI 做什么'));
		const { article } = await contextOf({ article: asked.slug });
		if (!article) throw refuse(404, t('没有这一页'));
		const options = asked.options && typeof asked.options === 'object' ? Object.fromEntries(Object.entries(asked.options).filter(([, value]) => typeof value === 'string')) : {};
		const prompt = { id: text(asked.id) || randomUUID(), agent: text(asked.agent), options, mode: asked.mode, instruction: text(asked.instruction), article, selected: text(asked.selected), before: text(asked.before), after: text(asked.after) };
		// Older clients still get the same JSON response, including normal HTTP errors.
		if (request.headers.accept !== 'application/x-ndjson') return sendJson(response, 200, await inline.ask(prompt));
		if (response.destroyed) return;
		response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
		response.flushHeaders?.();
		response.once('close', () => {
			if (!response.writableFinished) inline.cancel(prompt.id);
		});
		try {
			const result = await inline.ask(prompt, (delta) => {
				if (delta && !response.destroyed) response.write(JSON.stringify({ delta }) + '\n');
			});
			if (!response.destroyed) response.end(JSON.stringify(result) + '\n');
		} catch (error) {
			if (!response.destroyed) response.end(JSON.stringify({ error: error instanceof Error ? error.message : t('AI 没能写出来') }) + '\n');
		}
	}, { streams: true });
	api.post('/inline/:id/cancel', ({ params }) => {
		inline.cancel(params.id);
		return { id: params.id };
	});

	// 问问: a question beside a conversation, of words selected in one of its answers, answered in a card over it; and
	// 让另一个 AI 看看 (`kind` opinion): an answer looked at by an AI the author picks, only reading (@blog/agents/ai-aside.mjs).
	const asides = new Asides({ inline, conversations });
	api.post('/conversations/:id/aside', async ({ params, json }) => {
		const asked = await json();
		const text = (value) => (typeof value === 'string' ? value : '');
		const options = asked.options && typeof asked.options === 'object' ? Object.fromEntries(Object.entries(asked.options).filter(([, value]) => typeof value === 'string')) : {};
		return reply(202, await asides.ask({ conversation: params.id, aside: text(asked.aside) || null, agent: text(asked.agent), options, item: text(asked.item), selected: text(asked.selected), question: text(asked.question), kind: asked.kind === 'opinion' ? 'opinion' : 'aside', model: text(asked.model) }));
	});
	api.get('/asides/:id/events', ({ params, request, response }) => {
		if (!asides.has(params.id)) throw refuse(404, t('这个小窗已经关了'));
		// Only the event: what follows it (its cursor) is not the stream's event name.
		sendEvents(request, response, (send) => asides.follow(params.id, (event) => send(event)));
	}, { streams: true });
	api.post('/asides/:id/cancel', ({ params }) => {
		asides.cancel(params.id);
		return { id: params.id };
	});
	api.post('/asides/:id/close', ({ params }) => {
		asides.close(params.id);
		return { id: params.id };
	});

	// 导入其他 AI 的对话 (@blog/agents/session-import.mjs): the sessions of Claude Code, Codex, pi and OpenCode on this
	// machine (the tests': RETAINNOTE_SESSIONS_HOME's), listed; those picked kept as conversations. Those of the AIs of the
	// panel go on with their session, where they were had; OpenCode's with pi, told the gist.
	const preset = (id, own = true) => {
		const { name } = AGENT_PRESETS.find((agent) => agent.id === id) ?? { name: id };
		return { id, name, own };
	};
	const sessionImport = new SessionImport({
		store: conversations.store,
		roots: ownEnv('SESSIONS_HOME') ? sessionRoots({ home: ownEnv('SESSIONS_HOME'), own: false }) : sessionRoots(),
		agents: { 'claude-code': preset('claude'), codex: preset('codex'), pi: preset('pi'), opencode: preset('pi', false) },
		cwd: blogRoot,
		leftOut: retainnoteSideSession,
	});
	const kept = () => {
		if (!conversations.store) throw refuse(500, t('对话没有地方存'));
		return sessionImport;
	};
	api.get('/conversations/importable', () => kept().list());
	api.post('/conversations/import', async ({ json }) => kept().import((await json()).sessions));

	api.post('/conversations/:id/close', ({ params }) => {
		groupChats?.close(params.id);
		conversations.close(params.id);
		return { id: params.id };
	});
	// The editor's AI's sessions, for the routes that ask the panel's AI once (welcome.mjs).
	return { inline };
}

function parsePositiveQueryInteger(raw, name) {
	if (typeof raw !== 'string' || !/^[1-9]\d{0,14}$/u.test(raw)) throw refuse(400, t('{name} 必须是正整数', { name }));
	const value = Number(raw);
	if (!Number.isSafeInteger(value)) throw refuse(400, t('{name} 超出范围', { name }));
	return value;
}

/** OpenCode account metadata routes, kept independently testable from conversation setup. */
export function openCodeProviderRoutes(api, opencodeCredentials) {
	api.get('/opencode/providers', async ({ request }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在这台电脑上查看 OpenCode Provider'));
		if (!opencodeCredentials) throw refuse(503, t('OpenCode Provider 状态暂不可用'));
		return { providers: await opencodeCredentials.list() };
	});
}

/**
 * The tasks delegated from the conversation `id` told to `send`: all of them (`delegations`), then each as it changes
 * (`delegation`; those that change while all are read, after them); with `conversations`, what each child is doing
 * (`delegation-step`, delegation-steps.mjs). Returns the function that stops.
 */
function followTasks(delegations, id, send, conversations = null) {
	let open = true;
	let early = [];
	const steps = conversations?.find ? followChildSteps(conversations, send, { listTasks: (child) => delegations.list(child) }) : null;
	const stop = delegations.subscribe((delegation) => {
		if (!open) return;
		// One its 子 AI gave in turn: only whether it waits for the author, on its 子 AI's row.
		if (delegation.parentConversationId !== id) return steps?.grandchild(delegation);
		if (early) early.push(delegation);
		else {
			send({ type: 'delegation', delegation });
			steps?.see(delegation);
		}
	});
	const listed = (all) => {
		if (!open) return;
		send({ type: 'delegations', delegations: all });
		for (const delegation of early ?? []) send({ type: 'delegation', delegation });
		// The latest first: those followed (delegation-steps.mjs FOLLOWED_MAX) the latest.
		for (const delegation of [...all, ...(early ?? [])].sort((one, other) => String(other.createdAt).localeCompare(String(one.createdAt)))) steps?.see(delegation);
		early = null;
	};
	void delegations.list(id).then(listed, () => listed([]));
	return () => {
		open = false;
		stop();
		steps?.stop();
	};
}
