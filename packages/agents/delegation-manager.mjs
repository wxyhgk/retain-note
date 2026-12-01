import { randomUUID } from 'node:crypto';

import { t } from '@blog/i18n/index.mjs';

const DEFAULT_MAX_CHILDREN = 4;
const DEFAULT_MAX_DEPTH = 2;
const MAX_STARTING = 2;
const MAX_STARTING_PER_AGENT = 1;
const STARTUP_TIMEOUT = 60_000;
const TASK_MAX = 12_000;
const CONTEXT_REFS_MAX = 8;
const CONTEXT_TEXT_MAX = 24_000;
const RESULT_MAX = 8_000;
const ERROR_MAX = 2_000;
const ACTIVE = new Set(['queued', 'running', 'blocked']);
const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/**
 * Runs child Agent sessions for a parent conversation. A delegated task is
 * persisted before the child is launched, and a retry with the same key never
 * starts a second child. The child receives only its task and explicitly
 * resolved context references, not the parent's transcript.
 */
export class DelegationManager {
	#queued = new Map();
	#launches = new Map();
	#children = new Map();
	#cancelled = new Set();
	#finishing = new Set();
	#parentTails = new Map();
	#taskTails = new Map();
	#closed = false;

	/**
	 * @param {{
	 *   sessions: import('./agent-sessions.mjs').AgentSessions,
	 *   store: { create(record: object): Promise<object>, get(id: string, parentId?: string): Promise<object | null>, list(parentId?: string): Promise<object[]>, update(id: string, parentId: string, patch: object): Promise<object> },
	 *   startAgent: (agent: object, options: { shellSandbox: boolean }) => Promise<{ agent: object, cwd?: string, slug?: string | null, env?: Record<string, string>, models?: object | null, shellSandbox?: boolean }>,
	 *   resolveContextRefs?: (refs: string[], parent: object) => Promise<string | string[]>,
	 *   wakeSession?: (id: string) => Promise<import('./agent-session.mjs').AgentSession>,
	 *   maxChildren?: number,
	 *   maxDepth?: number,
	 *   startupTiming?: ((event: { traceId: string, agentId: string, stage: string, durationMs: number, outcome: string }) => void) | null,
	 *   now?: () => string,
	 *   makeId?: () => string,
	 * }} options
	 */
	constructor({ sessions, store, startAgent, resolveContextRefs, wakeSession, maxChildren = DEFAULT_MAX_CHILDREN, maxDepth = DEFAULT_MAX_DEPTH, startupTiming = null, now = () => new Date().toISOString(), makeId = randomUUID }) {
		if (!sessions || !store || typeof startAgent !== 'function') throw new TypeError('DelegationManager needs sessions, store and startAgent');
		if (!Number.isInteger(maxChildren) || maxChildren < 1 || !Number.isInteger(maxDepth) || maxDepth < 1) throw new TypeError('Delegation limits must be positive integers');
		this.sessions = sessions;
		this.store = store;
		this.startAgent = startAgent;
		this.resolveContextRefs = resolveContextRefs;
		this.wakeSession = wakeSession;
		this.maxChildren = maxChildren;
		this.maxDepth = maxDepth;
		this.startupTiming = startupTiming;
		this.now = now;
		this.makeId = makeId;
	}

	/**
	 * Creates a durable task and returns without waiting for the child Agent to
	 * finish. Child startup and the actual prompt run in the background.
	 * @param {{ parentSession: object, agent: { id: string }, task: string, idempotencyKey: string, contextRefs?: string[] }} input
	 */
	async start({ parentSession, agent, task, idempotencyKey, contextRefs = [] }) {
		const parentConversationId = parentSession?.id;
		if (typeof parentConversationId !== 'string' || !parentConversationId) throw fail(t('缺少父对话'));
		if (!agent || typeof agent.id !== 'string' || !agent.id) throw fail(t('目标 Agent 无效'));
		const cleanTask = typeof task === 'string' ? task.trim() : '';
		if (!cleanTask || cleanTask.length > TASK_MAX) throw fail(t('任务必须是 1 到 {max} 个字符', { max: TASK_MAX }));
		if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 180) throw fail(t('缺少有效的幂等键'));
		const refs = validateContextRefs(contextRefs);

		return this.#withParentLock(parentConversationId, async () => {
			if (this.#closed) throw fail(t('委派服务正在停止'), 503);
			const records = await this.store.list(parentConversationId);
			const existing = records.find((record) => record.idempotencyKey === idempotencyKey);
			if (existing) {
				assertSameRequest(existing, { agentId: agent.id, task: cleanTask, contextRefs: refs });
				if (this.#launches.has(existing.id) || this.#queued.has(existing.id)) return existing;
				if (existing.status === 'queued' && !existing.childConversationId) {
					return this.#markInterrupted(existing, t('服务在子 Agent 创建前中断；为避免重复执行，请明确发起一个新委派。'));
				}
				if (ACTIVE.has(existing.status) && existing.childConversationId) void this.#reattach(existing);
				return existing;
			}

			const all = await this.store.list();
			const parentTask = all.find((record) => record.childConversationId === parentConversationId);
			const depth = (Number(parentTask?.depth) || 0) + 1;
			if (depth > this.maxDepth) throw fail(t('委派最多嵌套 {depth} 层', { depth: this.maxDepth }), 409);
			const activeChildren = records.filter((record) => ACTIVE.has(record.status)).length;
			if (activeChildren >= this.maxChildren) throw fail(t('一个对话最多同时运行 {count} 个委派任务', { count: this.maxChildren }), 429);

			const at = this.now();
			const requestedId = this.makeId();
			const record = await this.store.create({
				id: requestedId,
				parentConversationId,
				childConversationId: null,
				agentId: agent.id,
				task: cleanTask,
				contextRefs: refs,
				depth,
				status: 'queued',
				createdAt: at,
				updatedAt: at,
				startedAt: null,
				endedAt: null,
				idempotencyKey: idempotencyKey.trim(),
				result: '',
				error: '',
			});
			// The store may return an existing record after a concurrent/idempotent
			// create. Never relaunch it unless this manager created the task above.
			if (record.id !== requestedId || this.#closed) return record;
			this.#queued.set(record.id, { record, parentSession, agent, queuedAt: performance.now() });
			this.#startQueued();
			return record;
		});
	}

	async get(id, parentConversationId) {
		return this.store.get(id, parentConversationId);
	}

	async list(parentConversationId) {
		if (typeof parentConversationId !== 'string' || !parentConversationId) throw fail(t('缺少父对话'));
		return this.store.list(parentConversationId);
	}

	async listEvents(id, parentConversationId, options) {
		if (typeof id !== 'string' || !id || typeof parentConversationId !== 'string' || !parentConversationId) {
			throw fail(t('缺少委派任务或父对话'));
		}
		return this.store.listEvents(id, parentConversationId, options);
	}

	async cancel(id, parentConversationId) {
		return this.#withTaskLock(id, async () => {
			const record = await this.store.get(id, parentConversationId);
			if (!record) throw fail(t('没有这个委派任务'), 404);
			if (!ACTIVE.has(record.status)) return record;
			this.#cancelled.add(id);
			const updated = await this.store.update(id, parentConversationId, { status: 'cancelled', endedAt: this.now(), error: '' });
			const waiting = this.#queued.get(id);
			if (waiting) {
				this.#queued.delete(id);
				this.#reportQueueWait(waiting, 'cancelled');
			}
			this.#launches.get(id)?.abort.abort();
			const child = this.#children.get(id)?.session;
			if (child?.state === 'running') child.cancel();
			else if (child?.state === 'idle') child.close();
			if (!this.#launches.has(id)) this.#cancelled.delete(id);
			return updated;
		});
	}

	/** Reconnects to existing child conversations; it never creates a replacement child. */
	async recover() {
		const records = await this.store.list();
		for (const record of records) {
			if (!ACTIVE.has(record.status)) continue;
			if (!record.childConversationId) {
				await this.#markInterrupted(record, t('服务在子 Agent 创建前中断；任务没有自动重新执行。'));
				continue;
			}
			await this.#reattach(record);
		}
	}

	/** Drops in-memory launch work and observers, leaving durable records for recovery. */
	close() {
		this.#closed = true;
		this.#queued.clear();
		for (const { abort } of this.#launches.values()) abort.abort();
		for (const child of this.#children.values()) child.unsubscribe();
		this.#children.clear();
	}

	#startQueued() {
		if (this.#closed) return;
		for (const [id, waiting] of this.#queued) {
			if (this.#launches.size >= MAX_STARTING) break;
			if (this.#cancelled.has(id)) continue;
			const starting = [...this.#launches.values()].filter(({ agentId }) => agentId === waiting.agent.id).length;
			if (starting >= MAX_STARTING_PER_AGENT) continue;
			this.#queued.delete(id);
			const abort = new AbortController();
			this.#launches.set(id, { agentId: waiting.agent.id, abort });
			this.#reportQueueWait(waiting, 'started');
			const finished = () => {
				this.#launches.delete(id);
				this.#cancelled.delete(id);
				this.#startQueued();
			};
			void this.#launch(waiting.record, waiting.parentSession, waiting.agent, abort.signal).then(finished, finished);
		}
	}

	#reportQueueWait({ record, queuedAt }, outcome) {
		try {
			this.startupTiming?.({
				traceId: record.id,
				agentId: record.agentId,
				stage: 'queue_wait',
				durationMs: performance.now() - queuedAt,
				outcome,
			});
		} catch {
			// Timing is advisory.
		}
	}

	async #launch(record, parentSession, agent, signal) {
		const parentId = record.parentConversationId;
		let child = null;
		try {
			const context = await this.#context(record.contextRefs ?? [], parentSession);
			if (this.#closed || this.#cancelled.has(record.id)) return;
			const launch = await this.startAgent(agent, { shellSandbox: Boolean(parentSession.shellSandbox) });
			if (this.#closed || this.#cancelled.has(record.id)) return;
			if (!launch?.agent || launch.agent.id !== record.agentId) throw fail(t('Agent 启动配置与委派目标不匹配'), 409);
			if (parentSession.shellSandbox && !launch.shellSandbox) throw fail(t('目标 Agent 无法继承当前对话的命令沙箱，已拒绝委派'), 403);
			child = await this.sessions.start({
				...launch,
				cwd: parentSession.cwd,
				slug: parentSession.slug ?? null,
				shellSandbox: Boolean(launch.shellSandbox),
				listed: true,
				signal: AbortSignal.any([signal, AbortSignal.timeout(STARTUP_TIMEOUT)]),
			});
			if (this.#closed || this.#cancelled.has(record.id)) {
				if (child.state === 'running') child.cancel();
				else child.close();
				return;
			}
			const at = this.now();
			const attached = await this.#withTaskLock(record.id, async () => {
				const current = await this.store.get(record.id, parentId);
				if (!current || !ACTIVE.has(current.status) || this.#closed || this.#cancelled.has(record.id)) return false;
				await this.store.update(record.id, parentId, { childConversationId: child.id, status: 'running', startedAt: at });
				return true;
			});
			if (!attached || this.#closed || this.#cancelled.has(record.id)) {
				if (child.state === 'running') child.cancel();
				else child.close();
				return;
			}
			this.#watch(record.id, parentId, child);
			child.prompt(delegatedPrompt(record.task, context));
			void this.#observe(record.id, parentId, child).catch(() => {});
		} catch (error) {
			if (this.#closed || this.#cancelled.has(record.id)) return;
			if (child && child.state === 'idle') child.close();
			await this.#withTaskLock(record.id, async () => {
				const current = await this.store.get(record.id, parentId);
				if (!current || !ACTIVE.has(current.status) || this.#cancelled.has(record.id)) return;
				await this.store.update(record.id, parentId, {
					status: 'failed', endedAt: this.now(),
					error: limitText(error?.message ?? String(error), ERROR_MAX),
				});
			});
		}
	}

	async #context(refs, parentSession) {
		if (!refs.length) return '';
		if (typeof this.resolveContextRefs !== 'function') throw fail(t('当前没有可用的委派上下文解析器'), 403);
		const resolved = await this.resolveContextRefs(refs, parentSession);
		const text = Array.isArray(resolved) ? resolved.filter((item) => typeof item === 'string').join('\n\n') : resolved;
		if (typeof text !== 'string') throw fail(t('委派上下文格式无效'));
		return limitText(text, CONTEXT_TEXT_MAX);
	}

	#watch(id, parentId, session) {
		this.#children.get(id)?.unsubscribe();
		const unsubscribe = session.subscribe(() => { void this.#observe(id, parentId, session).catch(() => {}); });
		this.#children.set(id, { session, unsubscribe });
	}

	async #observe(id, parentId, session) {
		if (this.#cancelled.has(id)) return;
		const record = await this.store.get(id, parentId);
		if (!record || !ACTIVE.has(record.status)) return;
		if (session.state === 'starting') return;
		const blocked = session.items.some((item) => (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer));
		if (blocked) {
			if (record.status !== 'blocked') await this.#setActiveStatus(id, parentId, 'blocked');
			return;
		}
		if (session.state === 'running') {
			if (record.status === 'blocked') await this.#setActiveStatus(id, parentId, 'running');
			return;
		}
		const turn = session.items.findLast((item) => item.kind === 'user' && !item.steer)?.turn;
		if (!turn?.endedAt) {
			if (['failed', 'closed'].includes(session.state)) await this.#finish(id, parentId, 'interrupted', '', 'child session stopped before completing its task');
			return;
		}
		const result = session.items.filter((item) => item.kind === 'message').at(-1)?.text ?? '';
		if (turn.ended === 'done') await this.#finish(id, parentId, 'completed', result, '');
		else if (turn.ended === 'stopped') await this.#finish(id, parentId, this.#cancelled.has(id) ? 'cancelled' : 'interrupted', result, '');
		else {
			const error = session.items.filter((item) => item.kind === 'error').at(-1)?.message ?? 'child Agent failed';
			await this.#finish(id, parentId, 'failed', result, error);
		}
	}

	async #finish(id, parentId, status, result, error) {
		if (this.#finishing.has(id)) return;
		this.#finishing.add(id);
		try {
			await this.#withTaskLock(id, async () => {
				const record = await this.store.get(id, parentId);
				if (!record || !ACTIVE.has(record.status)) return;
				await this.store.update(id, parentId, {
					status,
					result: limitText(result, RESULT_MAX),
					error: limitText(error, ERROR_MAX),
					endedAt: this.now(),
				});
				const child = this.#children.get(id);
				child?.unsubscribe();
				this.#children.delete(id);
				this.#cancelled.delete(id);
			});
		} finally {
			this.#finishing.delete(id);
		}
	}

	async #setActiveStatus(id, parentId, status) {
		return this.#withTaskLock(id, async () => {
			const record = await this.store.get(id, parentId);
			if (!record || !ACTIVE.has(record.status) || record.status === status || this.#cancelled.has(id)) return record;
			return this.store.update(id, parentId, { status });
		});
	}

	async #reattach(record) {
		if (this.#children.has(record.id)) return;
		if (typeof this.wakeSession !== 'function') {
			await this.#markInterrupted(record, t('重启后无法安全唤醒原子 Agent 会话；任务没有重新执行。'));
			return;
		}
		try {
			const child = await this.wakeSession(record.childConversationId);
			const lastAsked = child.items.findLast((item) => item.kind === 'user' && !item.steer);
			if (child.state === 'idle' && !lastAsked?.turn?.endedAt) {
				await this.#markInterrupted(record, t('子 Agent 会话没有保存完整的委派结果；任务没有重新执行。'));
				return;
			}
			this.#watch(record.id, record.parentConversationId, child);
			await this.#observe(record.id, record.parentConversationId, child);
		} catch (error) {
			await this.#markInterrupted(record, limitText(error?.message ?? t('原子 Agent 会话无法恢复；任务没有重新执行。'), ERROR_MAX));
		}
	}

	async #markInterrupted(record, error) {
		return this.#withTaskLock(record.id, async () => {
			const current = await this.store.get(record.id, record.parentConversationId);
			if (!current || !ACTIVE.has(current.status)) return current;
			return this.store.update(record.id, record.parentConversationId, { status: 'interrupted', endedAt: this.now(), error });
		});
	}

	async #withParentLock(parentId, operation) {
		return this.#withLock(this.#parentTails, parentId, operation);
	}

	async #withTaskLock(taskId, operation) {
		return this.#withLock(this.#taskTails, taskId, operation);
	}

	async #withLock(tails, key, operation) {
		const previous = tails.get(key) ?? Promise.resolve();
		let release;
		const current = new Promise((resolve) => { release = resolve; });
		const tail = previous.then(() => current);
		tails.set(key, tail);
		await previous;
		try {
			return await operation();
		} finally {
			release();
			if (tails.get(key) === tail) tails.delete(key);
		}
	}
}

function validateContextRefs(value) {
	if (!Array.isArray(value) || value.length > CONTEXT_REFS_MAX || value.some((ref) => typeof ref !== 'string' || !ref.trim() || ref.length > 512)) throw fail(t('上下文引用最多 {count} 项，每项不能超过 512 个字符', { count: CONTEXT_REFS_MAX }));
	return value.map((ref) => ref.trim());
}

function assertSameRequest(record, { agentId, task, contextRefs }) {
	if (record.agentId !== agentId || record.task !== task || JSON.stringify(record.contextRefs ?? []) !== JSON.stringify(contextRefs)) throw fail(t('幂等键已经用于不同的委派请求'), 409);
}

function delegatedPrompt(task, context) {
	return [
		'你是 RetainNote 的委派子 Agent。请独立完成下面的任务，并在结束时给出简洁、可验证的结果。你看不到父对话的历史，只能使用明确提供的任务与上下文。', // i18n-ignore: for the AI
		`任务\n${task}`, // i18n-ignore: for the AI
		context ? `明确提供的上下文\n${context}` : '', // i18n-ignore: for the AI
	].filter(Boolean).join('\n\n');
}

function limitText(value, max) {
	const text = String(value ?? '').trim();
	return text.length > max ? `${text.slice(0, max)}…` : text;
}
