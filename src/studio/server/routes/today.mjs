/**
 * 今天 (today/today.mjs): what the Studio has for the author today, for the 今天 page; `?light=1`, only what the status
 * line under it shows (the conversations waiting and at work, the calculations running, QQ). Changes are told on the
 * page's line of news (`/api/studio/events`, `event: today`).
 * @param {import('../api.mjs').StudioApi} api
 * @param {import('./index.mjs').Studio} studio
 */
export function todayRoutes(api, { today }) {
	api.get('/today', ({ query }) => today.shown({ light: query.get('light') === '1' }));
}
