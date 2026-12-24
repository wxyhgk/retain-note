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

export type FollowUp = {
	id: string; title: string; source: string; kind: 'goal' | 'plan' | 'review' | 'memory' | 'task';
	state: 'ready' | 'later' | 'ignored'; until?: number; at?: number;
	conversation?: string; page?: string; step?: string; done?: number; total?: number; busy?: boolean; changed?: number;
};
export type FollowUps = { items: FollowUp[]; brief: { date: string; text: string } | null; reminders: boolean };
export type FollowUpChange = { action: 'ignore' | 'later' | 'restore'; id: string } | { action: 'reminders'; enabled: boolean };

export function followUps(change?: FollowUpChange): Promise<FollowUps> {
	return request('/api/retainnote/assistant/follow-ups', change ? jsonOptions('POST', change) : undefined);
}
