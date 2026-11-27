import { t } from '@blog/i18n/index.mjs';
import { fileWorkspace, keepGeneratedFile } from '@blog/agents/attachments.mjs';
import { refuse } from '../api.mjs';

export function conversationFileWorkspace(session) {
	if (!session?.page) throw refuse(409, t('这个对话没有地方放文件'));
	return fileWorkspace(session.page);
}

export function conversationFilesCapability() {
	return {
		id: 'files',
		version: 1,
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
		},
	};
}
