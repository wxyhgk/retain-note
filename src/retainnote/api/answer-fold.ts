import { jsonOptions, request } from './http';
import type { ModelFold } from '../ai/answer-fold-model';

/**
 * 回答折叠 by the cheap model (server/routes/answer-folds.mjs): an answer of a conversation folded once, kept with it.
 * `fold` null: none (`why`: `no-model`, `off`, `short`, `failed`); the panel folds by the rules then.
 */
export type AnswerFoldReply = { fold: ModelFold | null; why: '' | 'no-model' | 'off' | 'short' | 'failed'; error?: string };

export function foldAnswer(conversation: string, item: string): Promise<AnswerFoldReply> {
	return request(`/api/retainnote/conversations/${encodeURIComponent(conversation)}/answers/${encodeURIComponent(item)}/fold`, jsonOptions('POST', {}));
}
