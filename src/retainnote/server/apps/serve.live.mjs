import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { forwardUpgrade, proxyToApp } from './app-proxy.mjs';
import { decodePathComponent, sendJson } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';

// A project app's development server's live line (its HMR), under its address.
export function upgradeApp(projectApps, request, socket, head) {
	const id = (request.url ?? '').match(/^\/retainnote-apps\/([^/?]+)\//u)?.[1];
	const port = id ? projectApps.port(decodePathComponent(id)) : null;
	if (port) forwardUpgrade(request, socket, head, port);
}

export async function handleApp(resources, request, response, rawPathname) {
	// A 小程序's files, for its frame: the RetainNote's own origin, not sandboxed (the author's own tools).
	const appFileMatch = rawPathname.match(/^\/retainnote-apps\/([^/]+)\/(.*)$/u);
	if (!appFileMatch) return false;
	return (await serveApp(resources, request, response, rawPathname, appFileMatch)) !== false;
}

async function serveApp({ projectRoot, appsReady, projectApps, miniApps }, request, response, rawPathname, appFileMatch) {
	// Only to the RetainNote's own pages (its frames, the app's own files) and to the author typing the address:
	// not sandboxed, an app opened by another site would act as the RetainNote.
	const site = request.headers['sec-fetch-site'];
	if (site && site !== 'same-origin' && site !== 'none') return sendJson(response, 403, { error: t('小程序只能在 RetainNote 里打开') });
	const id = decodePathComponent(appFileMatch[1]);
	const tail = appFileMatch[2];
	// The notes' Inter for an app's page (mini-apps.mjs's injected style): one file, from the
	// package the host itself loads it through; absent (a bundled app), the stack falls back.
	if (id === 'fonts' && tail === 'inter-latin-wght-normal.woff2') {
		try {
			const body = await readFile(resolve(projectRoot, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));
			response.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
			return response.end(body);
		} catch {
			return sendJson(response, 404, { error: t('没有这个字体') });
		}
	}
	await appsReady;
	if ((tail === 'api' || tail.startsWith('api/')) && (projectApps.ownsBackend(id) || (await miniApps.get(id))?.managedBackend)) {
		const port = projectApps.backendPort(id);
		if (!port) return sendJson(response, 503, { error: t('这个应用的后端暂不可用') });
		const path = tail.slice(3) || '/';
		return proxyToApp(request, response, port, path + (request.url ?? '').slice(rawPathname.length));
	}
	// A project app: what its own development server answers, once it runs (its window starts it).
	const port = projectApps.port(id);
	if (port) return proxyToApp(request, response, port);
	if (await miniApps.dev(id)) return sendJson(response, 503, { error: t('这个应用还没有启动：在它的窗口里点「重启」') });
	if (request.method !== 'GET') return false;
	try {
		const found = await miniApps.file(decodePathComponent(appFileMatch[1]), decodePathComponent(appFileMatch[2]));
		if (!found) return sendJson(response, 404, { error: t('没有这个小程序文件') });
		response.writeHead(200, {
			'Content-Type': found.type,
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
		});
		return response.end(found.body);
	} catch (error) {
		const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
		return sendJson(response, status, { error: error instanceof Error ? error.message : t('读不到小程序文件') });
	}
}
