import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

export function ruleExtensionRoutes(api, extensions, desktopReview, ready = Promise.resolve()) {
	function check(request) {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('请在 RetainNote.app 里管理扩展'));
	}
	api.get('/rule-extensions', async ({ request }) => {
		check(request);
		await ready;
		return extensions.list();
	});
	for (const action of ['approve', 'disable']) {
		api.post('/rule-extensions/' + action, async ({ request, json }) => {
			check(request);
			await ready;
			if (!desktopReview?.(request.headers['x-retainnote-review'])) throw refuse(403, t('请在 RetainNote.app 的主窗口操作'));
			const { id, digest } = (await json()) ?? {};
			if (typeof id !== 'string' || typeof digest !== 'string') throw refuse(400, t('缺少扩展名称或内容摘要'));
			return extensions[action](id, digest);
		});
	}
}
