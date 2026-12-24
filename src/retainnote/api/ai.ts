import { jsonOptions, request } from './http.ts';

/** What an AI does beside the AI panel (server/routes/ai.mjs): its settings, a shell for the 终端 tab, a PDF read, a picture read. */

/** A one-time WebSocket URL for a shell in the repository or in an article's folder. */
export function openTerminal(target: { cwd: 'root' } | { cwd: 'drive' } | { cwd: 'article'; slug: string }): Promise<{ url: string; cwd: string }> {
	return request('/api/retainnote/terminal', jsonOptions('POST', target));
}

/** A PDF of the article read by PaddleOCR into a page under it (made at once): the task, and the page. */
export function startOcr(slug: string, path: string): Promise<{ task: string; page: { slug: string; title: string; href: string } }> {
	return request(`/api/retainnote/articles/${encodeURIComponent(slug)}/ocr`, jsonOptions('POST', { path }));
}

/** Which large model the RetainNote asks (AI 设置): never the key itself, only whether there is one. */
export type AiSettingsShown = {
	provider: 'anthropic' | 'openai';
	model: string;
	baseUrl: string;
	/** Claude only: the workspace (wrkspc_…) a key of the whole organization is used in. */
	workspaceId: string;
	/** A key is there: saved here, or in the environment. */
	hasKey: boolean;
	/** The key is saved in the RetainNote's settings (not only in the environment). */
	keySaved: boolean;
	defaults: { anthropic: string; openai: string };
};

export function aiSettings(): Promise<AiSettingsShown> {
	return request('/api/retainnote/ai/settings');
}

/** What was used, summed (server/ai/ai-usage.mjs): turns, conversations, tokens of each kind, cost by currency. */
export type UsageTotal = { turns: number; conversations: number; input: number; output: number; cacheRead: number; cacheWrite: number; tokens: number; cost: Record<string, number> };

/** 设置 › AI › 用量: what the AI panel's conversations used in a range, the range before it, per model and AI, by hour. */
export type UsageShown = {
	range: UsageRange;
	from: string | null;
	to: string;
	total: UsageTotal;
	/** The range just before, as long (none for `all`). */
	previous: UsageTotal | null;
	models: Array<UsageTotal & { name: string; agent: string }>;
	agents: Array<UsageTotal & { name: string }>;
	folders?: Array<UsageTotal & { id: string | null; name: string }>;
	/** Turns by day of the week (Monday first) and hour. */
	hours: number[][];
};
export type UsageRange = '7d' | '30d' | '90d' | 'all';

export function aiUsage(range: UsageRange): Promise<UsageShown> {
	return request(`/api/retainnote/ai/usage?range=${range}`);
}

/** What was used in an hour (its start, the server's local time) by an AI with a model; `model` '' when it said none. */
export type UsageHour = Omit<UsageTotal, 'conversations'> & { at: number; agent: string; agentName: string; model: string };

/** Everything ever used, by the hour, AI and model: what 用量's charts are drawn from. */
export function aiUsageSeries(): Promise<{ now: string; hours: UsageHour[] }> {
	return request('/api/retainnote/ai/usage/series');
}

/** Changes the AI settings; `apiKey: ''` forgets a saved key, and leaving it out keeps it. */
export function saveAiSettings(change: Partial<Pick<AiSettingsShown, 'provider' | 'model' | 'baseUrl' | 'workspaceId'>> & { apiKey?: string }): Promise<AiSettingsShown> {
	return request('/api/retainnote/ai/settings', jsonOptions('PUT', change));
}

/** 识别: a picture of the article (`./img/…`) read by the model as `prompt` asks; its answer. */
export async function recognizeImage(slug: string, image: string, prompt: string): Promise<string> {
	return (await request<{ text: string }>(`/api/retainnote/articles/${encodeURIComponent(slug)}/recognize`, jsonOptions('POST', { image, prompt }))).text;
}

/** Puts Markdown under a picture of the article, on disk: it comes to the editor as a change to accept or not. */
export function putBelowImage(slug: string, image: string, markdown: string): Promise<{ slug: string }> {
	return request(`/api/retainnote/articles/${encodeURIComponent(slug)}/below-image`, jsonOptions('POST', { image, markdown }));
}
