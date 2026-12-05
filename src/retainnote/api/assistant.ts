import { jsonOptions, request } from './http.ts';

/** One of the places the author speaks to the 助手 from (QQ…), and whether it can be sent to now. */
export type AssistantChannel = { name: string; ready: boolean };

/** 助手 (server/notify/assistant.mjs): its conversation (null: none yet), its channels. */
export type AssistantShown = { conversation: string | null; channels: AssistantChannel[] };

export function readAssistant(): Promise<AssistantShown> {
	return request('/api/retainnote/assistant');
}

/** Its conversation, made if there is none yet. */
export function openAssistantConversation(): Promise<{ conversation: string }> {
	return request('/api/retainnote/assistant/open', jsonOptions('POST', {}));
}
