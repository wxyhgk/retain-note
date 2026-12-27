import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { z } from 'astro/zod';
import { refuse } from '../api.mjs';

const skill = z.object({
	name: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u).refine((name) => name !== 'catalog'),
	description: z.string().trim().min(1).max(512),
	body: z.string().max(64000).refine((text) => Boolean(text.trim())),
	enabled: z.boolean(),
}).strict();
const library = z.object({
	revision: z.number().int().nonnegative().default(0),
	items: z.array(skill).max(100).default([]),
}).refine(({ items }) => new Set(items.map((item) => item.name)).size === items.length);
const empty = { type: 'object', additionalProperties: false };

// A skill is an inert document. Never resolve its paths, run scripts or change an agent's home directory.
function definition(items, version) {
	const nodes = {};
	const operations = {};
	function add(name, description, value) {
		const id = 'read-' + name;
		nodes['/skills/' + name] = { read: id, schema: { type: 'object' }, select: (result) => result };
		operations[id] = { access: 'read', description, inputSchema: empty, execute: () => ({ ...value }) };
	}
	const available = items.filter((item) => item.enabled);
	add('catalog', 'List enabled skills and their paths. Read one only when needed.', {
		skills: available.map(({ name, description }) => ({ name, description, path: '/skills/' + name })),
	});
	for (const { name, description, body } of available) add(name, description, { name, description, body });
	return { id: 'skills', version, nodes, operations };
}

export class AgentSkills {
	#version = 0;
	#revision = -1;
	constructor(file, capabilities) {
		this.file = file;
		this.capabilities = capabilities;
	}

	// Access private slots in the generation that owns their class brand.
	handoff() {
		return { version: this.#version, revision: this.#revision };
	}

	adopt(previous) {
		if (!previous) return;
		const state = previous.handoff();
		this.#version = state.version;
		this.#revision = state.revision;
	}
	async load() {
		const saved = library.safeParse(await readSettings(this.file, { strict: true }));
		if (!saved.success) throw refuse(400, t('技能库格式有误，未加载'));
		return this.#publish(saved.data);
	}
	#publish(data) {
		if (data.revision > this.#revision) {
			this.capabilities.register(definition(data.items, ++this.#version));
			this.#revision = data.revision;
		}
		return { ...data, active: this.capabilities.packages().some((p) => p.id === 'skills' && p.enabled) };
	}
	async change(input) {
		const updated = await updateSettings(this.file, (settings) => {
			const current = library.parse(settings);
			if (input?.revision !== current.revision) throw refuse(409, t('技能库已变化，请刷新后重试'));
			const items = [...current.items];
			const index = items.findIndex((item) => item.name === input.name);
			if (input.action === 'create' && index !== -1) throw refuse(409, t('已有同名技能'));
			if (input.action !== 'create' && index < 0) throw refuse(404, t('找不到这个技能'));
			if (input.action === 'remove') items.splice(index, 1);
			else if (['create', 'update'].includes(input.action) && input.item?.name === input.name) {
				items[index === -1 ? items.length : index] = input.item;
			} else throw refuse(400, t('无效的技能操作'));
			const result = library.safeParse({ items, revision: current.revision + 1 });
			if (!result.success) throw refuse(400, t('请检查技能名称、简介和内容，最多保存 100 项'));
			return result.data;
		});
		return this.#publish(updated);
	}
}
