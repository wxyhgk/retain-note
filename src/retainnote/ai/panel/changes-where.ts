import { t } from '@blog/i18n/index.mjs';
import type { FailedChange } from '../../api/conversations.ts';

/**
 * Where a file a turn changed is, as said where the notes' and the conversation's own folder's are listed together (回到
 * 这里's question, what could not be put back): the notes' by their paths, its own folder's under 对话文件夹.
 */
export const inWorkspace = (path: string): string => t('对话文件夹/{path}', { path });

export const failedPath = (entry: FailedChange): string => (entry.where === 'workspace' ? inWorkspace(entry.path) : entry.path);
