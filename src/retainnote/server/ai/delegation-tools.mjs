import { t } from '@blog/i18n/index.mjs';

const MAX_TASK_LENGTH = 4000;
const MAX_CONTEXT_REFS = 8;
const MAX_CONTEXT_REF_LENGTH = 200;
const MAX_TASK_IDS = 16;
const MAX_ID_LENGTH = 128;

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/u;
const AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
const resultText = (value) => {
	if (typeof value === 'string') return value;
	if (value && typeof value === 'object') {
		if (typeof value.text === 'string') return value.text;
		try {
			return JSON.stringify(value);
		} catch {
			return '';
		}
	}
	return '';
};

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

function snapshotMessage(record) {
	const messages = [];
	const steps = Array.isArray(record.steps) ? record.steps : Array.isArray(record.progress) ? record.progress : [];
	if (steps.length) {
		const content = steps.slice(-40).map((step, index) => ({
			type: 'toolCall',
			id: String(step.id ?? `delegation-${record.id}-${index}`),
			name: String(step.name ?? 'task'),
			arguments: typeof step.arguments === 'object' && step.arguments ? step.arguments : {},
		}));
		messages.push({ role: 'assistant', content });
	}
	const result = resultText(record.result);
	if (result.trim()) {
		messages.push({ role: 'assistant', content: [{ type: 'text', text: result.slice(-6000) }] });
	}
	return messages;
}

function subagentSnapshot(record) {
	const status = record.status;
	const running = ['queued', 'starting', 'running', 'blocked', 'recovering', 'cancelling'].includes(status);
	const failed = status === 'failed' || status === 'cancelled' || status === 'interrupted';
	const messages = snapshotMessage(record);
	return {
		agent: String(record.agentName ?? record.agentId ?? 'agent'),
		task: String(record.task ?? ''),
		exitCode: running ? -1 : failed ? 1 : 0,
		stopReason: failed ? 'error' : status === 'completed' ? 'end_turn' : undefined,
		errorMessage: failed ? String(record.error ?? status).slice(-2000) : undefined,
		messages,
		usage: {
			input: Number(record.tokensInput) || 0,
			output: Number(record.tokensOutput) || 0,
			cost: Number(record.cost) || 0,
		},
	};
}

function textResult(message, details) {
	return {
		content: [{ type: 'text', text: message }],
		details,
	};
}

/**
 * The Pi tools for asynchronous Agent delegation. The host supplies the
 * enabled-Agent resolver and the manager. Parent identity is always taken
 * from the server-owned session object, never from model input.
 *
 * @param {{ manager: { start(input: object): Promise<any>, get(id: string, parentId: string): Promise<any>, list(parentId: string): Promise<any[]>, cancel(id: string, parentId: string): Promise<any> }, parentSession: { id: string }, resolveAgent?: (id: string) => unknown }} options
 */
export function createDelegationTools({ manager, parentSession, resolveAgent, canDelegate = () => true }) {
	if (!manager || typeof parentSession?.id !== 'string' || !parentSession.id) throw new TypeError(t('委派工具需要任务管理器和父对话'));

	const delegate = {
		name: 'delegate_to_agent',
		label: t('委派子任务'),
		description: '把互不冲突、可独立验收的小任务并行委派给已启用的 Agent。任务会在独立对话中运行，此工具立即返回 task_id，不会等待完成。每项任务都要写成自包含指令，明确目标、范围、验收标准；父对话内容不会自动共享。只传需要的 contextRefs。委派后继续其他工作，再用 get_delegation_status 查询和汇总结果。每个子任务只返回简洁结论和必要引用，不要要求复制大段文件内容。', // i18n-ignore: AI instructions
		parameters: {
			type: 'object',
			properties: {
				agentId: { type: 'string', minLength: 1, maxLength: 64, description: '宿主已启用的 Agent ID。' }, // i18n-ignore: AI instructions
				task: { type: 'string', minLength: 10, maxLength: MAX_TASK_LENGTH, description: '自包含的子任务指令，写明范围和验收标准。' }, // i18n-ignore: AI instructions
				idempotencyKey: { type: 'string', minLength: 1, maxLength: 128, description: '同一请求重试时复用的唯一键。' }, // i18n-ignore: AI instructions
				contextRefs: { type: 'array', maxItems: MAX_CONTEXT_REFS, items: { type: 'string', minLength: 1, maxLength: MAX_CONTEXT_REF_LENGTH }, description: '可选、由宿主授权解析的上下文引用 ID。' }, // i18n-ignore: AI instructions
			},
			required: ['agentId', 'task', 'idempotencyKey'],
			additionalProperties: false,
		},
		async execute(_id, input) {
			if (!canDelegate(parentSession)) throw fail(t('当前对话来源不能委派子任务'), 403);
			const args = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
			assertOnlyKeys(args, new Set(['agentId', 'task', 'idempotencyKey', 'contextRefs']));
			if (typeof args.agentId !== 'string' || !AGENT_ID_PATTERN.test(args.agentId)) throw fail(t('Agent ID 格式不正确'));
			if (typeof args.task !== 'string' || args.task.trim().length < 10 || args.task.length > MAX_TASK_LENGTH || /[\u0000]/u.test(args.task)) throw fail(t('task 必须是 10 到 {count} 字符的自包含任务', { count: MAX_TASK_LENGTH }));
			if (typeof args.idempotencyKey !== 'string' || !ID_PATTERN.test(args.idempotencyKey)) throw fail(t('幂等键格式不正确'));
			const contextRefs = parseContextRefs(args.contextRefs);
			if (typeof resolveAgent !== 'function') throw fail(t('宿主没有配置可委派的 Agent'), 503);
			const agent = await resolveAgent(args.agentId);
			if (!agent) throw fail(t('这个 Agent 未启用或不可委派'), 403);
			const result = await manager.start({
				parentSession,
				agent,
				task: args.task.trim(),
				idempotencyKey: args.idempotencyKey,
				contextRefs,
			});
			const record = taskRecord(result);
			const taskId = String(record.id ?? record.taskId ?? '');
			if (!taskId) throw new Error(t('委派管理器没有返回 task_id'));
			return textResult(t('已委派给 {name}，task_id={id}。父对话继续处理其他工作，稍后用 get_delegation_status 查询。', { name: String(agent.name ?? agent.id ?? args.agentId), id: taskId }), {
				mode: 'parallel',
				results: [subagentSnapshot({ ...record, id: taskId, agentId: record.agentId ?? args.agentId, agentName: record.agentName ?? agent.name, task: record.task ?? args.task.trim() })],
				taskId,
			});
		},
	};

	const status = {
		name: 'get_delegation_status',
		label: t('查询委派任务'),
		description: '查询当前父对话发起的子任务。可以一次查多个 task_id；运行中时继续做其他工作，稍后再查；全部结束后按任务目标和验收标准综合结果。', // i18n-ignore: AI instructions
		parameters: {
			type: 'object',
			properties: {
				taskIds: { type: 'array', minItems: 1, maxItems: MAX_TASK_IDS, items: { type: 'string', minLength: 1, maxLength: MAX_ID_LENGTH } },
			},
			required: ['taskIds'],
			additionalProperties: false,
		},
		async execute(_id, input) {
			assertOnlyKeys(input, new Set(['taskIds']));
			const ids = input?.taskIds;
			if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_TASK_IDS || ids.some((id) => typeof id !== 'string' || !ID_PATTERN.test(id))) throw fail(t('taskIds 需要 1 到 {count} 个有效 ID', { count: MAX_TASK_IDS }));
			const unique = [...new Set(ids)];
			const records = await Promise.all(unique.map((id) => manager.get(id, parentSession.id)));
			if (records.some((record) => !record)) throw fail(t('有委派任务不存在或不属于当前对话'), 404);
			const normalized = records.map((record) => taskRecord(record));
			const summaries = normalized.map((record) => ({
				taskId: String(record.id ?? record.taskId),
				agentId: String(record.agentId ?? ''),
				task: String(record.task ?? ''),
				status: String(record.status ?? 'unknown'),
				...(record.result ? { result: String(record.result).slice(-6000) } : {}),
				...(record.error ? { error: String(record.error).slice(-2000) } : {}),
			}));
			return textResult(JSON.stringify(summaries), {
				mode: 'parallel',
				results: normalized.map(subagentSnapshot),
				tasks: summaries,
			});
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
			return textResult(t('已请求取消 task_id={id}。', { id: taskId }), {
				mode: 'parallel',
				results: [subagentSnapshot({ ...record, id: taskId, status: record.status ?? 'cancelled' })],
			});
		},
	};

	return [delegate, status, cancel];
}
