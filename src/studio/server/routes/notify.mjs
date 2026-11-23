import { t } from '@blog/i18n/index.mjs';

/**
 * 主动告诉你 (notify/notifier.mjs): the page saying the author is using it (so not away); the settings (away after
 * how long, always, 免打扰, which kinds); a test notice to the channels.
 * @param {import('../api.mjs').StudioApi} api
 * @param {import('./index.mjs').Studio} studio
 */
export function notifyRoutes(api, { notifier }) {
	api.post('/presence', () => {
		notifier.seen();
		return { ok: true };
	});
	api.get('/notify', () => notifier.shown());
	api.put('/notify', async ({ json }) => notifier.set(await json()));
	api.post('/notify/test', async () => ({ result: await notifier.send({ kind: 'test', title: t('RetainNote 测试消息'), body: t('收到这条，说明 RetainNote 能主动找到你了。') }) }));
}
