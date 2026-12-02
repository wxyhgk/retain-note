import { jsonOptions, request } from './http';
import type { ModelFold } from '@blog/answer-text/fold-model.ts';

/**
 * 回答折叠 by the cheap model (server/routes/answer-folds.mjs): an answer of a conversation folded once, asked (AI 折得
 * 更准), kept with it. `fold` null: none (`why`: `no-model`, `off`, `short`, `failed`); the panel folds by the rules then.
 */
export type AnswerFoldReply = { fold: ModelFold | null; why: '' | 'no-model' | 'off' | 'short' | 'failed'; error?: string };

const conversationApi = (conversation: string) => `/api/retainnote/conversations/${encodeURIComponent(conversation)}`;

/** The folds kept for a conversation's answers, by answer. */
export function keptAnswerFolds(conversation: string): Promise<{ folds: Record<string, ModelFold> }> {
	return request(`${conversationApi(conversation)}/answer-folds`);
}

export function foldAnswer(conversation: string, item: string): Promise<AnswerFoldReply> {
	return request(`${conversationApi(conversation)}/answers/${encodeURIComponent(item)}/fold`, jsonOptions('POST', {}));
}
