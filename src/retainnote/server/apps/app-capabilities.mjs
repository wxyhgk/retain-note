import { z } from 'astro/zod';
import { t } from '@blog/i18n/index.mjs';

import { refuse } from '../refusal.mjs';
import { checkCsv } from '../capabilities/csv-rules.mjs';

const OWNER = Symbol('RetainNote mini app capabilities');
const NO_ARGS = { type: 'object', additionalProperties: false };
const columns = [
	{ name: 'run_id', checks: ['non-empty', 'unique'] },
	{ name: 'energy_hartree', checks: ['non-empty', 'number'] },
	{ name: 'imaginary_modes', checks: ['non-empty', 'integer'] },
];
const batchSchema = z.strictObject({
	name: z.string().min(1).max(255),
	csv: z.string(),
	checkDuplicates: z.boolean(),
});
const statusSchema = {
	type: 'object',
	properties: {
		kind: { enum: ['page', 'project'] },
		state: { enum: ['ready', 'stopped', 'starting', 'running', 'failed'] },
	},
	required: ['kind', 'state'],
	additionalProperties: false,
};
const summarySchema = {
	anyOf: [
		{ type: 'null' },
		{
			type: 'object',
			properties: { name: { type: 'string' }, revision: { type: 'string' }, checkDuplicates: { type: 'boolean' } },
			required: ['name', 'revision', 'checkDuplicates'],
			additionalProperties: false,
		},
	],
};

export class AppCapabilities {
	#mounted = new Map();

	constructor(registry, { miniApps, projectApps, appData }) {
		this.registry = registry;
		this.miniApps = miniApps;
		this.projectApps = projectApps;
		this.appData = appData;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { mounted: this.#mounted };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		// Keep the last registration number, but refresh the operations even
		// if the app manifest is identical.
		this.#mounted = new Map([...state.mounted].map(([id, entry]) => [id, { ...entry, signature: null }]));
	}

	async #batch(id) {
		const stored = await this.appData.readJson(id, 'batch');
		if (!stored) return null;
		const batch = batchSchema.safeParse(stored.value, { jitless: true });
		if (!batch.success) throw refuse(422, t('保存的 CSV 批次格式不正确'));
		return { ...batch.data, revision: stored.revision };
	}

	async preflight(id) {
		const app = await this.miniApps.get(id);
		if (app?.problem || !app?.capabilities?.includes('csv-preflight')) throw refuse(404, t('这个小程序没有声明 CSV 预检'));
		const batch = await this.#batch(id);
		if (!batch) return null;
		const rules = batch.checkDuplicates
			? columns
			: columns.map(({ name, checks }) => ({ name, checks: checks.filter((check) => check !== 'unique') }));
		return { revision: batch.revision, ...checkCsv({ columns: rules }, batch.csv) };
	}

	async #readDeclared(app, node) {
		if (node.source === 'data') return (await this.appData.readJson(app.id, node.name))?.value ?? null;
		const port = this.projectApps.backendPort(app.id);
		if (!port) throw refuse(503, t('小程序托管后端暂不可用'));
		return this.#backend(port, node.endpoint, 'GET');
	}

	async #writeDeclared(app, node, value) {
		if (node.source === 'data') {
			const previous = await this.appData.readJson(app.id, node.name);
			await this.appData.writeJson(app.id, node.name, value, previous?.revision ?? null);
			return value;
		}
		const port = this.projectApps.backendPort(app.id);
		if (!port) throw refuse(503, t('小程序托管后端暂不可用'));
		return this.#backend(port, node.endpoint, 'POST', value);
	}

	async #backend(port, endpoint, method, value) {
		const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
			method,
			headers: value === undefined ? undefined : { 'Content-Type': 'application/json' },
			body: value === undefined ? undefined : JSON.stringify(value),
			signal: AbortSignal.timeout(5000),
		});
		const reader = response.body?.getReader();
		if (!reader) return null;
		const chunks = [];
		let size = 0;
		for (;;) {
			const { done, value: chunk } = await reader.read();
			if (done) break;
			size += chunk.byteLength;
			if (size > 1024 * 1024) {
				await reader.cancel();
				throw refuse(413, t('控制节点返回内容过大'));
			}
			chunks.push(chunk);
		}
		if (!response.ok) throw refuse(502, t('小程序控制节点请求失败'));
		try {
			return JSON.parse(Buffer.concat(chunks).toString('utf8'));
		} catch {
			throw refuse(502, t('小程序控制节点没有返回有效 JSON'));
		}
	}

	#declared(app) {
		const operations = {};
		const nodes = {};
		for (const [index, node] of (app.controlNodes ?? []).entries()) {
			const name = `declared_${index}`;
			const path = `/apps/${app.id}/${node.path}`;
			if (node.mode === 'action') {
				operations[name] = {
					description: node.description,
					access: 'write', permission: 'confirm', inputSchema: node.schema,
					execute: (input) => this.#writeDeclared(app, node, input),
				};
				nodes[path] = { action: name };
				continue;
			}
			operations[name + '_read'] = {
				description: node.description, access: 'read', inputSchema: NO_ARGS,
				execute: () => this.#readDeclared(app, node),
			};
			const state = { read: name + '_read', schema: node.schema, select: (value) => value };
			if (node.mode === 'write') {
				operations[name + '_write'] = {
					description: node.description, access: 'write', permission: 'confirm',
					inputSchema: { type: 'object', properties: { value: node.schema }, required: ['value'], additionalProperties: false },
					execute: ({ value }) => this.#writeDeclared(app, node, value),
				};
				state.write = name + '_write';
				state.input = (value) => ({ value });
			}
			nodes[path] = state;
		}
		return { operations, nodes };
	}

	sync(id, app) {
		const names = app?.problem ? [] : app?.capabilities ?? [];
		const declarations = app?.problem ? [] : app?.controlNodes ?? [];
		const signature = JSON.stringify([app?.kind, [...names].sort(), declarations]);
		const current = this.#mounted.get(id);
		if (current?.signature === signature) return;
		if (!names.length && !declarations.length) {
			current?.dispose();
			this.#mounted.delete(id);
			return;
		}
		const { operations, nodes } = this.#declared(app);
		const path = '/apps/' + id;
		if (names.includes('status')) {
			operations.status = {
				description: 'Read the mini app runtime status.',
				access: 'read',
				inputSchema: NO_ARGS,
				execute: () => ({ kind: app.kind, state: app.kind === 'page' ? 'ready' : this.projectApps.status(id).state }),
			};
			nodes[path + '/status'] = { read: 'status', schema: statusSchema, select: (value) => value };
		}
		if (names.includes('csv-preflight')) {
			operations.batch = {
				description: 'Read the saved research CSV batch name, revision and preflight options.',
				access: 'read',
				inputSchema: NO_ARGS,
				execute: async () => {
					const batch = await this.#batch(id);
					if (!batch) return null;
					const { csv: _csv, ...summary } = batch;
					return summary;
				},
			};
			operations.preflight = {
				description: 'Check the saved research CSV batch. Return issue codes, record numbers and column names.',
				access: 'read',
				inputSchema: NO_ARGS,
				execute: () => this.preflight(id),
			};
			nodes[path + '/batch'] = { read: 'batch', schema: summarySchema, select: (value) => value };
			nodes[path + '/preflight'] = { action: 'preflight' };
		}
		const version = (current?.version ?? 0) + 1;
		const dispose = this.registry.register({ id: 'app.' + id, version, operations, nodes }, OWNER);
		this.#mounted.set(id, { signature, version, dispose });
	}
}
