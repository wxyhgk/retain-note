/**
 * 简报和推荐 (设置 › AI): 每天简报 (notify/daily-brief.mjs) and 论文推荐 (notify/interest-finder.mjs): each its
 * settings, how the last run went, the latest kept; a run now (begun, not waited for: the page asks again till it is
 * over). And AI 每天试用 (notify/daily-trial.mjs), the same way.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'dailyBrief' | 'interestFinder' | 'dailyTrial'>} retainnote
 */
export function reachRoutes(api, { dailyBrief, interestFinder, dailyTrial }) {
	api.get('/brief', () => dailyBrief.shown());
	api.put('/brief', async ({ json }) => dailyBrief.set(await json()));
	api.post('/brief/run', async () => {
		await dailyBrief.begin();
		return dailyBrief.shown();
	});
	api.get('/found', () => interestFinder.shown());
	api.put('/found', async ({ json }) => interestFinder.set(await json()));
	api.post('/found/run', async () => {
		await interestFinder.begin();
		return interestFinder.shown();
	});
	api.get('/trial', () => dailyTrial.shown());
	api.put('/trial', async ({ json }) => dailyTrial.set(await json()));
	api.post('/trial/run', async () => {
		await dailyTrial.begin();
		return dailyTrial.shown();
	});
}
