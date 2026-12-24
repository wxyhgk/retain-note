import { randomUUID } from 'node:crypto';

import { t } from '@blog/i18n/index.mjs';
import { READ_ONLY_ENV } from './inline-ai.mjs';
import { serviceTrouble } from './trouble-kinds.mjs';
import { DelegationHandoff } from './delegation-handoff.mjs';

const DEFAULT_MAX_CHILDREN = 4;
/** All parents together: no more than so many 子 AI at once (each an agent's process, 100–300 MB). */
const DEFAULT_MAX_ACTIVE = 6;
/** A task's tokens past this (what its turns used, or its context now): stopped, said why. */
const DEFAULT_MAX_TOKENS = 400_000;
/** The longest a status check waits (get_delegation_status's waitMs). */
const WAIT_MAX = 60_000;
/** A read-only task's agent is put in its read-only mode where it has one (as 问问's: inline-ai.mjs). */
const READ_ONLY_MODES = ['plan', 'read-only'];
const DEFAULT_MAX_DEPTH = 2;
const MAX_STARTING = 2;
const MAX_STARTING_PER_AGENT = 1;
/**
 * The longest a child's agent may take to start. A conversation of the panel's is waited on as long as it takes; a
 * child's is not waited on for ever, but long enough for an AI started by npx or uvx the first time (downloaded,
 * built: Qwen Code, DeepSeek Harness). Meanwhile its task says it is starting (`phase`), not failed.
 */
const STARTUP_TIMEOUT = 10 * 60_000;
/** Two tasks this alike (their characters' pairs, Dice's coefficient) are the same task said again. */
const SAME_TASK = 0.9;
/** Those a failed, stopped or cut-off task can be tried again from (retry). */
const RETRIABLE = new Set(['failed', 'interrupted', 'cancelled']);
const TASK_MAX = 12_000;
const CONTEXT_REFS_MAX = 8;
const CONTEXT_TEXT_MAX = 24_000;
const RESULT_MAX = 8_000;
const ERROR_MAX = 2_000;
const ACTIVE = new Set(['queued', 'running', 'blocked']);
export const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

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
	/** Tasks of a paid AI an AI delegated, waiting for the author's yes (askFirst): launched once approved. */
	#awaiting = new Map();
	/** Those told each change of a task (the panel's card, a status check waiting). */
	#listeners = new Set();
	/** The leave and questions a read-only task's child asked, refused already. */
	#refused = new Set();
	#closed = false;

	/**
	 * @param {{
	 *   sessions: import('./agent-sessions.mjs').AgentSessions,
	 *   store: { create(record: object): Promise<object>, get(id: string, parentId?: string): Promise<object | null>, list(parentId?: string): Promise<object[]>, update(id: string, parentId: string, patch: object): Promise<object> },
	 *   startAgent: (agent: object, options: { shellSandbox: boolean, model?: string, service?: string }) => Promise<{ agent: object, cwd?: string, slug?: string | null, env?: Record<string, string>, models?: object | null, shellSandbox?: boolean }>,
	 *   resolveContextRefs?: (refs: string[], parent: object) => Promise<string | string[]>,
	 *   wakeSession?: (id: string, options?: { readOnly?: boolean }) => Promise<import('./agent-session.mjs').AgentSession>,
	 *   canHandoff?: (session: object) => Promise<boolean> | boolean,
	 *   maxChildren?: number,
	 *   maxDepth?: number,
	 *   maxActive?: number,
	 *   maxTokens?: number,
	 *   askFirst?: ((agent: object) => Promise<boolean> | boolean) | null,
	 *   allDone?: ((parentId: string, parentItemId: string | null, records: object[]) => void) | null,
	 *   startupTiming?: ((event: { traceId: string, agentId: string, stage: string, durationMs: number, outcome: string }) => void) | null,
	 *   startupTimeout?: number,
	 *   now?: () => string,
	 *   makeId?: () => string,
	 * }} options
	 */
	constructor({ sessions, store, startAgent, resolveContextRefs, wakeSession, canHandoff = () => false, maxChildren = DEFAULT_MAX_CHILDREN, maxDepth = DEFAULT_MAX_DEPTH, maxActive = DEFAULT_MAX_ACTIVE, maxTokens = DEFAULT_MAX_TOKENS, askFirst = null, allDone = null, startupTiming = null, startupTimeout = STARTUP_TIMEOUT, now = () => new Date().toISOString(), makeId = randomUUID }) {
		if (!sessions || !store || typeof startAgent !== 'function') throw new TypeError('DelegationManager needs sessions, store and startAgent');
		if (!Number.isInteger(maxChildren) || maxChildren < 1 || !Number.isInteger(maxDepth) || maxDepth < 1) throw new TypeError('Delegation limits must be positive integers');
		if (!Number.isInteger(maxActive) || maxActive < 1 || !Number.isFinite(maxTokens) || maxTokens < 1) throw new TypeError('Delegation limits must be positive integers');
		this.maxActive = maxActive;
		this.maxTokens = maxTokens;
		this.askFirst = askFirst;
		this.allDone = allDone;
		this.sessions = sessions;
		this.store = store;
		this.startAgent = startAgent;
		this.resolveContextRefs = resolveContextRefs;
		this.wakeSession = wakeSession;
		this.maxChildren = maxChildren;
		this.maxDepth = maxDepth;
		this.startupTiming = startupTiming;
		this.startupTimeout = startupTimeout;
		this.now = now;
		this.makeId = makeId;
		this.handoff = new DelegationHandoff({
			store, sessions, wake: wakeSession, allowed: canHandoff,
			update: (id, parent, patch) => this.#update(id, parent, patch),
			lock: (parent, work) => this.#withParentLock(parent, work),
		});
	}

	/**
	 * Creates a durable task and returns without waiting for the child Agent to
	 * finish. Child startup and the actual prompt run in the background.
	 * `origin`: who delegated it (an AI by its tool, or the author: 同时问几个 AI); `readOnly`: its child only reads
	 * (RETAINNOTE_READ_ONLY, its read-only mode, what it asks leave for refused); `model`: the model its child is to use
	 * (its value, its name). The parent's turn it is given in (what the author said last) is kept with it.
	 *
	 * Any AI may delegate to any other (or to another of its own kind, side by side), its 子 AI on again, but:
	 * - no deeper than `maxDepth` (a 子 AI at the deepest is told it cannot);
	 * - a 子 AI does not hand work back up its chain: none of the AIs above it (its own kind included) is delegated to
	 *   again from below (open-vetta ADR-0141's idea: the edge that would close into an echo is cut, Apache-2.0), nor is
	 *   the task it was given passed on as it is, nor the same task given twice to one AI at once;
	 * - one that only reads delegates only reading (`readOnly` of the task it is, or of the parent session).
	 * `retryOf`: the task this one tries again (retry); `parentItemId`: the turn it belongs to, when not the last.
	 * @param {{ parentSession: object, agent: { id: string, name?: string }, task: string, role?: string, idempotencyKey: string, contextRefs?: string[], origin?: 'agent' | 'author', readOnly?: boolean, model?: { value: string, name?: string } | null, retryOf?: string | null, parentItemId?: string | null, reviewOf?: string[], followUpOf?: string }} input
	 */
	async start({ parentSession, agent, task, role, idempotencyKey, contextRefs = [], origin = 'agent', readOnly = false, model = null, retryOf = null, parentItemId: turnOf = undefined, reviewOf = undefined, followUpOf }) {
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
			const all = await this.store.list();
			const chain = chainAbove(all, parentConversationId);
			const parentTask = chain[0] ?? null;
			const onlyReads = readOnly === true || parentTask?.readOnly === true || parentSession.readOnly === true;
			const existing = records.find((record) => record.idempotencyKey === idempotencyKey);
			if (existing) {
				if (existing.followUpOf !== followUpOf) throw fail(t('幂等键已经用于不同的委派请求'), 409);
				assertSameRequest(existing, { agentId: agent.id, task: cleanTask, role, contextRefs: refs, model: model?.value || null, readOnly: onlyReads });
				if (this.#launches.has(existing.id) || this.#queued.has(existing.id) || this.#awaiting.has(existing.id)) return existing;
				if (existing.status === 'queued' && !existing.childConversationId) {
					return this.#markInterrupted(existing, t('服务在子 Agent 创建前中断；为避免重复执行，请明确发起一个新委派。'));
				}
				if (ACTIVE.has(existing.status) && existing.childConversationId) void this.#reattach(existing);
				return existing;
			}

			if (parentTask?.status === 'cancelled') throw fail(t('上级任务已取消'), 409);
			if (followUpOf) {
				const previous = records.find((row) => row.id === followUpOf);
				if (!previous?.childConversationId || previous.status !== 'completed' || previous.agentId !== agent.id
					|| Boolean(previous.readOnly) !== onlyReads || previous.parentItemId !== turnOf || origin !== 'author') {
					throw fail(t('只能追问这个对话下已完成的原任务'), 409);
				}
				if (records.some((row) => row.followUpOf === previous.id && (ACTIVE.has(row.status) || row.status === 'completed' || (!retryOf && row.childConversationId)))) {
					throw fail(t('已有后续任务，请在最新回答上继续追问'), 409);
				}
			}
			const depth = (Number(parentTask?.depth) || 0) + 1;
			if (depth > this.maxDepth) throw coded(t('你已经是第 {depth} 层的子 AI，委派最多 {max} 层：不能再派给别的 AI，自己把任务做完', { depth: depth - 1, max: this.maxDepth }), 409, 'delegation-depth');
			if (origin === 'agent' && parentTask) {
				// Up the chain: the AIs it was handed down from, and its own.
				const above = new Set([parentSession.agent?.id, ...chain.flatMap((record) => [record.agentId, record.parentAgentId])].filter(Boolean));
				if (above.has(agent.id)) throw coded(t('「{name}」已经在这条委派链上（派给你的就是它或它的上一层）：不要派回去，自己做完，或者派给链上没有的 AI', { name: String(agent.name ?? agent.id) }), 409, 'delegation-cycle');
				if (similarTasks(cleanTask, parentTask.task)) throw coded(t('这就是派给你的任务：不要原样转派，自己做，或者只把其中一部分派出去'), 409, 'delegation-same-task');
			}
			if (origin === 'agent') {
				const twice = records.find((record) => ACTIVE.has(record.status) && record.agentId === agent.id && similarTasks(cleanTask, record.task));
				if (twice) throw coded(t('已经派给「{name}」几乎一样的任务（task_id={id}），还在做：用 get_delegation_status 等它', { name: String(agent.name ?? agent.id), id: twice.id }), 409, 'delegation-repeat');
			}
			// One that only reads delegates only reading.
			const activeChildren = records.filter((record) => ACTIVE.has(record.status)).length;
			if (activeChildren >= this.maxChildren) throw fail(t('一个对话最多同时运行 {count} 个委派任务', { count: this.maxChildren }), 429);
			if (all.filter((record) => ACTIVE.has(record.status)).length >= this.maxActive) throw fail(t('所有对话加起来最多同时运行 {count} 个子 AI，等前面的做完再来', { count: this.maxActive }), 429);
			// A paid AI an AI delegated to: the author asked first (the author's own 同时问 is their yes already).
			const askFirst = origin === 'agent' && typeof this.askFirst === 'function' && (await this.askFirst(agent));

			const at = this.now();
			const requestedId = this.makeId();
			const items = Array.isArray(parentSession.items) ? parentSession.items : [];
			const parentItemId = turnOf !== undefined ? turnOf : items.findLast((item) => item.kind === 'user' && !item.steer)?.id ?? null;
			const record = await this.store.create({
				id: requestedId,
				parentConversationId,
				childConversationId: null,
				agentId: agent.id,
				task: cleanTask,
				...(role ? { role } : {}),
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
				agentName: String(agent.name ?? agent.id),
				origin: origin === 'author' ? 'author' : 'agent',
				parentItemId,
				...(parentTask ? { parentDelegationId: parentTask.id } : {}),
				readOnly: onlyReads,
				...(typeof parentSession.agent?.id === 'string' && parentSession.agent.id ? { parentAgentId: parentSession.agent.id } : {}),
				...(retryOf ? { retryOf } : {}),
				...(followUpOf ? { followUpOf } : {}),
				...(reviewOf ? { reviewOf } : {}),
				...(model?.value ? { model: String(model.value), modelName: String(model.name ?? model.value) } : {}),
				...(askFirst ? { approval: 'waiting' } : {}),
			});
			// The store may return an existing record after a concurrent/idempotent
			// create. Never relaunch it unless this manager created the task above.
			if (record.id !== requestedId || this.#closed) return record;
			this.#emit(record);
			const waiting = { record, parentSession, agent, queuedAt: performance.now() };
			if (askFirst) {
				this.#awaiting.set(record.id, waiting);
				return record;
			}
			this.#queued.set(record.id, waiting);
			this.#startQueued();
			return record;
		});
	}

	async get(id, parentConversationId) {
		return this.store.get(id, parentConversationId);
	}

	/** An explicit local question stays in the original agent's conversation and permission scope. */
	async followUp(id, parentSession, agent, text, key) {
		const old = await this.store.get(id, parentSession.id);
		if (!old) throw fail(t('没有这个委派任务'), 404);
		if (old.agentId !== agent.id || parentSession.delegatedFrom || parentSession.groupChat) throw fail(t('不能跨对话追问'), 403);
		return this.start({
			parentSession, agent, task: text, origin: 'author', idempotencyKey: key,
			followUpOf: id, parentItemId: old.parentItemId, readOnly: old.readOnly === true,
			model: old.model ? { value: old.model, name: old.modelName ?? old.model } : null,
		});
	}

	async list(parentConversationId) {
		if (typeof parentConversationId !== 'string' || !parentConversationId) throw fail(t('缺少父对话'));
		return this.store.list(parentConversationId);
	}

	/** A task waiting for the author's yes (a paid AI an AI delegated to): launched now. */
	async approve(id, parentConversationId) {
		return this.#withTaskLock(id, async () => {
			const record = await this.store.get(id, parentConversationId);
			if (!record) throw fail(t('没有这个委派任务'), 404);
			const waiting = this.#awaiting.get(id);
			if (!waiting || record.approval !== 'waiting' || !ACTIVE.has(record.status)) return record;
			this.#awaiting.delete(id);
			const updated = await this.#update(id, parentConversationId, { approval: 'approved' });
			this.#queued.set(id, { ...waiting, record: updated });
			this.#startQueued();
			return updated;
		});
	}

	/**
	 * A task that failed, was stopped or cut off, given again: the same task, AI, model, reading only or not, context and
	 * turn, as a new task (`retryOf` the old one, which is marked `retriedBy` it); the limits, the author's yes for a paid
	 * AI and the chain's rules as for any. Asked twice, the one made the first time.
	 * @param {string} id
	 * @param {string} parentConversationId
	 * @param {{ parentSession: object, agent: { id: string, name?: string } }} target its parent conversation, its AI now
	 */
	async retry(id, parentConversationId, { parentSession, agent }) {
		const old = await this.store.get(id, parentConversationId);
		if (!old) throw fail(t('没有这个委派任务'), 404);
		if (!RETRIABLE.has(old.status)) throw fail(t('只有失败、中断或取消了的委派任务能重试'), 409);
		if (old.retriedBy) {
			const made = await this.store.get(old.retriedBy, parentConversationId);
			if (made) return made;
		}
		if (!agent || agent.id !== old.agentId) throw fail(t('目标 Agent 无效'));
		const made = await this.start({
			parentSession,
			agent,
			task: old.task,
			role: old.role,
			idempotencyKey: `retry-${old.id}`,
			contextRefs: old.contextRefs ?? [],
			origin: old.origin === 'author' ? 'author' : 'agent',
			readOnly: old.readOnly === true,
			model: old.model ? { value: old.model, name: old.modelName ?? old.model } : null,
			retryOf: old.id,
			followUpOf: old.followUpOf,
			reviewOf: old.reviewOf,
			parentItemId: old.parentItemId ?? null,
		});
		await this.#withTaskLock(old.id, async () => {
			const current = await this.store.get(old.id, parentConversationId);
			if (current && !current.retriedBy) await this.#update(old.id, parentConversationId, { retriedBy: made.id });
		});
		return made;
	}

	/** `listener` told each task as it changes (created, started, blocked, its usage, over). Returns the function that stops. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/**
	 * The tasks `ids` of a parent, once any of them is over or waits for the author (blocked, or for their yes), or
	 * `waitMs` has gone by (at most WAIT_MAX); at once when one is so already. As get_delegation_status waits (codeg's
	 * `wait_ms`, Apache-2.0).
	 */
	async wait(ids, parentConversationId, waitMs, signal = undefined) {
		const read = async () => Promise.all(ids.map((id) => this.store.get(id, parentConversationId)));
		const settled = (records) => records.some((record) => !record || !ACTIVE.has(record.status) || record.status === 'blocked' || record.approval === 'waiting');
		let records = await read();
		const wait = Math.min(Math.max(Number(waitMs) || 0, 0), WAIT_MAX);
		if (!wait || settled(records) || signal?.aborted) return records;
		await new Promise((resolve) => {
			const wanted = new Set(ids);
			const done = () => {
				clearTimeout(timer);
				stop();
				signal?.removeEventListener('abort', done);
				resolve();
			};
			const timer = setTimeout(done, wait);
			timer.unref?.();
			const stop = this.subscribe((record) => {
				if (record.parentConversationId === parentConversationId && wanted.has(record.id) && settled([record])) done();
			});
			signal?.addEventListener('abort', done, { once: true });
		});
		records = await read();
		return records;
	}

	async listEvents(id, parentConversationId, options) {
		if (typeof id !== 'string' || !id || typeof parentConversationId !== 'string' || !parentConversationId) {
			throw fail(t('缺少委派任务或父对话'));
		}
		return this.store.listEvents(id, parentConversationId, options);
	}

	async cancel(id, parentConversationId) {
		const { record: stopped, changed } = await this.#cancelOne(id, parentConversationId);
		if (!changed) return stopped;
		const pending = [stopped];
		const seen = new Set([id]);
		while (pending.length) {
			const task = pending.shift();
			if (!task.childConversationId) continue;
			// Wait for any concurrent dispatch on this child. Only its own direct children belong to this tree.
			const descendants = await this.#withParentLock(task.childConversationId, () => this.store.list(task.childConversationId));
			for (const child of descendants) {
				if (seen.has(child.id) || (child.parentDelegationId && child.parentDelegationId !== task.id)) continue;
				seen.add(child.id);
				pending.push(ACTIVE.has(child.status) ? (await this.#cancelOne(child.id, task.childConversationId)).record : child);
			}
		}
		return stopped;
	}

	async #cancelOne(id, parentConversationId) {
		return this.#withTaskLock(id, async () => {
			const record = await this.store.get(id, parentConversationId);
			if (!record) throw fail(t('没有这个委派任务'), 404);
			if (!ACTIVE.has(record.status)) return { record, changed: false };
			this.#cancelled.add(id);
			this.#awaiting.delete(id);
			const updated = await this.#update(id, parentConversationId, { status: 'cancelled', endedAt: this.now(), error: '', errorKind: 'cancelled', phase: null });
			const waiting = this.#queued.get(id);
			if (waiting) {
				this.#queued.delete(id);
				this.#reportQueueWait(waiting, 'cancelled');
			}
			this.#launches.get(id)?.abort.abort();
			const watched = this.#children.get(id);
			const child = watched?.session;
			watched?.unsubscribe();
			this.#children.delete(id);
			if (child?.state === 'running') child.cancel();
			else if (child?.state === 'idle') child.close();
			if (!this.#launches.has(id)) this.#cancelled.delete(id);
			void this.#batchOver(updated);
			return { record: updated, changed: true };
		});
	}

	/** Reconnects to existing child conversations; it never creates a replacement child. */
	async recover() {
		const records = await this.store.list();
		for (const record of records) {
			await this.handoff.recover(record);
			if (!ACTIVE.has(record.status)) continue;
			if (chainAbove(records, record.parentConversationId, record.parentDelegationId).some((entry) => entry.status === 'cancelled')) {
				await this.#cancelOne(record.id, record.parentConversationId);
				continue;
			}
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
		this.handoff.close();
		this.#queued.clear();
		this.#awaiting.clear();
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
		let attached = false;
		try {
			const context = await this.#context(record.contextRefs ?? [], parentSession);
			if (this.#closed || this.#cancelled.has(record.id)) return;
			// Starting (it may take minutes the first time): said so, not taken for failed. Not waited for: in the task's
			// lock before what follows (attached, failed), so never said after them.
			void this.#withTaskLock(record.id, async () => {
				const current = await this.store.get(record.id, parentId);
				if (current?.status === 'queued' && !current.childConversationId && !this.#cancelled.has(record.id)) await this.#update(record.id, parentId, { phase: 'starting' });
			}).catch(() => {});
			if (record.followUpOf) {
				await this.#continueChild(record, parentSession, signal);
				return;
			}
			const launch = await this.startAgent(agent, {
				shellSandbox: Boolean(parentSession.shellSandbox),
				...(record.reviewOf && record.model ? { model: record.model } : {}),
				...(record.reviewOf && agent.id === parentSession.agent?.id && parentSession.models?.id ? { service: parentSession.models.id } : {}),
			});
			if (this.#closed || this.#cancelled.has(record.id)) return;
			if (!launch?.agent || launch.agent.id !== record.agentId) throw fail(t('Agent 启动配置与委派目标不匹配'), 409);
			if (parentSession.shellSandbox && !launch.shellSandbox) throw fail(t('目标 Agent 无法继承当前对话的命令沙箱，已拒绝委派'), 403);
			child = await this.sessions.start({
				...launch,
				...(record.readOnly ? { env: { ...(launch.env ?? {}), [READ_ONLY_ENV]: '1' } } : {}),
				cwd: parentSession.cwd,
				slug: parentSession.slug ?? null,
				shellSandbox: Boolean(launch.shellSandbox),
				listed: true,
				signal: AbortSignal.any([signal, AbortSignal.timeout(this.startupTimeout)]),
			}).catch((error) => {
				if (error?.name !== 'TimeoutError') throw error;
				throw fail(t('{name} 启动了 {seconds} 秒还没好，没起来', { name: String(agent.name ?? agent.id), seconds: Math.round(this.startupTimeout / 1000) }), 504);
			});
			if (this.#closed || this.#cancelled.has(record.id)) {
				if (child.state === 'running') child.cancel();
				else child.close();
				return;
			}
			// Kept with it: the left column shows it under its parent, its panel the way back (回到原对话).
			child.delegatedFrom = { conversationId: parentId, delegationId: record.id, ...(typeof parentSession.summary === 'function' ? { title: String(parentSession.summary().title ?? '') } : {}) };
			// Titled by its task (not by the words it is told before it, the same for every 子 AI).
			const titled = record.task.split('\n').find((line) => line.trim())?.trim() ?? '';
			child.retitle?.(titled.length > 60 ? `${titled.slice(0, 60)}…` : titled, 'ai', { tell: false });
			await configureChild(child, record);
			const sent = delegatedPrompt(record, context, this.maxDepth);
			const at = this.now();
			attached = await this.#withTaskLock(record.id, async () => {
				const current = await this.store.get(record.id, parentId);
				if (!current || !ACTIVE.has(current.status) || this.#closed || this.#cancelled.has(record.id)) return false;
				await this.#update(record.id, parentId, { childConversationId: child.id, status: 'running', startedAt: at, sent, phase: null });
				return true;
			});
			if (!attached || this.#closed || this.#cancelled.has(record.id)) {
				if (child.state === 'running') child.cancel();
				else child.close();
				return;
			}
			this.#watch(record.id, parentId, child);
			child.prompt(sent);
			void this.#observe(record.id, parentId, child).catch(() => {});
		} catch (error) {
			if (this.#closed || this.#cancelled.has(record.id)) return;
			if (child && child.state === 'idle') child.close();
			await this.#withTaskLock(record.id, async () => {
				const current = await this.store.get(record.id, parentId);
				if (!current || !ACTIVE.has(current.status) || this.#cancelled.has(record.id)) return;
				const message = error?.message ?? String(error);
				const updated = await this.#update(record.id, parentId, {
					status: 'failed', endedAt: this.now(),
					error: limitText(message, ERROR_MAX),
					// Its child never got going (no program, no key or login, too long to start), or once going, its service.
					errorKind: !attached ? 'start' : serviceTrouble(message) ? 'model' : 'other',
					phase: null,
				});
				void this.#batchOver(updated);
			});
		}
	}

	// Only a question addressed to the latest completed task can reuse its child. Never fall back
	// to a fresh agent, consume another conversation's context or interrupt an independent user turn.
	async #continueChild(record, parentSession, signal) {
		const parentId = record.parentConversationId;
		let old = await this.store.get(record.followUpOf, parentId);
		// A stopped question can be explicitly retried. Only its own last attached attempt is reusable.
		const seen = new Set();
		for (let id = record.retryOf; id && !seen.has(id);) {
			seen.add(id);
			const attempt = await this.store.get(id, parentId);
			if (attempt?.followUpOf !== record.followUpOf || !RETRIABLE.has(attempt.status)) throw fail(t('追问记录不匹配'), 409);
			if (attempt.childConversationId) {
				if (attempt.childConversationId !== old.childConversationId) throw fail(t('追问记录不匹配'), 409);
				old = attempt;
				break;
			}
			id = attempt.retryOf;
		}
		const child = await this.sessions.find(old.childConversationId);
		const sandbox = Boolean(parentSession.shellSandbox || child.shellSandbox);
		const matches = () => child.delegatedFrom?.conversationId === parentId && child.delegatedFrom?.delegationId === old.id
			&& child.agent.id === record.agentId && child.cwd === parentSession.cwd && (!sandbox || child.shellSandbox)
			&& child.items.findLast((entry) => entry.kind === 'user')?.text === old.sent;
		if (!matches()) throw fail(t('子 AI 的对话已有其他内容或工作区已变化，请打开它查看'), 409);
		if (child.state === 'saved' && this.wakeSession) await this.wakeSession(child.id, { readOnly: record.readOnly === true });
		const check = () => {
			signal.throwIfAborted();
			if (this.#closed || !matches() || child.state !== 'idle' || child.canReplaceHost?.() === false
				|| (record.readOnly && !child.readOnly)) throw fail(t('子 AI 正忙或权限已变化，未发送追问'), 409);
		};
		check();
		await configureChild(child, record);
		const sent = delegatedPrompt(record, '', this.maxDepth);
		await this.#withTaskLock(record.id, async () => {
			if (this.#cancelled.has(record.id)) return;
			check();
			await this.#update(record.id, parentId, { childConversationId: child.id, status: 'running', startedAt: this.now(), sent, phase: null });
			check();
			child.delegatedFrom = { ...child.delegatedFrom, delegationId: record.id };
			child.prompt(sent);
			this.#watch(record.id, parentId, child);
		});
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
		// Only reading: what it asks leave for refused, its questions declined (as 问问's).
		if (record.readOnly) this.#refuse(session);
		// What it has used: kept with it (the card says it); past the most a task may use, stopped.
		const usage = usageOf(session, Boolean(record.followUpOf));
		if (usage && JSON.stringify(usage) !== JSON.stringify(record.usage ?? null)) await this.#setUsage(id, parentId, usage);
		if (usage && tokensOf(usage) > this.maxTokens) {
			await this.#finish(id, parentId, 'failed', lastSaid(session), t('用了 {count} tokens，超过一个子任务的上限（{max}），已自动停下', { count: tokensOf(usage), max: this.maxTokens }), 'limit');
			if (session.state === 'running') session.cancel();
			return;
		}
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
			if (['failed', 'closed'].includes(session.state)) {
				// Its agent gone: what it said last, if anything, says why (a service that went wrong, else something else).
				const said = session.items.filter((item) => item.kind === 'error').at(-1)?.message ?? '';
				await this.#finish(id, parentId, 'interrupted', '', said || 'child session stopped before completing its task', said && serviceTrouble(said) ? 'model' : 'other');
			}
			return;
		}
		const result = lastSaid(session);
		if (turn.ended === 'done') await this.#finish(id, parentId, 'completed', result, '');
		else if (turn.ended === 'stopped') await this.#finish(id, parentId, this.#cancelled.has(id) ? 'cancelled' : 'interrupted', result, '', this.#cancelled.has(id) ? 'cancelled' : 'other');
		else {
			const said = session.items.filter((item) => item.kind === 'error').at(-1)?.message ?? '';
			// The model's service went wrong mid-turn (timed out, too many requests, busy, its usage spent), or something else.
			const limited = session.items.some((item) => item.kind === 'limit' || item.limit);
			await this.#finish(id, parentId, 'failed', result, said || 'child Agent failed', limited || serviceTrouble(said) ? 'model' : 'other');
		}
	}

	async #finish(id, parentId, status, result, error, errorKind = null) {
		if (this.#finishing.has(id)) return;
		this.#finishing.add(id);
		try {
			await this.#withTaskLock(id, async () => {
				const record = await this.store.get(id, parentId);
				if (!record || !ACTIVE.has(record.status)) return;
				const child = this.#children.get(id);
				const usage = child ? usageOf(child.session, Boolean(record.followUpOf)) : null;
				const updated = await this.#update(id, parentId, {
					status,
					result: limitText(result, RESULT_MAX),
					error: limitText(error, ERROR_MAX),
					endedAt: this.now(),
					...(status !== 'completed' && errorKind ? { errorKind } : {}),
					...(usage ? { usage } : {}),
				});
				child?.unsubscribe();
				this.#children.delete(id);
				this.#cancelled.delete(id);
				void this.#batchOver(updated);
			});
		} finally {
			this.#finishing.delete(id);
		}
	}

	async #setActiveStatus(id, parentId, status) {
		return this.#withTaskLock(id, async () => {
			const record = await this.store.get(id, parentId);
			if (!record || !ACTIVE.has(record.status) || record.status === status || this.#cancelled.has(id)) return record;
			return this.#update(id, parentId, { status });
		});
	}

	async #setUsage(id, parentId, usage) {
		return this.#withTaskLock(id, async () => {
			const record = await this.store.get(id, parentId);
			if (!record || !ACTIVE.has(record.status) || JSON.stringify(record.usage ?? null) === JSON.stringify(usage)) return record;
			return this.#update(id, parentId, { usage });
		});
	}

	/** A store update, told those following. */
	async #update(id, parentId, patch) {
		const updated = await this.store.update(id, parentId, patch);
		if (updated) this.#emit(updated);
		return updated;
	}

	#emit(record) {
		this.handoff.changed(record);
		for (const listener of this.#listeners) {
			try {
				listener(structuredClone(record));
			} catch {
				// A follower's: the others are told all the same.
			}
		}
	}

	/** A task over: when all those given in its parent's turn are, the host told (a line in the parent conversation). */
	async #batchOver(record) {
		if (!record || ACTIVE.has(record.status) || typeof this.allDone !== 'function') return;
		try {
			const batch = (await this.store.list(record.parentConversationId)).filter((entry) => (entry.parentItemId ?? null) === (record.parentItemId ?? null));
			if (batch.some((entry) => ACTIVE.has(entry.status))) return;
			this.allDone(record.parentConversationId, record.parentItemId ?? null, batch);
		} catch {
			// Not told: the card says it all the same.
		}
	}

	/** A read-only task's child: what it asks leave for refused, its questions declined. */
	#refuse(session) {
		for (const item of session.items) {
			if (this.#refused.has(item.id)) continue;
			if (item.kind === 'permission' && !item.chosen) {
				this.#refused.add(item.id);
				try {
					session.answer(item.id, null);
				} catch {
					// Answered meanwhile.
				}
			} else if (item.kind === 'question' && !item.answer) {
				this.#refused.add(item.id);
				try {
					session.reply(item.id, { action: 'decline' });
				} catch {
					// Answered meanwhile.
				}
			}
		}
	}

	async #reattach(record) {
		if (this.#children.has(record.id)) return;
		if (typeof this.wakeSession !== 'function') {
			await this.#markInterrupted(record, t('重启后无法安全唤醒原子 Agent 会话；任务没有重新执行。'));
			return;
		}
		try {
			const child = await this.wakeSession(record.childConversationId, { readOnly: record.readOnly === true });
			const lastAsked = child.items.findLast((item) => item.kind === 'user' && !item.steer);
			if (record.followUpOf && (child.delegatedFrom?.delegationId !== record.id || lastAsked?.text !== record.sent)) {
				await this.#markInterrupted(record, t('子 AI 的对话没有保存这次追问，未自动重发'));
				return;
			}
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
			const updated = await this.#update(record.id, record.parentConversationId, { status: 'interrupted', endedAt: this.now(), error, errorKind: 'other', phase: null });
			void this.#batchOver(updated);
			return updated;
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

function coded(message, statusCode, code) {
	return Object.assign(new Error(message), { statusCode, code });
}

/** The tasks above conversation `id`, nearest first: the one it is the child of, that one's parent's, and so on. */
function chainAbove(records, id, owner = undefined) {
	const chain = [];
	const seen = new Set();
	for (let at = id; at && !seen.has(at) && chain.length <= 64;) {
		seen.add(at);
		const task = owner ? records.find((record) => record.id === owner && record.childConversationId === at)
			: records.findLast((record) => record.childConversationId === at && ACTIVE.has(record.status))
			?? records.findLast((record) => record.childConversationId === at);
		if (!task) break;
		chain.push(task);
		at = task.parentConversationId;
		owner = task.parentDelegationId;
	}
	return chain;
}

/** Whether two tasks are the same said again: alike but for spaces, punctuation and case, or nearly all their pairs of characters shared. */
export function similarTasks(left, right) {
	const plain = (text) => String(text ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
	const a = plain(left);
	const b = plain(right);
	if (!a || !b) return false;
	if (a === b) return true;
	const pairs = (text) => {
		const counted = new Map();
		const chars = [...text];
		for (let index = 0; index < chars.length - 1; index += 1) {
			const pair = chars[index] + chars[index + 1];
			counted.set(pair, (counted.get(pair) ?? 0) + 1);
		}
		return counted;
	};
	const x = pairs(a);
	const y = pairs(b);
	let shared = 0;
	for (const [pair, count] of x) shared += Math.min(count, y.get(pair) ?? 0);
	const total = Math.max([...a].length - 1, 0) + Math.max([...b].length - 1, 0);
	return total > 0 && (2 * shared) / total >= SAME_TASK;
}

function assertSameRequest(record, { agentId, task, role, contextRefs, model, readOnly }) {
	if (record.agentId !== agentId || record.task !== task || record.role !== role || (record.model ?? null) !== model
		|| !!record.readOnly !== readOnly || JSON.stringify(record.contextRefs ?? []) !== JSON.stringify(contextRefs)) throw fail(t('幂等键已经用于不同的委派请求'), 409);
}

/**
 * What a child is told: its task, the context given; where it may write (a folder of its own: two 子 AI never change
 * the same file), or that it only reads.
 */
function delegatedPrompt(record, context, maxDepth = DEFAULT_MAX_DEPTH) {
	return [
		'你是 RetainNote 的委派子 Agent。请独立完成下面的任务，并在结束时给出简洁、可验证的结果。你看不到父对话的历史，只能使用明确提供的任务与上下文。', // i18n-ignore: for the AI
		(Number(record.depth) || 1) >= maxDepth
			? '你在委派的最深一层：不能再把任务派给别的 AI，自己做完。' // i18n-ignore: for the AI
			: '有 delegate_to_agent 工具时，只把能并行的独立小块派出去；不要派回给派你来的 AI，也不要把这个任务原样转派。', // i18n-ignore: for the AI
		record.readOnly
			? '这次只读：不要改任何文件，也不要运行会改动东西的命令；只回答。' // i18n-ignore: for the AI
			: `要写文件只写在 ai/delegations/${record.id}/ 里（没有就新建），不要改这个文件夹以外的文件；别的 AI 可能同时在改它们。`, // i18n-ignore: for the AI
		`任务\n${record.task}`, // i18n-ignore: for the AI
		context ? `明确提供的上下文\n${context}` : '', // i18n-ignore: for the AI
	].filter(Boolean).join('\n\n');
}

/** A child begun: in its read-only mode where it has one (a read-only task), on the model chosen for it. */
async function configureChild(child, record) {
	const options = Array.isArray(child.configOptions) ? child.configOptions : [];
	const select = (category) => options.find((option) => option.category === category && option.type === 'select');
	const choices = (option) => (option?.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry]));
	const mode = select('mode');
	const only = record.readOnly ? choices(mode).find((choice) => READ_ONLY_MODES.includes(choice.value)) : null;
	if (only && mode.currentValue !== only.value) await child.configure?.(mode.id, only.value).catch(() => {});
	const model = select('model');
	if (record.model && model && model.currentValue !== record.model && choices(model).some((choice) => choice.value === record.model)) await child.configure?.(model.id, record.model).catch(() => {});
	if ((record.reviewOf || record.followUpOf) && record.model) {
		const shown = child.summary?.().configOptions ?? child.configOptions ?? [];
		if (shown.find((option) => option.category === 'model')?.currentValue !== record.model) throw fail(record.reviewOf ? t('复核模型不可用，未发送问题') : t('原模型不可用，未发送追问'), 409);
	}
}

/** What a child said last (its answer). */
function lastSaid(session) {
	const last = session.items.findLast((item) => item.kind === 'message' || (item.kind === 'user' && !item.steer));
	return last?.kind === 'message' ? last.text ?? '' : '';
}

/**
 * What a child has used, as its agent said it: its turns' tokens (kept with what it was told, at each turn's end), what
 * it cost (as said with them, or of the whole conversation, as Claude Code says it), how full its context is now. Null
 * when its agent has said nothing.
 * @returns {import('@blog/agent-protocol/conversation.ts').DelegationUsage & { context?: number } | null}
 */
export function usageOf(session, followUp = false) {
	let said = false;
	const sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	let cost = null;
	const items = session.items ?? [];
	for (const item of followUp ? items.slice(items.findLastIndex((row) => row.kind === 'user' && !row.steer)) : items) {
		const used = item.kind === 'user' && !item.steer ? item.turn?.usage : null;
		if (!used) continue;
		said = true;
		for (const key of Object.keys(sum)) sum[key] += Number(used[key]) || 0;
		if (used.cost) cost = cost && cost.currency === used.cost.currency ? { amount: cost.amount + used.cost.amount, currency: cost.currency } : { ...used.cost };
	}
	const live = session.usage;
	// A reused conversation's cost may include earlier tasks. Only a per-turn price is attributable.
	const whole = !followUp && live?.cost && Number.isFinite(live.cost.amount) ? live.cost : null;
	if (whole && (!cost || (cost.currency === whole.currency && whole.amount > cost.amount))) cost = { amount: whole.amount, currency: whole.currency || 'USD' };
	const context = Number(live?.used) || 0;
	if (!said && !cost && !context) return null;
	return { ...sum, cost, ...(context ? { context } : {}) };
}

/** The tokens a task counts against its limit: what its turns used, or its context now, whichever is more. */
export function tokensOf(usage) {
	return Math.max((usage.input || 0) + (usage.output || 0), usage.context || 0);
}

function limitText(value, max) {
	const text = String(value ?? '').trim();
	return text.length > max ? `${text.slice(0, max)}…` : text;
}
