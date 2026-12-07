import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

/**
 * QQ (notify/qq-link.mjs): how the connection is; 扫码登录 begun or given up; the bot's AppID and AppSecret kept
 * (the secret never sent back); on or off; a code to bind the owner with; unbound.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'qq'>} retainnote
 */
export function qqRoutes(api, { qq }) {
	// The bot's keys and its owner: changed on this Mac only, never by a device let in by 其他设备访问.
	const here = (request) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('QQ 机器人只能在这台 Mac 上设置'));
	};
	api.get('/qq', () => qq.shown());
	api.put('/qq', async ({ request, json }) => {
		here(request);
		const { on, appId, secret } = (await json()) ?? {};
		return qq.set({ on, appId, secret });
	});
	api.post('/qq/pair', ({ request }) => {
		here(request);
		return qq.pair();
	});
	api.post('/qq/login', ({ request }) => {
		here(request);
		return qq.login();
	});
	api.post('/qq/login/stop', () => qq.stopLogin());
	api.post('/qq/unbind', ({ request }) => {
		here(request);
		return qq.unbind();
	});
}
