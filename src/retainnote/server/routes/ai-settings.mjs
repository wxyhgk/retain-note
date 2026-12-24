/**
 * 设置 › AI: the model the RetainNote asks, and what the conversations used (the AI side's: ai-index.mjs).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'aiSettings' | 'aiUsage' | 'chatLibrary'>} retainnote
 */
export function aiSettingRoutes(api, { aiSettings, aiUsage, chatLibrary }) {
	// AI 设置: the page sees no key, only whether there is one.
	api.get('/ai/settings', () => aiSettings.shown());
	api.put('/ai/settings', async ({ json }) => aiSettings.set(await json()));
	// 设置 › AI › 用量: what the conversations used in the last 7, 30 or 90 days (`range`: 7d, 30d, 90d), or ever (all);
	// and all of it by the hour, AI and model, for its charts.
	api.get('/ai/usage', async ({ query }) => aiUsage.query(query.get('range') ?? '7d', await chatLibrary?.shown()));
	api.get('/ai/usage/series', () => aiUsage.series());
}
