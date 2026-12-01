import { t } from '@blog/i18n/index.mjs';

const MAX_TASK_LENGTH = 4000;
const MAX_CONTEXT_REFS = 8;
const MAX_CONTEXT_REF_LENGTH = 200;
const MAX_TASK_IDS = 16;
const MAX_ID_LENGTH = 128;
/** The longest a status check waits (codeg's wait_ms: Apache-2.0, THIRD_PARTY_NOTICES.md). */
const MAX_WAIT_MS = 60_000;

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/u;
const AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
function fail(message, statusCode = 400) {
	return Object.assign(new Error(message), { statusCode });
}

function boundedText(value, max) {
	const text = typeof value === 'string' ? value.trim() : '';
	return text && text.length <= max && !/[\u0000-\u001f\u007f]/u.test(text) ? text : null;
}

function parseContextRefs(value) {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.length > MAX_CONTEXT_REFS) throw fail(t('上下文引用最多 {count} 项', { count: MAX_CONTEXT_REFS }));
	const refs = value.map((ref) => boundedText(ref, MAX_CONTEXT_REF_LENGTH));
	if (refs.some((ref) => !ref)) throw fail(t('上下文引用必须是非空且长度有限的 ID'));
	if (new Set(refs).size !== refs.length) throw fail(t('上下文引用不能重复'));
	return refs;
}

function taskRecord(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
	return value.delegation && typeof value.delegation === 'object' ? value.delegation : value;
}

function assertOnlyKeys(value, allowed) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(t('工具参数必须是对象'));
	if (Object.keys(value).some((key) => !allowed.has(key))) throw fail(t('工具参数包含未支持的字段'));
}

/**
 * When delegating is worth it and when not: said to every AI that can (pi's tools, the MCP's: one text).
 */
export const DELEGATION_RULE = '值得委派：能并行的独立子任务（各查一部分、各算一个体系）；需要另一种 AI 的长处；要另一个 AI 交叉核对你的结论。不要委派：简单问题、自己几步就能做完的事、要改同一批文件的事（子 AI 只写自己的 ai/delegations/<task_id>/）。'; // i18n-ignore: for the AI

/**
 * One line of the AIs that can be delegated to, for the AI to choose from: its id, name, what it is good at, whether
 * it is paid by use (the author asked first), whether it can go on delegating (has the tools).
 * @param {Array<{ id: string, name?: string, strength?: string, paid?: boolean, canDelegate?: boolean }>} agents
 */
export function agentsLine(agents, { readOnly = false } = {}) {
	if (!agents.length) return '现在没有打开的 AI 可以委派。'; // i18n-ignore: for the AI
	const each = agents.map((agent) => {
		const facts = [agent.strength, agent.paid ? '按量计费，作者同意后才开始' : '不另外花钱', agent.canDelegate ? '能再往下派' : '不能再往下派'].filter(Boolean).join('；'); // i18n-ignore: for the AI
		return `- ${agent.id}（${agent.name ?? agent.id}）：${facts}`;
	});
	const reading = readOnly ? '这个对话只读，派出去的子 AI 也一律只读（不改文件）。' : '子 AI 能写文件，但只写在 ai/delegations/<task_id>/ 里。'; // i18n-ignore: for the AI
	return ['能委派给（agentId 用前面的 id；可以派给和你同一种的 AI 并行做几件事）：', ...each, reading].join('\n'); // i18n-ignore: for the AI
}

function textResult(message, details) {
	return {
		content: [{ type: 'text', text: message }],
		details,
	};
}

/**
 * The tools for asynchronous Agent delegation, the same for every AI: pi's in this process, the others' by the
 * RetainNote MCP (bin/retainnote-mcp.mjs, by routes/conversations.mjs's /agent-delegation/*). The host supplies the
 * enabled-Agent resolver and the manager. Parent identity is always taken from the server-owned session object, never
 * from model input.
 *
 * `agents`: those that can be delegated to, listed in delegate_to_agent's description; `canDelegate`: whether the
 * parent's turn now may (the author's at the desktop, or a 子 AI's at its task); `readOnly`: the parent only reads, so
 * what it delegates only reads.
 * @param {{ manager: { start(input: object): Promise<any>, get(id: string, parentId: string): Promise<any>, list(parentId: string): Promise<any[]>, cancel(id: string, parentId: string): Promise<any>, wait?: Function }, parentSession: { id: string }, resolveAgent?: (id: string) => unknown, canDelegate?: (session: any) => boolean | Promise<boolean>, agents?: Array<{ id: string, name?: string, strength?: string, paid?: boolean, canDelegate?: boolean }>, readOnly?: boolean, resolveContextRefs?: unknown }} options
 */
export function createDelegationTools({ manager, parentSession, resolveAgent, canDelegate = () => true, agents = [], readOnly = false }) {
	if (!manager || typeof parentSession?.id !== 'string' || !parentSession.id) throw new TypeError(t('委派工具需要任务管理器和父对话'));
	const listed = agents.length ? `\n${agentsLine(agents, { readOnly })}` : '';

	const delegate = {
		name: 'delegate_to_agent',
		label: t('委派子任务'),
		description: `把互不冲突、可独立验收的小任务并行委派给已启用的 Agent。任务会在独立对话中运行，此工具立即返回 task_id，不会等待完成。每项任务都要写成自包含指令，明确目标、范围、验收标准；父对话内容不会自动共享。只传需要的 contextRefs。委派后继续其他工作，再用 get_delegation_status 查询（可以给 waitMs 等结果）并汇总。子 AI 要写文件只会写在 ai/delegations/<task_id>/ 里。每个子任务只返回简洁结论和必要引用，不要要求复制大段文件内容。${DELEGATION_RULE}子 AI 也能再委派，但最多两层；不要派回给派你来的 AI。${listed}`, // i18n-ignore: AI instructions
		parameters: {
			type: 'object',
			properties: {
				agentId: { type: 'string', minLength: 1, maxLength: 64, description: agents.length ? `要派给的 AI：${agents.map((agent) => agent.id).join('、')} 之一。` : '宿主已启用的 Agent ID。' }, // i18n-ignore: AI instructions
				task: { type: 'string', minLength: 10, maxLength: MAX_TASK_LENGTH, description: '自包含的子任务指令，写明范围和验收标准。' }, // i18n-ignore: AI instructions
				idempotencyKey: { type: 'string', minLength: 1, maxLength: 128, description: '同一请求重试时复用的唯一键。' }, // i18n-ignore: AI instructions
				contextRefs: { type: 'array', maxItems: MAX_CONTEXT_REFS, items: { type: 'string', minLength: 1, maxLength: MAX_CONTEXT_REF_LENGTH }, description: '可选、由宿主授权解析的上下文引用 ID。' }, // i18n-ignore: AI instructions
			},
			required: ['agentId', 'task', 'idempotencyKey'],
			additionalProperties: false,
		},
		async execute(_id, input) {
			if (!(await canDelegate(parentSession))) throw fail(t('当前对话来源不能委派子任务'), 403);
			const args = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
			assertOnlyKeys(args, new Set(['agentId', 'task', 'idempotencyKey', 'contextRefs']));
			if (typeof args.agentId !== 'string' || !AGENT_ID_PATTERN.test(args.agentId)) throw fail(t('Agent ID 格式不正确'));
			if (typeof args.task !== 'string' || args.task.trim().length < 10 || args.task.length > MAX_TASK_LENGTH || /[\u0000]/u.test(args.task)) throw fail(t('task 必须是 10 到 {count} 字符的自包含任务', { count: MAX_TASK_LENGTH }));
			if (typeof args.idempotencyKey !== 'string' || !ID_PATTERN.test(args.idempotencyKey)) throw fail(t('幂等键格式不正确'));
			const contextRefs = parseContextRefs(args.contextRefs);
			if (typeof resolveAgent !== 'function') throw fail(t('宿主没有配置可委派的 Agent'), 503);
			const agent = await resolveAgent(args.agentId);
			if (!agent) {
				const open = agents.map((entry) => entry.id).join(t('、'));
				throw fail(open ? t('没有打开叫「{id}」的 AI，能委派给：{open}', { id: args.agentId, open }) : t('这个 Agent 未启用或不可委派'), 404);
			}
			const result = await manager.start({
				parentSession,
				agent,
				task: args.task.trim(),
				idempotencyKey: args.idempotencyKey,
				contextRefs,
				...(readOnly ? { readOnly: true } : {}),
			});
			const record = taskRecord(result);
			const taskId = String(record.id ?? record.taskId ?? '');
			if (!taskId) throw new Error(t('委派管理器没有返回 task_id'));
			const waiting = record.approval === 'waiting' ? ' 这个 AI 按量计费，要等作者在面板上同意后才开始。' : ''; // i18n-ignore: AI instructions
			// The card in the panel follows the task itself (its turn's 子 AI card): nothing of it here, it has only been queued.
			return textResult(`已委派给 ${String(agent.name ?? agent.id ?? args.agentId)}，task_id=${taskId}。${waiting}父对话可以继续做别的，用 get_delegation_status 查询或等待结果（waitMs）。`, { taskId, status: String(record.status ?? 'queued') }); // i18n-ignore: AI instructions
		},
	};

	const status = {
		name: 'get_delegation_status',
		label: t('查询委派任务'),
		description: '查询当前父对话发起的子任务。可以一次查多个 task_id。不给 waitMs 立即返回现状；给 waitMs（毫秒，最多 60000）就等到其中任何一个结束、或者在等作者处理时返回，到时还没有就返回现状，可以再调用接着等。等的时候不要对作者说「还在跑」之类的话，直接再调用；有结果、或者有任务在等作者处理时再说。全部结束后按任务目标和验收标准综合结果。', // i18n-ignore: AI instructions
		parameters: {
			type: 'object',
			properties: {
				taskIds: { type: 'array', minItems: 1, maxItems: MAX_TASK_IDS, items: { type: 'string', minLength: 1, maxLength: MAX_ID_LENGTH } },
				waitMs: { type: 'integer', minimum: 0, maximum: MAX_WAIT_MS, description: '最多等多少毫秒；不给就不等。' }, // i18n-ignore: AI instructions
			},
			required: ['taskIds'],
			additionalProperties: false,
		},
		async execute(_id, input, signal) {
			assertOnlyKeys(input, new Set(['taskIds', 'waitMs']));
			const ids = input?.taskIds;
			if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_TASK_IDS || ids.some((id) => typeof id !== 'string' || !ID_PATTERN.test(id))) throw fail(t('taskIds 需要 1 到 {count} 个有效 ID', { count: MAX_TASK_IDS }));
			const waitMs = input?.waitMs;
			if (waitMs !== undefined && (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > MAX_WAIT_MS)) throw fail(t('waitMs 要是 0 到 {max} 的整数', { max: MAX_WAIT_MS }));
			const unique = [...new Set(ids)];
			const records = await manager.wait(unique, parentSession.id, waitMs, signal instanceof AbortSignal ? signal : undefined);
			if (records.some((record) => !record)) throw fail(t('有委派任务不存在或不属于当前对话'), 404);
			const normalized = records.map((record) => taskRecord(record));
			const summaries = normalized.map((record) => ({
				taskId: String(record.id ?? record.taskId),
				agentId: String(record.agentId ?? ''),
				task: String(record.task ?? ''),
				status: String(record.status ?? 'unknown'),
				...(record.status === 'blocked' ? { note: '在等作者处理（批准或回答）：告诉作者去面板上处理，再接着等。' } : {}), // i18n-ignore: AI instructions
				...(record.approval === 'waiting' ? { note: '这个 AI 按量计费，在等作者同意后才开始。' } : {}), // i18n-ignore: AI instructions
				...(record.result ? { result: String(record.result).slice(-6000) } : {}),
				...(record.error ? { error: String(record.error).slice(-2000) } : {}),
				...(record.errorKind && record.status !== 'completed' ? { errorKind: String(record.errorKind) } : {}),
				...(record.retryOf ? { retryOf: String(record.retryOf) } : {}),
				...(record.retriedBy ? { retriedBy: String(record.retriedBy) } : {}),
			}));
			return textResult(JSON.stringify(summaries), { tasks: summaries });
		},
	};

	const cancel = {
		name: 'cancel_delegation',
		label: t('取消委派任务'),
		description: '取消当前父对话发起的一个运行中子任务。只能取消属于当前父对话的 task_id。', // i18n-ignore: AI instructions
		parameters: {
			type: 'object',
			properties: { taskId: { type: 'string', minLength: 1, maxLength: MAX_ID_LENGTH } },
			required: ['taskId'],
			additionalProperties: false,
		},
		async execute(_id, input) {
			assertOnlyKeys(input, new Set(['taskId']));
			const taskId = input?.taskId;
			if (typeof taskId !== 'string' || !ID_PATTERN.test(taskId)) throw fail(t('taskId 格式不正确'));
			const result = await manager.cancel(taskId, parentSession.id);
			if (!result) throw fail(t('委派任务不存在、不属于当前对话，或已经结束'), 404);
			const record = result === true ? { id: taskId, status: 'cancelled' } : taskRecord(result);
			return textResult(t('已请求取消 task_id={id}。', { id: taskId }), { taskId, status: String(record.status ?? 'cancelled') });
		},
	};

	return [delegate, status, cancel];
}
