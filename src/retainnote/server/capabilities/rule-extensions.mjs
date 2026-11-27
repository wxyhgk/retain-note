import { constants } from 'node:fs';
import { lstat, mkdir, open } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { openGeneratedFile, openUploadedFile } from '@blog/agents/attachments.mjs';
import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';
import { atomicWriteText, contentRevision } from '../files/atomic-write.mjs';
import { checkCsv, csvRuleSchema, CSV_LIMIT, RULE_LIMIT, validateRulePack } from './csv-rules.mjs';

export const RULE_PACKAGE_PREFIX = 'extension.';
const PACK_LIMIT = 32;
const OWNER = Symbol('RetainNote rule extensions');

async function readBytes(handle, limit, message) {
	const bytes = Buffer.alloc(limit + 1);
	let offset = 0;
	while (offset < bytes.length) {
		const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
		if (!bytesRead) return bytes.subarray(0, offset);
		offset += bytesRead;
	}
	throw refuse(413, message);
}

async function readCsv(session, attachment) {
	const item = session?.item(attachment);
	const uploaded = session?.items.some((entry) => entry.kind === 'user' && entry.files?.includes(attachment));
	if (!session?.page || (item?.kind !== 'attachment' && !uploaded)) {
		throw refuse(404, t('请选择当前对话中已经附上的 CSV 文件'));
	}
	const generated = item?.kind === 'attachment';
	if (extname(generated ? item.name : attachment).toLowerCase() !== '.csv') throw refuse(415, t('请选择 CSV 文件'));
	const { handle } = await (generated ? openGeneratedFile(session.page, item) : openUploadedFile(session.page, attachment));
	try {
		const bytes = await readBytes(handle, CSV_LIMIT, t('CSV 超过 512 KiB'));
		try {
			return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		} catch {
			throw refuse(422, t('请提供 UTF-8 编码的 CSV 文件'));
		}
	} finally {
		await handle.close();
	}
}

export class RuleExtensions {
	#pending = new Map();
	#approved = new Map();
	#queue = Promise.resolve();

	constructor(registry, folder) {
		this.registry = registry;
		this.folder = folder;
		registry.register({
			id: 'extensions',
			version: 1,
			nodes: { '/extensions/propose': { action: 'propose' } },
			operations: {
				propose: {
					description: 'Propose a declarative CSV preflight rule pack. Always supply a passing CSV example (expect: []) and a failing example (expect: issue codes). Ask the user to review the proposal in Settings > Plugins in RetainNote.app. Approval is required before the rule can run.',
					access: 'write',
					permission: 'allow',
					inputSchema: csvRuleSchema,
					execute: (args, context) => {
						if (!context?.desktop || context.canWrite?.() === false) throw refuse(403, t('请在桌面对话中提交扩展'));
						return this.propose(args);
					},
				},
			},
		});
	}

	#serial(task) {
		const work = this.#queue.then(task);
		this.#queue = work.catch(() => {});
		return work;
	}

	#path(digest) {
		return join(this.folder, digest + '.json');
	}

	async #checkFolder(create = false) {
		if (create) await mkdir(this.folder, { mode: 0o700 }).catch((error) => {
			if (error.code !== 'EEXIST') throw error;
		});
		if (!(await lstat(this.folder)).isDirectory()) throw refuse(409, t('扩展规则目录不可用'));
	}

	async #verified(digest) {
		try {
			await this.#checkFolder();
			const handle = await open(this.#path(digest), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
			try {
				const info = await handle.stat();
				if (!info.isFile() || info.nlink !== 1) throw new Error('Invalid rule file');
				const bytes = await readBytes(handle, RULE_LIMIT, t('规则文件过大'));
				if (contentRevision(bytes) === digest) return JSON.parse(bytes.toString('utf8'));
			} finally {
				await handle.close();
			}
		} catch {
			// A missing, unreadable or replaced file must be proposed and reviewed again.
		}
		throw refuse(409, t('规则内容与批准摘要不一致，请重新提交或恢复原文件'));
	}

	propose(input) {
		return this.#serial(async () => {
			const { pack, examples } = validateRulePack(input);
			const json = JSON.stringify(pack, null, 2) + '\n';
			const digest = contentRevision(json);
			const active = this.#approved.get(pack.id);
			if (active && (pack.version < active.pack.version || pack.version === active.pack.version && active.digest !== digest)) {
				throw refuse(409, t('请为修改过的规则增加版本号'));
			}
			if (active?.digest === digest && active.dispose) {
				await this.#checkFolder(true);
				await atomicWriteText(this.#path(digest), json);
				return { id: pack.id, digest, status: 'active' };
			}
			if (new Set([...this.#pending.keys(), ...this.#approved.keys(), pack.id]).size > PACK_LIMIT) {
				throw refuse(409, t('当前服务最多接收 32 个扩展'));
			}
			await this.#checkFolder(true);
			await atomicWriteText(this.#path(digest), json);
			this.#pending.set(pack.id, { pack, digest, examples });
			return { id: pack.id, digest, status: 'pending', examples };
		});
	}

	list() {
		return {
			pending: [...this.#pending.values()],
			active: [...this.#approved.values()].filter(({ dispose }) => dispose).map(({ pack: { id, title, version }, digest }) => ({ id, title, version, digest })),
		};
	}

	approve(id, digest) {
		return this.#serial(async () => {
			const pending = this.#pending.get(id);
			if (!pending || pending.digest !== digest) throw refuse(409, t('待批准的内容已变化，请刷新后重新审阅'));
			const { pack } = validateRulePack(await this.#verified(digest));
			const path = '/extensions/' + id;
			const dispose = this.registry.register({
				id: RULE_PACKAGE_PREFIX + id,
				version: pack.version,
				nodes: { [path + '/preflight']: { action: 'preflight' } },
				operations: {
					preflight: {
						description: 'Check a research CSV in the current conversation against the approved rules for this extension. Return issue codes, record numbers and column names for the user.',
						access: 'read',
						inputSchema: {
							type: 'object',
							properties: { attachment: { type: 'string', minLength: 1, maxLength: 8192, description: 'Generated attachment ID or the exact uploaded CSV path shown in this conversation.' } },
							required: ['attachment'],
							additionalProperties: false,
						},
						execute: async ({ attachment }, context) => {
							if (!context?.desktop) throw refuse(403, t('请在桌面对话中运行扩展'));
							const verified = await this.#verified(digest);
							return checkCsv(verified, await readCsv(context.session, attachment));
						},
					},
				},
			}, OWNER);
			this.#approved.set(id, { pack, digest, dispose });
			this.#pending.delete(id);
			return this.list();
		});
	}

	disable(id, digest) {
		return this.#serial(() => {
			const active = this.#approved.get(id);
			if (!active?.dispose || active.digest !== digest) throw refuse(409, t('启用的规则已变化，请刷新后再试'));
			active.dispose();
			active.dispose = null;
			return this.list();
		});
	}
}
