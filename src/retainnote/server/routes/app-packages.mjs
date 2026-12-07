import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

/**
 * Import, export and serve third-party static app packages.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'appPackages' | 'miniApps' | 'appCapabilities' | 'startupReady'> & { appsReady?: Promise<unknown> }} retainnote
 */
export function appPackageRoutes(api, { appPackages, miniApps, appCapabilities, startupReady, appsReady = startupReady?.apps ?? Promise.resolve() }) {
	api.post('/apps/packages', async ({ json }) => {
		await appsReady;
		const id = await appPackages.install(await json());
		appCapabilities.sync(id, await appPackages.metadata(id));
		return { id };
	});
	api.get('/apps/packages/:id/file/*path', async ({ params, response }) => {
		await appsReady;
		const file = await appPackages.file(params.id, params.path);
		if (!file) throw refuse(404, t('没有这个小程序文件'));
		response.setHeader('Content-Type', 'application/octet-stream');
		response.setHeader('X-Content-Type-Options', 'nosniff');
		response.setHeader('Cache-Control', 'no-store');
		response.end(file.body);
		return undefined;
	}, { streams: true });
	api.get('/apps/packages/:id/export', async ({ params, response }) => {
		await appsReady;
		const root = await miniApps.root(params.id);
		const bundle = root ? await appPackages.export(root) : await appPackages.exportById(params.id);
		if (!/^[a-z0-9][a-z0-9-]{0,47}$/u.test(params.id)) throw refuse(404, t('没有这个小程序'));
		response.setHeader('Content-Type', 'application/vnd.retainnote.app+json; charset=utf-8');
		response.setHeader('Content-Disposition', `attachment; filename="${params.id}.retainnoteapp"`);
		response.setHeader('Cache-Control', 'no-store');
		response.end(bundle);
		return undefined;
	}, { streams: true });
	api.post('/apps/packages/:id/view', async ({ params, json }) => { await appsReady; return appPackages.view(params.id, (await json())?.entry); });
}
