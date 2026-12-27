import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { fileWorkspace, keepGeneratedFile, openGeneratedFile } from '@blog/agents/attachments.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { refuse } from '../refusal.mjs';
import { validateResourcePath } from '../files/file-repository.mjs';
import { QQ_DIRECT_FILE_LIMIT } from '../core/notice-policy.mjs';

const DELIVERABLE = new Set(['.pdf', '.zip', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

export function conversationFileWorkspace(session) {
	if (!session?.page) throw refuse(409, t('这个对话没有地方放文件'));
	return fileWorkspace(session.page);
}

export function conversationFilesCapability({ delivery } = {}) {
	return {
		id: 'files',
		version: delivery ? 2 : 1,
		nodes: {
			'/files/workspace': { action: 'workspace' },
			'/files/show': { action: 'show' },
		},
		operations: {
			workspace: {
				description: 'Get the output directory for files generated in this conversation. Use this directory for files you plan to send to the user.',
				access: 'read',
				permission: 'allow',
				inputSchema: { type: 'object', properties: {}, additionalProperties: false },
				async execute(_args, { session } = {}) {
					return { path: await conversationFileWorkspace(session) };
				},
		},
			show: {
				description: 'Attach a generated file to this conversation for the user to download. The file must be inside the directory returned by files.workspace.',
				access: 'write',
				permission: 'allow',
				inputSchema: { type: 'object', properties: { path: { type: 'string', minLength: 1, description: 'File path inside the conversation output directory, absolute or relative to that directory.' } }, required: ['path'], additionalProperties: false },
				async execute({ path }, { session, signal } = {}) {
					if (!session?.page || typeof session.addItem !== 'function') throw refuse(409, t('这个对话没有地方放文件'));
					const item = await keepGeneratedFile(session.page, path, signal);
					session.addItem(item);
					return { id: item.id, name: item.name, size: item.size };
				},
			},
			...(delivery ? { send_to_qq: qqDelivery(delivery) } : {}),
		},
	};
}

function qqDelivery({ files, qq, inbox }) {
	return {
		description: 'Send one PDF, ZIP or image up to 5 MB to the QQ account bound in RetainNote. Use a note slug and path under assets/ or img/, or a generated attachment ID from this conversation.',
		access: 'write',
		permission: 'confirm',
		inputSchema: {
			type: 'object',
			properties: {
				slug: { type: 'string', minLength: 1 },
				path: { type: 'string', minLength: 1 },
				attachmentId: { type: 'string', minLength: 1 },
			},
			additionalProperties: false,
		},
		async execute({ slug, path, attachmentId }, { session, signal } = {}) {
			if (attachmentId ? slug !== undefined || path !== undefined : !slug || !path) {
				throw refuse(400, t('请选择一个笔记附件或当前对话的生成文件'));
			}
			const source = attachmentId ? await fromAttachment(session, attachmentId) : await fromArticle(files, slug, path);
			const { name, handle, size } = source;
			let bytes;
			try {
				if (!DELIVERABLE.has(extname(name).toLowerCase()) || /[\u0000-\u001f\u007f]/u.test(name)) throw refuse(415, t('QQ 文件发送仅支持 PDF、ZIP 和常见图片'));
				if (size <= 0 || size > QQ_DIRECT_FILE_LIMIT) throw refuse(413, t('QQ 本地直传要求文件大于 0 字节且不超过 5 MB'));
				bytes = Buffer.alloc(size);
				const before = await handle.stat();
				// Keep the read bounded even when the file grows after being selected.
				for (let offset = 0; offset < size;) {
					signal?.throwIfAborted();
					const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
					if (!bytesRead) throw refuse(409, t('文件在发送前发生了变化，请重新选择'));
					offset += bytesRead;
				}
				const after = await handle.stat();
				if (!after.isFile() || after.nlink !== 1 || before.size !== size || after.size !== size || after.mtimeMs !== before.mtimeMs) {
					throw refuse(409, t('文件在发送前发生了变化，请重新选择'));
				}
			} finally {
				await handle.close();
			}

			await qq.sendFile({ name, bytes }, { signal });
			const logged = await inbox.add({
				kind: 'ai-message',
				title: t('已发送文件到 QQ：{name}', { name }),
				body: '',
				key: `qq-file:${randomUUID()}`,
				conversation: session?.id ?? null,
				page: slug ?? null,
			}, 'sent').then(Boolean, () => false);
			return { sent: true, name, size, logged };
		},
	};
}

async function fromAttachment(session, attachmentId) {
	const item = session?.items?.find((entry) => entry.kind === 'attachment' && entry.id === attachmentId);
	if (!session?.page || !item) throw refuse(404, t('当前对话没有这个附件'));
	const opened = await openGeneratedFile(session.page, item);
	return { ...opened, name: item.name };
}

async function fromArticle(files, slug, path) {
	const [root, ...parts] = validateResourcePath(path);
	if ((root !== 'assets' && root !== 'img') || parts.length === 0 || parts.some((part) => part.startsWith('.'))) {
		throw refuse(400, t('QQ 发送仅限页面的附件和图片'));
	}
	const name = basename(path);
	const resource = await files.open(slug, root, parts.join('/'));
	try {
		const expected = join(articleBundlePaths(await realpath(files.blogRoot), slug)[root], ...parts);
		const [resolved, info, opened] = await Promise.all([realpath(expected), lstat(expected), resource.handle.stat()]);
		if (resolved !== expected || !info.isFile() || opened.nlink !== 1 || info.ino !== opened.ino || info.dev !== opened.dev) {
			throw refuse(400, t('QQ 发送要求使用页面内的普通文件'));
		}
		return { ...resource, name };
	} catch (error) {
		await resource.handle.close();
		throw error;
	}
}
