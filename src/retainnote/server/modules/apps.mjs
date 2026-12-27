import { handleApp, upgradeApp } from '../apps/serve.live.mjs';
import { watch } from 'node:fs';
import { resolve, sep } from 'node:path';
import { AppCapabilities } from '../apps/app-capabilities.mjs';
import { MiniApps } from '../apps/mini-apps.mjs';
import { AppData } from '../apps/app-data.mjs';
import { ProjectApps } from '../apps/project-apps.mjs';
import { AppCheckpoints } from '../apps/app-checkpoints.mjs';
import { AppPackages } from '../apps/app-packages.mjs';
import { codeCache } from '../own-names.mjs';
import { appDataRoutes } from '../routes/app-data.mjs';
import { appPackageRoutes } from '../routes/app-packages.mjs';
import { appRoutes } from '../routes/apps.mjs';

export const appsModule = {
	name: 'apps',
	handoff: { version: 1, forward: ['miniApps', 'appPackages', 'appData', 'projectApps', 'appCapabilities', 'appChanges'], methods: { appCheckpoints: ['list', 'restore', 'save'] } },
	live: { handleApp, upgradeApp },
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
	const { miniApps, appPackages, appData, projectApps, appCapabilities, appChanges, appsReady } = life.resource('runtime', (owner, previous) => {
		// 小程序: the tools of the notes' apps/ and the RetainNote's own (代码库, 图片库…), each in a floating window.
		const appsFolder = resolve(notes, 'apps');
		const builtInApps = resolve(projectRoot, 'apps');
		const miniApps = new MiniApps(appsFolder, { builtIn: builtInApps });
		const appData = new AppData(resolve(privateRoot, 'app-data'));
		// Those that are projects of their own, each run by its own development server (docs/apps-design.md).
		const projectApps = new ProjectApps({ env: () => programEnv(null, null) });
		const appPackages = new AppPackages(resolve(privateRoot, 'app-packages'));
		appData.adopt(previous?.appData);
		projectApps.adopt(previous?.projectApps);
		appPackages.adopt(previous?.appPackages);
		owner.onActive(() => appPackages.activate());
		const ready = previous?.ready ?? Promise.withResolvers();
		const appsReady = ready.promise;
		owner.onShutdown(() => {
			ready.resolve();
			projectApps.closeAll();
			appPackages.close();
		});
		const appCapabilities = new AppCapabilities(capabilities, { miniApps, projectApps, appData });
		appCapabilities.adopt(previous?.appCapabilities);
		const syncApp = (id, app) => {
			try {
				appCapabilities.sync(id, app);
			} catch (error) {
				logger.warn(`[retainnote] ${error instanceof Error ? error.message : error}`);
			}
		};
		owner.onStart(() => {
			return Promise.all([miniApps.list(), appPackages.list()]).then(([apps, packages]) => {
				if (owner.stopped) return;
				for (const app of [...apps, ...packages]) syncApp(app.id, app);
			}).catch((error) => logger.warn(`[retainnote] app capabilities: ${error instanceof Error ? error.message : error}`)).finally(() => ready.resolve());
		});
		// A page app's file changed: its windows load it again (a project app's own server does that for it).
		const changedApps = new Map();
		const pending = [...(previous?.changedApps.keys() ?? [])];
		const appListeners = previous?.appListeners ?? new Set();
		const appChanges = { subscribe: (listener) => (appListeners.add(listener), () => appListeners.delete(listener)) };
		const appsWatchers = [];
		owner.onClose(() => {
			for (const watcher of appsWatchers) watcher.close();
			for (const timer of changedApps.values()) clearTimeout(timer);
		});
		const refreshApp = (id) => {
			if (!id || owner.stopped) return;
			clearTimeout(changedApps.get(id));
			changedApps.set(id, setTimeout(() => {
				changedApps.delete(id);
				void appsReady.then(() => miniApps.get(id)).then((app) => {
					if (owner.stopped) return;
					syncApp(id, app);
					if (app?.kind === 'page') for (const listener of appListeners) listener(id);
				}).catch((error) => logger.warn(String(error)));
			}, 150));
		};
		owner.onActive(() => pending.forEach(refreshApp));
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
		return { miniApps, appPackages, appData, projectApps, appCapabilities, appChanges, appsReady, ready, appListeners, changedApps };
	});
	// Their code as it was before an AI changed it, in the RetainNote's cache (out of git).
	const appCheckpoints = new AppCheckpoints(codeCache(projectRoot, 'app-checkpoints'));
	const resources = { projectRoot, appsReady, projectApps, miniApps };
	life.onUpgrade((request, socket, head) => life.live.upgradeApp(projectApps, request, socket, head));
	life.use((request, response, path, live) => live.handleApp(resources, request, response, path));
	return { miniApps, appPackages, appData, projectApps, appCapabilities, appCheckpoints, appChanges, appsReady };
}
