import { t } from '@blog/i18n/index.mjs';

/**
 * 主动告诉你 (notify/notifier.mjs): the page saying the author is using it (so not away); the settings (away after
 * how long, always, 免打扰, which kinds); a test notice to the channels. 消息 (notify/notice-inbox.mjs): what was told,
 * read or not, all read. What an AI writes to the author (notify/ai-messages.mjs: tell_author, `retainnote tell`).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {import('./index.mjs').RetainNote} retainnote
 */
export function notifyRoutes(api, { notifier, inbox, aiMessages }) {
	api.post('/presence', () => {
		notifier.seen();
		return { ok: true };
	});
	api.get('/notify', () => notifier.shown());
	api.put('/notify', async ({ json }) => notifier.set(await json()));
	api.post('/notify/test', async () => ({ result: await notifier.send({ kind: 'test', title: t('RetainNote 测试消息'), body: t('收到这条，说明 RetainNote 能主动找到你了。') }) }));
	// { title, body?, urgent?, conversation? }: the conversation of the AI that writes, if it is known.
	api.post('/notify/tell', async ({ json }) => aiMessages.tell((await json()) ?? {}));
	api.get('/notices', () => inbox.list());
	// { ids? }: those read; none, all of them.
	api.post('/notices/read', async ({ json }) => inbox.read((await json())?.ids ?? null));
}
