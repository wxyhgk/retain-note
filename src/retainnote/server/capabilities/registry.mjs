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

const CONTROL_PATH = /^\/(?:[a-z][a-z0-9-]*)(?:\/[a-z][a-z0-9-]*)*(?![\s\S])/u;

function validPath(path) {
	return typeof path === 'string' && (path === '/' || CONTROL_PATH.test(path));
}

function registerNodes(nodes, id, operations) {
	const result = new Map();
	for (const [path, node] of Object.entries(nodes ?? {})) {
		if (!validPath(path) || path === '/') throw new TypeError(`Invalid control path: ${path}`);
		const operation = (name, access) => {
			const entry = operations.get(`${id}.${name}`)?.metadata;
			if (!entry || (access && entry.access !== access)) throw new TypeError(`Invalid control operation at ${path}`);
			return entry;
		};
		const action = node.action === undefined ? undefined : operation(node.action);
		if (action) {
			if (node.read !== undefined || node.write !== undefined) throw new TypeError(`Action and state share ${path}`);
			result.set(path, { action });
			continue;
		}
		const read = operation(node.read, 'read');
		const write = node.write === undefined ? undefined : operation(node.write, 'write');
		const schema = freezeJson(JSON_VALUE.parse(node.schema, PARSE));
		if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new TypeError(`Invalid control schema at ${path}`);
		if (typeof node.select !== 'function' || (write && typeof node.input !== 'function')) throw new TypeError(`Invalid control mapping at ${path}`);
		result.set(path, { read, write, schema, validate: z.fromJSONSchema(schema), select: node.select, input: node.input });
	}
	return result;
}

function registration({ id, version, operations, nodes }, owner) {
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
	return { id, version, owner, operations: registered, nodes: registerNodes(nodes, id, registered), activation: Symbol(), running: new Set() };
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

	/**
	 * @param {{
	 *   approve?: (request: Readonly<Record<string, unknown>>) => boolean | Promise<boolean>,
	 *   audit?: (entry: Readonly<Record<string, unknown>>) => void | Promise<void>,
	 *   now?: () => number, disabled?: string[]
	 * }} [options]
	 */
	constructor({ approve, audit, now = Date.now, disabled = [] } = {}) {
		this.#approve = approve;
		this.#audit = audit;
		this.#now = now;
		this.#disabled = new Set(disabled);
	}

	/** Validate a group before publishing any of its packages. */
	registerAll(definitions, owner) {
		const proposed = new Map(this.#packages);
		const ids = new Set();
		const entries = definitions.map((definition) => {
			const next = registration(definition, owner ?? definition.id);
			if (ids.has(next.id)) throw new TypeError(`Duplicate capability package ${next.id}`);
			ids.add(next.id);
			const previous = proposed.get(next.id);
			if (previous && previous.owner !== next.owner) throw new TypeError(`Capability package ${next.id} is already owned`);
			if (previous && previous.version >= next.version) throw new TypeError(`Capability package ${next.id} requires a newer version`);
			proposed.set(next.id, next);
			return next;
		});
		const paths = [...proposed.values()].flatMap((entry) => [...entry.nodes.keys()]).sort();
		const known = new Set();
		for (const path of paths) {
			const segments = path.split('/');
			const hasParent = segments.slice(1, -1).some((_, index) => known.has(segments.slice(0, index + 2).join('/')));
			if (known.has(path) || hasParent) {
				throw new TypeError(`Conflicting control path: ${path}`);
			}
			known.add(path);
		}
		for (const entry of entries) {
			const previous = this.#packages.get(entry.id);
			this.#packages.set(entry.id, entry);
			const operations = new Set([...(previous?.operations.keys() ?? []), ...entry.operations.keys()]);
			for (const id of operations) {
				const grant = this.#grants.get(id);
				if (grant && !this.#compatibleGrant(grant, entry.operations.get(id)?.metadata, entry.owner)) this.revoke(id);
			}
		}
		return entries.map((entry) => {
			const dispose = () => this.#packages.get(entry.id) === entry && this.unregister(entry.id);
			dispose.drain = () => Promise.allSettled(entry.running);
			return dispose;
		});
	}

	register(definition, owner) {
		return this.registerAll([definition], owner)[0];
	}

	unregister(id) {
		return this.#packages.delete(id);
	}

	*#controls() {
		for (const entry of this.#packages.values()) {
			if (!this.#disabled.has(entry.id)) yield* entry.nodes;
		}
	}

	listControls(path = '/', { readOnly = false } = {}) {
		if (!validPath(path)) throw new CapabilityError('invalid_input', t('无效的控制路径'));
		const prefix = path === '/' ? path : path + '/';
		const children = new Map();
		const describe = (name, node) => node.action
			? { path: name, kind: 'action', ...node.action }
			: {
				path: name, kind: 'state', version: node.read.version, description: node.read.description,
				schema: node.schema,
				writable: Boolean(node.write && !readOnly && (node.write.permission !== 'grant' || this.granted(node.write.id))),
				...(node.write && { writePermission: node.write.permission }),
			};
		for (const [name, node] of this.#controls()) {
			if (readOnly && node.action?.access === 'write') continue;
			if (name === path) return [describe(name, node)];
			if (!name.startsWith(prefix)) continue;
			const segment = name.slice(prefix.length).split('/')[0];
			const child = prefix + segment;
			children.set(child, child === name ? describe(name, node) : { path: child, kind: 'directory' });
		}
		if (!children.size && path !== '/') throw new CapabilityError('unavailable', t('这项能力当前不可用'));
		return [...children.values()].sort((left, right) => left.path.localeCompare(right.path));
	}

	/** Operation IDs already exposed as state paths. Actions still use invoke. */
	controlStateOperations() {
		const ids = new Set();
		for (const [, node] of this.#controls()) {
			if (!node.read) continue;
			ids.add(node.read.id);
			if (node.write) ids.add(node.write.id);
		}
		return ids;
	}

	// Only describe directories whose children this caller can actually list.
	#missing(path, { readOnly = false } = {}) {
		if (validPath(path)) {
			const prefix = path === '/' ? '/' : path + '/';
			for (const [name, node] of this.#controls()) {
				if (readOnly && node.action?.access === 'write') continue;
				if (name.startsWith(prefix)) return new CapabilityError('control-directory', t('「{path}」是目录，请先用 control_list 列出子项，再读取状态或用操作 ID 调用。', { path }));
			}
		}
		return new CapabilityError('unavailable', t('这项能力当前不可用'));
	}

	#control(path, options) {
		if (!validPath(path)) throw new CapabilityError('invalid_input', t('无效的控制路径'));
		for (const [name, node] of this.#controls()) {
			if (name === path && node.read) return node;
		}
		throw this.#missing(path, options);
	}

	async readControl(path, context, options) {
		const node = this.#control(path, options);
		// The mapping may be the AI process's (a remote package: remote-package.mjs), so it is waited for.
		return this.#invoke(node.read.id, {}, context, options, undefined, async (result) => {
			const json = JSON_VALUE.safeParse(await node.select(result), PARSE);
			if (!json.success || !node.validate.safeParse(json.data, PARSE).success) {
				throw new Error(t('控制节点返回的值不符合声明'));
			}
			return json.data;
		});
	}

	async writeControl(path, value, context, { acceptJsonText = false, ...options } = {}) {
		const node = this.#control(path, options);
		if (!node.write) throw new CapabilityError('denied', t('这项控制只读'));
		const accepts = (input) => node.validate.safeParse(input, PARSE).success;
		return this.#invoke(node.write.id, value, context, options, async (input) => {
			const json = JSON_VALUE.safeParse(input, PARSE);
			if (json.success && accepts(json.data)) return node.input(json.data);
			// Some models return a JSON-encoded value in a string. Keep valid literal strings as given.
			if (acceptJsonText && typeof input === 'string') {
				let decoded;
				try {
					decoded = JSON.parse(input);
				} catch {
					// Report the control's schema below.
				}
				if (decoded !== undefined && accepts(decoded)) return node.input(decoded);
			}
			throw new CapabilityError('invalid_input', t('控制项 {path} 的值不符合要求。值的格式为 {schema}', {
				path, schema: JSON.stringify(node.schema).slice(0, 500),
			}));
		});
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
		const { owner } = this.#packages.get(operation.metadata.packageId);
		this.#grants.set(id, { expiresAt, owner, schema: JSON.stringify(operation.metadata.inputSchema), access: operation.metadata.access });
		this.#record({ kind: 'grant', id, version: operation.metadata.version, at: this.#now(), expiresAt });
	}

	revoke(id) {
		if (!this.#grants.delete(id)) return false;
		this.#record({ kind: 'revoke', id, at: this.#now() });
		return true;
	}

	grantOptions() {
		return this.list().filter(({ permission }) => permission === 'grant').map(({ id, description }) => ({
			id, description, expiresAt: this.granted(id) ? this.#grants.get(id).expiresAt : null,
		}));
	}

	#compatibleGrant(grant, operation, owner) {
		return operation?.permission === 'grant' && grant.owner === owner && grant.access === operation.access &&
			grant.schema === JSON.stringify(operation.inputSchema);
	}

	granted(id) {
		const operation = this.#operation(id)?.metadata;
		const grant = this.#grants.get(id);
		if (!operation || !grant) return false;
		if (!this.#compatibleGrant(grant, operation, this.#packages.get(operation.packageId).owner)) return false;
		if (this.#now() < grant.expiresAt) return true;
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

	invoke(id, args = {}, context, options) {
		return this.#invoke(id, args, context, options);
	}

	async #invoke(id, args, context, { readOnly = false } = {}, mapInput, mapResult) {
		const operation = this.#operation(id);
		// The package also owns asynchronous input/output mapping. Track this
		// exact registration before the first await, not its replacement.
		const entry = operation && this.#packages.get(operation.metadata.packageId);
		const work = Promise.withResolvers();
		entry?.running.add(work.promise);
		const startedAt = this.#now();
		const requestId = randomUUID();
		let outcome = 'ok';
		try {
			if (!operation) throw this.#missing(id, { readOnly });
			const { metadata } = operation;
			if (readOnly && metadata.access === 'write') throw new CapabilityError('denied', t('只读对话不能调用这项能力'));
			if (context?.signal?.aborted) throw new CapabilityError('aborted', t('能力调用已取消'));
			const json = JSON_VALUE.safeParse(mapInput ? await mapInput(args) : args, PARSE);
			if (mapInput && this.#operation(id) !== operation) throw new CapabilityError('unavailable', t('这项能力当前不可用'));
			if (!json.success || !operation.validate.safeParse(json.data, PARSE).success) throw new CapabilityError('invalid_input', t('能力调用的参数不符合要求'));
			const input = freezeJson(json.data);
			if (metadata.permission === 'grant' && !this.granted(id)) throw new CapabilityError('denied', t('这项能力没有有效授权'));
			if (metadata.permission === 'confirm') {
				const activation = this.#packages.get(metadata.packageId)?.activation;
				const approved = await this.#approve?.({ ...metadata, args: input, context, requestId });
				if (approved !== true) throw new CapabilityError('denied', t('这次能力调用未获批准'));
				if (context?.signal?.aborted) throw new CapabilityError('aborted', t('能力调用已取消'));
				// Asked of the conversation's side, maybe across processes: waited for.
				if (metadata.access === 'write' && (await context?.canWrite?.()) === false) throw new CapabilityError('denied', t('只读对话不能调用这项能力'));
				if (this.#operation(id) !== operation || this.#packages.get(metadata.packageId)?.activation !== activation) {
					throw new CapabilityError('unavailable', t('这项能力在等待批准时已发生变化'));
				}
			}
			const result = await operation.execute(input, context);
			return mapResult ? await mapResult(result) : result;
		} catch (error) {
			outcome = error instanceof CapabilityError ? error.code : 'failed';
			throw error;
		} finally {
			work.resolve();
			entry?.running.delete(work.promise);
			this.#record({ kind: 'invoke', requestId, id: operation?.metadata.id ?? null, version: operation?.metadata.version ?? null, startedAt, at: this.#now(), outcome });
		}
	}
}
