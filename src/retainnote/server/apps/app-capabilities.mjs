import { z } from 'astro/zod';
import { t } from '@blog/i18n/index.mjs';

import { refuse } from '../api.mjs';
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

	sync(id, app) {
		const names = app?.problem ? [] : app?.capabilities ?? [];
		const signature = JSON.stringify([app?.kind, [...names].sort()]);
		const current = this.#mounted.get(id);
		if (current?.signature === signature) return;
		if (!names.length) {
			current?.dispose();
			this.#mounted.delete(id);
			return;
		}
		const operations = {};
		const nodes = {};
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
