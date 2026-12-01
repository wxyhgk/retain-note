import { jsonOptions, request } from './http.ts';

/**
 * 便宜的模型 (server/routes/cheap-model.mjs, server/ai/cheap-model.mjs): which model the RetainNote's own small jobs ask
 * (记忆、对话整理、要点、简报、论文推荐、欢迎页的建议): 自动, a service the author has a key for and a model of it, or one of
 * the AI panel's AIs; what it is now; a word asked to try it.
 */

export type CheapChoice = { use: 'auto' } | { use: 'service'; service: string; model: string } | { use: 'agent'; agent: string; model: string; modelName: string };

/** What it is now: whether there is one, its name and model, why none. */
export type CheapNow = {
	ready: boolean;
	use: CheapChoice['use'];
	via: 'api' | 'agent' | null;
	name: string;
	model: string;
	label: string;
	why: null | 'no-key' | 'not-local' | 'no-model' | 'no-agent' | 'agent-off';
};

export type CheapShown = {
	choice: CheapChoice;
	now: CheapNow;
	/** The services with a key saved: how each is asked, the models it suggests. */
	services: Array<{ id: string; name: string; api: 'anthropic' | 'openai'; models: string[] }>;
	/** The AI panel's AIs (pi, those on). */
	agents: Array<{ id: string; name: string }>;
};

export function cheapShown(): Promise<CheapShown> {
	return request('/api/retainnote/cheap-model');
}

export function saveCheap(choice: { use: CheapChoice['use']; service?: string; agent?: string; model?: string; modelName?: string }): Promise<CheapShown> {
	return request('/api/retainnote/cheap-model', jsonOptions('PUT', choice));
}

/** 测试一下: what it said to a word asked, how long it took. */
export function testCheap(): Promise<{ answer: string; ms: number; label: string }> {
	return request('/api/retainnote/cheap-model/test', jsonOptions('POST', {}));
}

/** The models of one of the AI panel's AIs (it is begun for this: a few seconds). */
export function cheapAgentModels(agent: string): Promise<{ current: string; models: Array<{ value: string; name: string }> }> {
	return request(`/api/retainnote/cheap-model/agent-models?agent=${encodeURIComponent(agent)}`);
}
