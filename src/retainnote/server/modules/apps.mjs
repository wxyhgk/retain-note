import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { AppCapabilities } from '../apps/app-capabilities.mjs';
import { MiniApps } from '../apps/mini-apps.mjs';
import { AppData } from '../apps/app-data.mjs';
import { ProjectApps } from '../apps/project-apps.mjs';
import { AppCheckpoints } from '../apps/app-checkpoints.mjs';
import { AppPackages } from '../apps/app-packages.mjs';
import { forwardUpgrade, proxyToApp } from '../apps/app-proxy.mjs';
import { decodePathComponent, sendJson } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';
import { codeCache } from '../own-names.mjs';
import { appDataRoutes } from '../routes/app-data.mjs';
import { appPackageRoutes } from '../routes/app-packages.mjs';
import { appRoutes } from '../routes/apps.mjs';

export const appsModule = {
	name: 'apps',
	requires: ['projectRoot', 'notesRoot', 'privateRoot', 'programEnv', 'capabilities', 'logger'],
	provides: [
		'miniApps', 'appPackages', 'appData', 'projectApps', 'appCapabilities', 'appCheckpoints',
		'appChanges', 'appsReady',
	],
	install: installApps,
	routes: [
		{
			register: appRoutes,
			requires: [
				'notesRoot', 'tasks', 'appsReady', 'miniApps', 'appPackages', 'projectApps', 'appCapabilities',
				'appCheckpoints', 'programEnv', 'articleFolder', 'testing',
			],
		},
		{ register: appDataRoutes, requires: ['miniApps', 'appPackages', 'appData', 'appsReady'] },
		{ register: appPackageRoutes, requires: ['appPackages', 'miniApps', 'appCapabilities', 'appsReady'] },
	],
};

function installApps({ projectRoot, notesRoot: notes, privateRoot, programEnv, capabilities, logger }, life) {
	// 小程序: the tools of the notes' apps/ and the RetainNote's own (代码库, 图片库…), each in a floating window.
	const appsFolder = resolve(notes, 'apps');
	const builtInApps = resolve(projectRoot, 'apps');
	const miniApps = new MiniApps(appsFolder, { builtIn: builtInApps });
	const appData = new AppData(resolve(privateRoot, 'app-data'));
	// Those that are projects of their own, each run by its own development server (docs/apps-design.md).
	const projectApps = new ProjectApps({ env: () => programEnv(null, null) });
	// Their code as it was before an AI changed it, in the RetainNote's cache (out of git).
	const appCheckpoints = new AppCheckpoints(codeCache(projectRoot, 'app-checkpoints'));
	const appPackages = new AppPackages(resolve(privateRoot, 'app-packages'));
	const ready = Promise.withResolvers();
	const appsReady = ready.promise;
	life.onClose(() => {
		ready.resolve();
		projectApps.closeAll();
		appPackages.close();
	});
	const appCapabilities = new AppCapabilities(capabilities, { miniApps, projectApps, appData });
	const syncApp = (id, app) => {
		try {
			appCapabilities.sync(id, app);
		} catch (error) {
			logger.warn(`[retainnote] ${error instanceof Error ? error.message : error}`);
		}
	};
	life.onStart(() => {
		return Promise.all([miniApps.list(), appPackages.list()]).then(([apps, packages]) => {
			if (life.stopped) return;
			for (const app of [...apps, ...packages]) syncApp(app.id, app);
		}).catch((error) => logger.warn(`[retainnote] app capabilities: ${error instanceof Error ? error.message : error}`)).finally(() => ready.resolve());
	});
	// A page app's file changed: its windows load it again (a project app's own server does that for it).
	const changedApps = new Map();
	const appListeners = new Set();
	const appChanges = { subscribe: (listener) => (appListeners.add(listener), () => appListeners.delete(listener)) };
	const appsWatchers = [];
	life.onClose(() => {
		for (const watcher of appsWatchers) watcher.close();
		for (const timer of changedApps.values()) clearTimeout(timer);
	});
	const refreshApp = (id) => {
		if (!id || life.stopped) return;
		clearTimeout(changedApps.get(id));
		changedApps.set(id, setTimeout(() => {
			changedApps.delete(id);
			void appsReady.then(() => miniApps.get(id)).then((app) => {
				if (life.stopped) return;
				syncApp(id, app);
				if (app?.kind === 'page') for (const listener of appListeners) listener(id);
			}).catch((error) => logger.warn(String(error)));
		}, 150));
	};
	const watchApps = (folder) => {
		try {
			const appsWatcher = watch(folder, { recursive: true }, (_event, name) => refreshApp(String(name ?? '').split(sep, 1)[0]));
			appsWatcher.unref?.();
			// The folder gone, or the Mac out of watches (EMFILE): the apps no longer followed, the server kept going.
			appsWatcher.on('error', (error) => {
				appsWatcher.close();
				logger.warn(String(error));
			});
			appsWatchers.push(appsWatcher);
			return true;
		} catch (error) {
			if (error.code !== 'ENOENT') logger.warn(String(error));
			return false;
		}
	};
	for (const folder of new Set([appsFolder, builtInApps])) {
		if (watchApps(folder) || folder !== appsFolder) continue;
		// A new notes folder can acquire its first apps directory after startup.
		const parent = watch(notes, (_event, name) => {
			if (name !== 'apps' || !watchApps(folder)) return;
			parent.close();
			void miniApps.list().then((apps) => {
				for (const app of apps) refreshApp(app.id);
			}).catch((error) => logger.warn(String(error)));
		});
		parent.unref?.();
		parent.on('error', () => parent.close());
		appsWatchers.push(parent);
	}
	// A project app's development server's live line (its HMR), under its address.
	life.onUpgrade((request, socket, head) => {
		const id = (request.url ?? '').match(/^\/retainnote-apps\/([^/?]+)\//u)?.[1];
		const port = id ? projectApps.port(decodePathComponent(id)) : null;
		if (port) forwardUpgrade(request, socket, head, port);
	});
	const resources = { projectRoot, appsReady, projectApps, miniApps };
	life.use(async (request, response, rawPathname) => {
		// A 小程序's files, for its frame: the RetainNote's own origin, not sandboxed (the author's own tools).
		const appFileMatch = rawPathname.match(/^\/retainnote-apps\/([^/]+)\/(.*)$/u);
		if (!appFileMatch) return false;
		return (await serveApp(resources, request, response, rawPathname, appFileMatch)) !== false;
	});
	return { miniApps, appPackages, appData, projectApps, appCapabilities, appCheckpoints, appChanges, appsReady };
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
