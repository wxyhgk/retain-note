import { t } from '@blog/i18n/index.mjs';
import { MAX_APP_FILE } from '../apps/app-data.mjs';
import { refuse } from '../api.mjs';

async function fileBody(request) {
	if (Number(request.headers['content-length']) > MAX_APP_FILE) throw refuse(413, t('小程序数据文件过大'));
	const chunks = [];
	let size = 0;
	for await (const chunk of request.iterator({ destroyOnReturn: false })) {
		size += chunk.length;
		if (size > MAX_APP_FILE) throw refuse(413, t('小程序数据文件过大'));
		chunks.push(chunk);
	}
	return Buffer.concat(chunks, size);
}

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'miniApps' | 'appPackages' | 'appData' | 'startupReady'> & { appsReady?: Promise<unknown> }} retainnote
 */
export function appDataRoutes(api, { miniApps, appPackages, appData, startupReady, appsReady = startupReady?.apps ?? Promise.resolve() }) {
	const readPath = async ({ id, name }) => {
		await appsReady;
		const app = await miniApps.get(id) ?? await appPackages?.metadata(id);
		if (app?.kind === 'package' && !app.permissions.includes('data')) throw refuse(403, t('小程序没有声明数据权限'));
		if (!app || app.problem) throw refuse(404, t('没有这个小程序'));
		return { id, name };
	};
	api.get('/apps/:id/data/json/:name', async ({ params }) => {
		const { id, name } = await readPath(params);
		return appData.readJson(id, name);
	});
	api.get('/apps/:id/data', async ({ params }) => {
		const { id } = await readPath(params);
		return { files: await appData.list(id) };
	});
	api.put('/apps/:id/data/json/:name', async ({ params, json }) => {
		const { id, name } = await readPath(params);
		const { value, expectedRevision } = await json();
		return appData.writeJson(id, name, value, expectedRevision);
	});
	api.get('/apps/:id/data/file/:name', async ({ params, response }) => {
		const { id, name } = await readPath(params);
		const found = await appData.readFile(id, name);
		response.setHeader('Cache-Control', 'no-store');
		if (!found) {
			response.statusCode = 204;
			response.end();
			return;
		}
		response.setHeader('Content-Type', 'application/octet-stream');
		response.setHeader('X-Content-Type-Options', 'nosniff');
		response.setHeader('X-RetainNote-Revision', found.revision);
		response.setHeader('Content-Length', found.bytes.length);
		response.end(found.bytes);
	}, { streams: true });
	api.put('/apps/:id/data/file/:name', async ({ params, request, query }) => {
		const { id, name } = await readPath(params);
		const revision = query.get('revision');
		return appData.writeFile(id, name, await fileBody(request), revision === 'new' ? null : revision ?? undefined);
	}, { body: 'application/octet-stream' });
}
