import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

/**
 * Telegram (notify/telegram-link.mjs): how the connection is; the bot's token kept (never sent back), the Bot API's
 * address (a reverse proxy the author runs, or blank for api.telegram.org); on or off; a code to bind the owner with;
 * unbound; a connection test sent there alone.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'telegram' | 'notifier'>} retainnote
 */
export function telegramRoutes(api, { telegram, notifier }) {
	// The bot's token and its owner: changed on this Mac only, never by a device let in by 其他设备访问.
	const here = (request) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('Telegram 机器人只能在这台 Mac 上设置'));
	};
	api.get('/telegram', () => telegram.shown());
	api.put('/telegram', async ({ request, json }) => {
		here(request);
		const { on, token, apiBase } = (await json()) ?? {};
		return telegram.set({ on, token, apiBase });
	});
	api.post('/telegram/pair', ({ request }) => {
		here(request);
		return telegram.pair();
	});
	api.post('/telegram/unbind', ({ request }) => {
		here(request);
		return telegram.unbind();
	});
	// What became of it: 'sent', 'nowhere' (not connected or not bound)…
	api.post('/telegram/test', async ({ request }) => {
		here(request);
		return { result: await notifier.send({ kind: 'test', only: 'telegram', title: t('RetainNote 测试消息'), body: t('收到这条，说明 RetainNote 能主动找到你了。') }) };
	});
}
