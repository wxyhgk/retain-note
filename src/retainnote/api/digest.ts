import { jsonOptions, request } from './http.ts';

/**
 * 要点 (server/routes/digest.mjs): what a conversation of the AI panel came to (server/ai/chat-digest.mjs), each line
 * pointing to the item of the conversation it is from (`from`).
 */

export type DigestLine = { text: string; from: string };
export type Digest = {
	/** When it was made (ms), up to which item, of how many turns, by which model, asked how (settled: by itself). */
	at: number;
	upTo: string | null;
	turns: number;
	model: string;
	trigger: 'settled' | 'manual';
	conclusions: DigestLine[];
	numbers: Array<DigestLine & { value: string }>;
	commands: Array<DigestLine & { code: string }>;
	pitfalls: Array<{ problem: string; fix: string; from: string }>;
	open: DigestLine[];
};

/**
 * A conversation's 要点 as the card shows it: none yet (null); how many times the author spoke since (`stale`), or
 * gone back from since (`changed`); whether the conversation is worth one, one is being made, one can be (`why` not:
 * `no-key`, `off`); it as Markdown, to copy.
 */
export type DigestShown = { digest: Digest | null; stale: number; changed: boolean; worth: boolean; making: boolean; canMake: boolean; why: '' | 'no-key' | 'off'; markdown: string };

const digestApi = (id: string) => `/api/retainnote/conversations/${encodeURIComponent(id)}/digest`;

export function conversationDigest(id: string): Promise<DigestShown> {
	return request(digestApi(id));
}

/** 现在整理, 更新要点: made now; resolves once it is. */
export function makeConversationDigest(id: string): Promise<DigestShown> {
	return request(digestApi(id), jsonOptions('POST', {}));
}
