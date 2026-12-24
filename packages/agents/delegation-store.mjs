// @ts-check
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { atomicWriteText } from './atomic-write.mjs';

// The append-only lifecycle journal follows TogoSpace's event-history pattern
// (alexazhou/TogoSpace, 94f48af9caaf124f889281de39f15aeee97b858e). This module
// is an original JavaScript implementation for RetainNote's file-backed store.

const STORE_VERSION = 2;
const MAX_RECORD_BYTES = 512 * 1024;
const STATUSES = new Set(['queued', 'running', 'blocked', 'completed', 'failed', 'cancelled', 'interrupted']);
/** Why a task failed: its child never started, its model's service went wrong, stopped, past a limit, something else. */
const ERROR_KINDS = new Set(['start', 'model', 'cancelled', 'limit', 'other']);
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const transitions = {
	queued: new Set(['queued', 'running', 'failed', 'cancelled', 'interrupted']),
	running: new Set(['running', 'blocked', 'completed', 'failed', 'cancelled', 'interrupted']),
	blocked: new Set(['blocked', 'running', 'completed', 'failed', 'cancelled', 'interrupted']),
	interrupted: new Set(['interrupted', 'running', 'failed', 'cancelled']),
	completed: new Set(['completed']),
	failed: new Set(['failed']),
	cancelled: new Set(['cancelled']),
};

/**
 * @typedef {{ id: string, parentConversationId: string, idempotencyKey: string, status: keyof typeof transitions, createdAt: string,
 *   updatedAt: string, startedAt: string | null, endedAt: string | null, childConversationId: string | null, revision: number,
 *   [field: string]: any }} DelegationRecord
 * @typedef {{ id: number, taskId: string, parentConversationId: string, revision: number, action: 'created' | 'status_changed' | 'child_attached',
 *   fromStatus: string | null, toStatus: string, createdAt: string }} DelegationEvent
 * @typedef {{ version: number, records: DelegationRecord[], events: DelegationEvent[], nextEventId: number }} DelegationState
 */

/** A lock shared by store instances in this process, keyed by the resolved file path. */
/** @type {Map<string, Promise<unknown>>} */
const writes = new Map();

/** @param {string} message @param {number} [statusCode] @param {string} [code] */
const fail = (message, statusCode = 400, code = 'delegation_record_invalid') => Object.assign(new Error(message), { statusCode, code });

/**
 * Durable metadata for delegated Agent work. Child transcripts remain in ChatStore. This file owns task identity,
 * parent scoping, lifecycle, idempotency and references to the child/result.
 */
export class DelegationStore {
	/** @param {string} file */
	constructor(file) {
		if (typeof file !== 'string' || !file.trim()) throw new TypeError('DelegationStore needs a file path');
		this.file = resolve(file);
	}

	/**
	 * Creates a queued task. Repeating the same request with the same parent's idempotency key returns its record.
	 * Reusing that key for different work is a conflict.
	 * @param {Record<string, unknown>} input
	 */
	async create(input) {
		const record = normalizeRecord(input);
		return this.#locked(async () => {
			const state = await this.#read();
			const existing = state.records.find((entry) => entry.parentConversationId === record.parentConversationId && entry.idempotencyKey === record.idempotencyKey);
			if (existing) {
				if (!sameRequest(existing, record)) throw fail('This idempotency key belongs to a different delegation request', 409, 'delegation_idempotency_conflict');
				return copy(existing);
			}
			if (state.records.some((entry) => entry.id === record.id)) throw fail('Delegation id already exists', 409, 'delegation_id_conflict');
			state.records.push(record);
			appendEvent(state, record, 'created', null, record.status);
			await this.#write(state);
			return copy(record);
		});
	}

	/**
	 * Lists immutable lifecycle events newest-first. `beforeId` is a stable cursor, so new events do not shift pages.
	 * Supplying a parent id scopes both task and event lookup.
	 * @param {string} id
	 * @param {string} [parentConversationId]
	 * @param {{ beforeId?: number, limit?: number }} [options]
	 */
	listEvents(id, parentConversationId, { beforeId, limit = 50 } = {}) {
		return this.#locked(async () => {
			const state = await this.#read();
			const record = state.records.find((entry) => entry.id === id
				&& (parentConversationId === undefined || entry.parentConversationId === parentConversationId));
			if (!record) return [];
			const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 200)) : 50;
			return state.events
				.filter((event) => event.taskId === id && (beforeId === undefined || event.id < beforeId))
				.sort((left, right) => right.id - left.id)
				.slice(0, boundedLimit)
				.map(copy);
		});
	}

	/**
	 * Returns a record; supplying a parent id scopes the lookup and returns null for other parents.
	 * @param {string} id
	 * @param {string} [parentConversationId]
	 */
	get(id, parentConversationId) {
		return this.#locked(async () => {
			const record = (await this.#read()).records.find((entry) => entry.id === id
				&& (parentConversationId === undefined || entry.parentConversationId === parentConversationId));
			return record ? copy(record) : null;
		});
	}

	/**
	 * Lists all records for internal recovery, or only one parent's records for user-facing access.
	 * @param {string} [parentConversationId]
	 */
	list(parentConversationId) {
		return this.#locked(async () => (await this.#read()).records
			.filter((entry) => parentConversationId === undefined || entry.parentConversationId === parentConversationId)
			.sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
			.map(copy));
	}

	/**
	 * Applies a lifecycle update within the task's parent scope. Identity, task payload and idempotency fields cannot be
	 * rewritten after creation. Every successful update advances the revision.
	 * @param {string} id
	 * @param {string} parentConversationId
	 * @param {Record<string, any>} patch
	 */
	update(id, parentConversationId, patch) {
		return this.#locked(async () => {
			const state = await this.#read();
			const index = state.records.findIndex((entry) => entry.id === id && entry.parentConversationId === parentConversationId);
			if (index < 0) return null;
			const current = state.records[index];
			validatePatch(patch);
			if (patch.status !== undefined && !transitions[current.status].has(patch.status)) {
				throw fail(`Delegation cannot transition from ${current.status} to ${String(patch.status)}`, 409, 'delegation_transition_invalid');
			}
			if (patch.childConversationId !== undefined && current.childConversationId !== null
				&& patch.childConversationId !== current.childConversationId) {
				throw fail('A delegation cannot be rebound to another child conversation', 409, 'delegation_child_conflict');
			}
			const now = new Date().toISOString();
			const next = {
				...current,
				...copy(patch),
				updatedAt: now,
				revision: current.revision + 1,
			};
			if (next.status === 'running' && !next.startedAt) next.startedAt = now;
			if (TERMINAL.has(next.status) || next.status === 'interrupted') next.endedAt = next.endedAt ?? now;
			if (next.status === 'running') next.endedAt = null;
			validateRecord(next);
			state.records[index] = next;
			if (next.status !== current.status) appendEvent(state, next, 'status_changed', current.status, next.status);
			if (current.childConversationId === null && next.childConversationId !== null) {
				appendEvent(state, next, 'child_attached', next.status, next.status);
			}
			await this.#write(state);
			return copy(next);
		});
	}

	/**
	 * @template T
	 * @param {() => Promise<T>} operation
	 * @returns {Promise<T>}
	 */
	#locked(operation) {
		const previous = writes.get(this.file) ?? Promise.resolve();
		const current = previous.catch(() => {}).then(operation);
		writes.set(this.file, current);
		return current.finally(() => {
			if (writes.get(this.file) === current) writes.delete(this.file);
		});
	}

	/** @returns {Promise<DelegationState>} */
	async #read() {
		let text;
		try {
			text = await readFile(this.file, 'utf8');
		} catch (error) {
			if (/** @type {NodeJS.ErrnoException} */ (error)?.code === 'ENOENT') {
				return { version: STORE_VERSION, records: [], events: [], nextEventId: 1 };
			}
			throw error;
		}
		let state;
		try {
			state = JSON.parse(text);
		} catch (cause) {
			throw fail('Delegation store contains invalid JSON and was left untouched', 500, 'delegation_store_corrupt');
		}
		if (!state || ![1, STORE_VERSION].includes(state.version) || !Array.isArray(state.records)) {
			throw fail('Delegation store has an unsupported format and was left untouched', 500, 'delegation_store_version');
		}
		if (state.version === 1) state = { version: STORE_VERSION, records: state.records, events: [], nextEventId: 1 };
		if (!Array.isArray(state.events) || !Number.isInteger(state.nextEventId) || state.nextEventId < 1) {
			throw fail('Delegation store event journal is invalid and was left untouched', 500, 'delegation_store_corrupt');
		}
		const ids = new Set();
		const idempotencyKeys = new Set();
		for (const record of state.records) {
			validateRecord(record);
			if (ids.has(record.id)) throw fail('Delegation store contains duplicate ids and was left untouched', 500, 'delegation_store_corrupt');
			ids.add(record.id);
			const key = `${record.parentConversationId}\0${record.idempotencyKey}`;
			if (idempotencyKeys.has(key)) throw fail('Delegation store contains duplicate idempotency keys and was left untouched', 500, 'delegation_store_corrupt');
			idempotencyKeys.add(key);
		}
		for (const event of state.events) validateEvent(event);
		const eventIds = new Set(state.events.map((/** @type {DelegationEvent} */ event) => event.id));
		if (eventIds.size !== state.events.length || (state.events.length && state.nextEventId <= Math.max(...eventIds))) {
			throw fail('Delegation store event journal is invalid and was left untouched', 500, 'delegation_store_corrupt');
		}
		return state;
	}

	/** @param {DelegationState} state */
	async #write(state) {
		await mkdir(dirname(this.file), { recursive: true });
		await atomicWriteText(this.file, `${JSON.stringify({ version: STORE_VERSION, records: state.records, events: state.events, nextEventId: state.nextEventId }, null, '\t')}\n`);
	}
}

/** @param {DelegationState} state @param {DelegationRecord} record @param {DelegationEvent['action']} action @param {string | null} fromStatus @param {string} toStatus */
function appendEvent(state, record, action, fromStatus, toStatus) {
	state.events.push({
		id: state.nextEventId++,
		taskId: record.id,
		parentConversationId: record.parentConversationId,
		revision: record.revision,
		action,
		fromStatus,
		toStatus,
		createdAt: record.updatedAt,
	});
}

/** @param {any} event */
function validateEvent(event) {
	if (!event || !Number.isInteger(event.id) || event.id < 1 || !Number.isInteger(event.revision) || event.revision < 1
		|| typeof event.taskId !== 'string' || typeof event.parentConversationId !== 'string'
		|| !['created', 'status_changed', 'child_attached'].includes(event.action)
		|| !isDate(event.createdAt)
		|| (event.fromStatus !== null && !STATUSES.has(event.fromStatus))
		|| !STATUSES.has(event.toStatus)) {
		throw fail('Delegation store event journal is invalid and was left untouched', 500, 'delegation_store_corrupt');
	}
}

/**
 * @param {Record<string, any>} input
 * @returns {DelegationRecord}
 */
function normalizeRecord(input) {
	if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Delegation must be an object');
	const now = new Date().toISOString();
	const record = {
		.../** @type {DelegationRecord} */ (copy(input)),
		childConversationId: input.childConversationId ?? null,
		status: input.status ?? 'queued',
		createdAt: input.createdAt ?? now,
		updatedAt: input.updatedAt ?? now,
		startedAt: input.startedAt ?? null,
		endedAt: input.endedAt ?? null,
		result: input.result ?? null,
		error: input.error ?? null,
		revision: input.revision ?? 1,
		depth: input.depth ?? 0,
	};
	validateRecord(record);
	return record;
}

/** @param {any} record */
function validateRecord(record) {
	if (!record || typeof record !== 'object' || Array.isArray(record)) throw fail('Delegation record must be an object');
	for (const field of ['id', 'parentConversationId', 'agentId', 'task', 'idempotencyKey']) {
		if (typeof record[field] !== 'string' || !record[field].trim() || record[field].length > (field === 'task' ? 32_000 : 256)) throw fail(`Delegation field ${field} is invalid`);
	}
	if (!STATUSES.has(record.status)) throw fail('Delegation status is invalid');
	if (record.origin !== undefined && record.origin !== 'agent' && record.origin !== 'author') throw fail('Delegation origin is invalid');
	if (record.approval !== undefined && record.approval !== 'waiting' && record.approval !== 'approved') throw fail('Delegation approval is invalid');
	if (record.errorKind !== undefined && record.errorKind !== null && !ERROR_KINDS.has(record.errorKind)) throw fail('Delegation errorKind is invalid');
	if (record.phase !== undefined && record.phase !== null && record.phase !== 'starting') throw fail('Delegation phase is invalid');
	if (record.handoff !== undefined && !['waiting', 'sending', 'sent', 'cancelled', 'paused', 'uncertain'].includes(record.handoff)) throw fail('Delegation handoff state is invalid');
	for (const field of ['retryOf', 'retriedBy', 'parentAgentId', 'parentDelegationId', 'followUpOf']) {
		if (record[field] !== undefined && record[field] !== null && (typeof record[field] !== 'string' || !record[field].trim() || record[field].length > 256)) throw fail(`Delegation ${field} is invalid`);
	}
	if (record.sent !== undefined && (typeof record.sent !== 'string' || record.sent.length > 64_000)) throw fail('Delegation sent is invalid');
	for (const field of ['createdAt', 'updatedAt']) if (!isDate(record[field])) throw fail(`Delegation field ${field} is invalid`);
	for (const field of ['startedAt', 'endedAt']) if (record[field] !== null && !isDate(record[field])) throw fail(`Delegation field ${field} is invalid`);
	if (record.childConversationId !== null && (typeof record.childConversationId !== 'string' || !record.childConversationId.trim() || record.childConversationId.length > 256)) throw fail('Delegation childConversationId is invalid');
	if (!Number.isInteger(record.revision) || record.revision < 1) throw fail('Delegation revision is invalid');
	if (!Number.isInteger(record.depth) || record.depth < 0 || record.depth > 64) throw fail('Delegation depth is invalid');
	if (record.error !== null && (typeof record.error !== 'string' || record.error.length > 16_000)) throw fail('Delegation error is invalid');
	if (record.result !== null) {
		const size = Buffer.byteLength(JSON.stringify(record.result));
		if (size > MAX_RECORD_BYTES / 2) throw fail('Delegation result is too large');
	}
	for (const field of ['contextRefs', 'acceptanceCriteria', 'resultRefs']) {
		if (record[field] !== undefined && (!Array.isArray(record[field]) || record[field].length > 200)) throw fail(`Delegation ${field} is invalid`);
	}
	if (record.contextRefs) for (const ref of record.contextRefs) if (typeof ref !== 'string' || !ref.trim() || ref.length > 2_000) throw fail('Delegation contextRefs are invalid');
	if (record.acceptanceCriteria) for (const criterion of record.acceptanceCriteria) if (typeof criterion !== 'string' || !criterion.trim() || criterion.length > 2_000) throw fail('Delegation acceptanceCriteria are invalid');
	if (record.resultRefs) for (const ref of record.resultRefs) if (typeof ref !== 'string' || !ref.trim() || ref.length > 2_000) throw fail('Delegation resultRefs are invalid');
	let serialized;
	try {
		serialized = JSON.stringify(record);
	} catch {
		throw fail('Delegation record is not JSON serializable');
	}
	if (Buffer.byteLength(serialized) > MAX_RECORD_BYTES) throw fail('Delegation record is too large');
}

/** @param {any} patch */
function validatePatch(patch) {
	if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw fail('Delegation patch must be an object');
	const forbidden = ['id', 'parentConversationId', 'idempotencyKey', 'createdAt', 'revision', 'agentId', 'task', 'role', 'depth'];
	for (const field of forbidden) if (field in patch) throw fail(`Delegation field ${field} cannot be updated`, 409, 'delegation_field_immutable');
	const allowed = new Set(['childConversationId', 'status', 'startedAt', 'endedAt', 'result', 'error', 'contextRefs', 'acceptanceCriteria', 'resultRefs', 'requestFingerprint', 'blockedOn', 'usage', 'approval', 'sent', 'errorKind', 'phase', 'retriedBy', 'handoff']);
	for (const field of Object.keys(patch)) if (!allowed.has(field)) throw fail(`Delegation field ${field} cannot be updated`);
	if (patch.status !== undefined && !STATUSES.has(patch.status)) throw fail('Delegation status is invalid');
}

/** @param {Record<string, unknown>} left @param {Record<string, unknown>} right */
function sameRequest(left, right) {
	const fields = ['parentConversationId', 'agentId', 'task', 'role', 'depth', 'contextRefs', 'acceptanceCriteria', 'requestFingerprint', 'followUpOf'];
	return fields.every((field) => JSON.stringify(left[field] ?? null) === JSON.stringify(right[field] ?? null));
}

/** @param {unknown} value */
function isDate(value) {
	return typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value));
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function copy(value) {
	return JSON.parse(JSON.stringify(value));
}
