import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

/**
 * 主动告诉你 (notify/notifier.mjs): the page saying the author is using it (so not away); the settings (away after
 * how long, always, 免打扰, which kinds); a test notice to the channels. 消息 (notify/notice-inbox.mjs): what was told,
 * read or not, all read. What an AI writes to the author (notify/ai-messages.mjs: tell_author, `retainnote tell`).
 * What 帮我留意 found, for the phone (notify/assistant.mjs `push`).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'notifier' | 'inbox' | 'aiMessages' | 'assistant' | 'undoCapabilitySetting' | 'hasCapabilitySettingUndo'>} retainnote
 */
export function notifyRoutes(api, { notifier, inbox, aiMessages, assistant, undoCapabilitySetting, hasCapabilitySettingUndo }) {
	const pendingUndos = new Map();
	const canUndo = (request) => Boolean(undoCapabilitySetting) && !request.headers['x-retainnote-remote'];
	api.post('/presence', () => {
		notifier.seen();
		return { ok: true };
	});
	api.get('/notify', () => notifier.shown());
	api.put('/notify', async ({ json }) => notifier.set(await json()));
	// { channel? }: to that one alone (`qq`, `telegram`: the test of its settings), else to every channel ready.
	api.post('/notify/test', async ({ json }) => {
		const { channel } = (await json().catch(() => null)) ?? {};
		const only = typeof channel === 'string' && channel ? { only: channel } : {};
		return { result: await notifier.send({ kind: 'test', ...only, title: t('RetainNote 测试消息'), body: t('收到这条，说明 RetainNote 能主动找到你了。') }) };
	});
	// { title, body?, urgent?, conversation? }: the conversation of the AI that writes, if it is known.
	api.post('/notify/tell', async ({ json }) => aiMessages.tell((await json()) ?? {}));
	// { title, body?, key? }: what 帮我留意 found (bin/retainnote-interest-worker.mjs), for the phone; from this machine only.
	api.post('/notify/found', async ({ request, json }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能从这台电脑发'));
		if (!assistant) throw refuse(503, t('RetainNote 还没准备好'));
		const { title, body, key } = (await json()) ?? {};
		return { result: await assistant.push({ kind: 'found', title, body, key }) };
	});
	api.get('/notices', async ({ request }) => {
		const { items, unread } = await inbox.list();
		return {
			unread,
			canUndoSettings: canUndo(request),
			canMarkRead: !request.headers['x-retainnote-remote'],
			items: items.map((item) => item.kind === 'settings-change' && item.key && !item.settingUndo &&
				!pendingUndos.has(item.id) && hasCapabilitySettingUndo?.(item.key) === false
				? { ...item, settingUndo: 'unavailable' }
				: item),
		};
	});
	// { ids? }: those read; none, all of them.
	api.post('/notices/read', async ({ request, json }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('只能在 RetainNote 桌面端标记消息已读'));
		return inbox.read((await json())?.ids ?? null);
	});
	api.post('/notices/:id/undo-setting', async ({ request, params }) => {
		if (!canUndo(request)) throw refuse(403, t('只能在这台 Mac 上撤销设置修改'));
		const existing = pendingUndos.get(params.id);
		if (existing) return existing;
		const undo = undoNotice(params.id);
		pendingUndos.set(params.id, undo);
		try {
			return await undo;
		} finally {
			pendingUndos.delete(params.id);
		}
	});
	async function undoNotice(id) {
		const notice = (await inbox.list()).items.find((item) => item.id === id && item.kind === 'settings-change');
		if (!notice?.key) throw refuse(404, t('找不到这条设置修改'));
		if (notice.settingUndo === 'undone') return { item: notice, unread: await inbox.unread() };
		if (notice.settingUndo === 'unavailable') throw refuse(409, t('这条设置修改已无法撤销'));
		try {
			await undoCapabilitySetting(notice.key);
		} catch (error) {
			if (error?.statusCode === 404 || error?.statusCode === 409) await inbox.markSettingUndo(notice.id, 'unavailable');
			throw error;
		}
		return inbox.markSettingUndo(notice.id, 'undone');
	}
}
