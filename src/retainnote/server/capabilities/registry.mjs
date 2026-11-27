import { randomUUID } from 'node:crypto';
import { z } from 'astro/zod';
import { t } from '@blog/i18n/index.mjs';

const SEGMENT = /^[a-z][a-z0-9_-]*$/u;
const PERMISSIONS = new Set(['allow', 'grant', 'confirm']);
const MAX_AUDIT = 500;
const JSON_VALUE = z.json();
const PARSE = { jitless: true };

/** An invocation refused by the registry. Handler failures are passed back to the caller. */
export class CapabilityError extends Error {
	constructor(code, message) {
		super(message);
		this.name = 'CapabilityError';
		this.code = code;
	}
}

function freezeJson(value) {
	if (value && typeof value === 'object') {
		for (const child of Object.values(value)) freezeJson(child);
		Object.freeze(value);
	}
	return value;
}

function registration({ id, version, operations }) {
	if (typeof id !== 'string' || !id.split('.').every((part) => SEGMENT.test(part))) throw new TypeError('Invalid capability package ID');
	if (!Number.isSafeInteger(version) || version < 1) throw new TypeError('Capability version must be a positive integer');
	const entries = Object.entries(operations ?? {});
	if (!entries.length) throw new TypeError('A capability package needs at least one operation');
	const registered = new Map();
	for (const [name, operation] of entries) {
		if (!SEGMENT.test(name)) throw new TypeError(`Invalid capability operation name: ${name}`);
		const { description, access, inputSchema, execute } = operation;
		if (typeof description !== 'string' || !description.trim() || typeof execute !== 'function') throw new TypeError(`Invalid capability operation: ${id}.${name}`);
		if (access !== 'read' && access !== 'write') throw new TypeError(`Invalid capability access: ${id}.${name}`);
		const permission = operation.permission ?? (access === 'read' ? 'allow' : 'confirm');
		if (!PERMISSIONS.has(permission)) throw new TypeError(`Invalid capability permission: ${id}.${name}`);
		const schema = freezeJson(JSON_VALUE.parse(inputSchema, PARSE));
		if (schema?.type !== 'object') throw new TypeError(`Capability input schema must describe an object: ${id}.${name}`);
		const operationId = `${id}.${name}`;
		const metadata = Object.freeze({ id: operationId, packageId: id, version, name, description, access, permission, inputSchema: schema });
		registered.set(operationId, { metadata, validate: z.fromJSONSchema(schema), execute });
	}
	return { id, version, operations: registered, activation: Symbol() };
}

/**
 * The host registers trusted packages, supplies the confirmation callback and decides how to persist audit events.
 * Operation IDs are the permission keys. Context is forwarded to the handler and approval adapter.
 */
export class CapabilityRegistry {
	#packages = new Map();
	#disabled;
	#grants = new Map();
	#events = [];
	#approve;
	#audit;
	#now;

	constructor({ approve, audit, now = Date.now, disabled = [] } = {}) {
		this.#approve = approve;
		this.#audit = audit;
		this.#now = now;
		this.#disabled = new Set(disabled);
	}

	/** Swap in a package atomically, and return a disposer for this registration only. */
	register(definition) {
		const next = registration(definition);
		const previous = this.#packages.get(next.id);
		if (previous && previous.version >= next.version) throw new TypeError(`Capability package ${next.id} requires a newer version`);
		this.#packages.set(next.id, next);
		return () => this.#packages.get(next.id) === next && this.unregister(next.id);
	}

	unregister(id) {
		return this.#packages.delete(id);
	}

	packages() {
		return [...this.#packages.values()].map(({ id, version }) => ({ id, version, enabled: !this.#disabled.has(id) }))
			.sort((a, b) => a.id.localeCompare(b.id));
	}

	setEnabled(id, enabled) {
		if (enabled === !this.#disabled.has(id)) return;
		if (enabled) this.#disabled.delete(id);
		else this.#disabled.add(id);
		const entry = this.#packages.get(id);
		if (entry) entry.activation = Symbol();
		this.#record({ kind: enabled ? 'enable' : 'disable', id, version: entry?.version ?? null, at: this.#now() });
	}

	list() {
		return [...this.#packages.values()].flatMap(({ id, operations }) =>
			this.#disabled.has(id) ? [] : [...operations.values()].map(({ metadata }) => metadata),
		);
	}

	#operation(id) {
		if (typeof id !== 'string') return undefined;
		const packageId = id.slice(0, id.lastIndexOf('.'));
		if (this.#disabled.has(packageId)) return undefined;
		return this.#packages.get(packageId)?.operations.get(id);
	}

	/** An explicit grant can outlive disable/enable of the same ID, up to its expiry. */
	grant(id, { expiresAt }) {
		const operation = this.#operation(id);
		if (operation?.metadata.permission !== 'grant') throw new CapabilityError('denied', t('这项能力不支持限时授权'));
		if (!Number.isFinite(expiresAt) || expiresAt <= this.#now()) throw new TypeError('Capability grant must expire in the future');
		this.#grants.set(id, expiresAt);
		this.#record({ kind: 'grant', id, version: operation.metadata.version, at: this.#now(), expiresAt });
	}

	revoke(id) {
		if (!this.#grants.delete(id)) return false;
		this.#record({ kind: 'revoke', id, at: this.#now() });
		return true;
	}

	granted(id) {
		if (this.#operation(id)?.metadata.permission !== 'grant') return false;
		const expiry = this.#grants.get(id);
		if (expiry === undefined) return false;
		if (this.#now() < expiry) return true;
		this.#grants.delete(id);
		this.#record({ kind: 'expire', id, at: this.#now() });
		return false;
	}

	/** A bounded view of the recent audit log. Payloads, results and handler errors stay out of audit events. */
	auditLog() {
		return [...this.#events];
	}

	#record(event) {
		const entry = Object.freeze(event);
		this.#events.push(entry);
		if (this.#events.length > MAX_AUDIT) this.#events.shift();
		// The local record is already written. A sink failure must not turn a completed write into a retry.
		if (this.#audit) void Promise.resolve().then(() => this.#audit(entry)).catch(() => {});
	}

	async invoke(id, args = {}, context, { readOnly = false } = {}) {
		const operation = this.#operation(id);
		const startedAt = this.#now();
		const requestId = randomUUID();
		let outcome = 'ok';
		try {
			if (!operation) throw new CapabilityError('unavailable', t('这项能力当前不可用'));
			const { metadata } = operation;
			if (readOnly && metadata.access === 'write') throw new CapabilityError('denied', t('只读对话不能调用这项能力'));
			if (context?.signal?.aborted) throw new CapabilityError('aborted', t('能力调用已取消'));
			const json = JSON_VALUE.safeParse(args, PARSE);
			if (!json.success || !operation.validate.safeParse(json.data, PARSE).success) throw new CapabilityError('invalid_input', t('能力调用的参数不符合要求'));
			const input = freezeJson(json.data);
			if (metadata.permission === 'grant' && !this.granted(id)) throw new CapabilityError('denied', t('这项能力没有有效授权'));
			if (metadata.permission === 'confirm') {
				const activation = this.#packages.get(metadata.packageId)?.activation;
				const approved = await this.#approve?.({ ...metadata, args: input, context, requestId });
				if (approved !== true) throw new CapabilityError('denied', t('这次能力调用未获批准'));
				if (context?.signal?.aborted) throw new CapabilityError('aborted', t('能力调用已取消'));
				if (this.#operation(id) !== operation || this.#packages.get(metadata.packageId)?.activation !== activation) {
					throw new CapabilityError('unavailable', t('这项能力在等待批准时已发生变化'));
				}
			}
			return await operation.execute(input, context);
		} catch (error) {
			outcome = error instanceof CapabilityError ? error.code : 'failed';
			throw error;
		} finally {
			this.#record({ kind: 'invoke', requestId, id: operation?.metadata.id ?? null, version: operation?.metadata.version ?? null, startedAt, at: this.#now(), outcome });
		}
	}
}
