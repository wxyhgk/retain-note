import { resolve, sep } from 'node:path';
import { resolveInside } from '../../../articles/bundle-paths.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { serverKernel } from '@blog/kernel/node.mjs';
import { pluginRoutes } from '../routes/plugins.mjs';

export const pluginsModule = {
	name: 'plugins',
	handoff: { version: 1, methods: {} },
	requires: [
		'projectRoot', 'blogRoot', 'privateRoot', 'settingsFile', 'testBlogRoot', 'logger', 'pluginSettings',
		'articleFolder', 'articleTitle', 'jobProgram', 'capabilities', 'notify', 'devServer', 'warn',
	],
	provides: ['plugins'],
	install: installPlugins,
	routes: [
		{ register: pluginRoutes, requires: ['projectRoot', 'plugins', 'pluginSettings', 'capabilities', 'capabilitySettings'] },
	],
};

function installPlugins({
	projectRoot, blogRoot, privateRoot, settingsFile, testBlogRoot, logger, pluginSettings,
	articleFolder, articleTitle, jobProgram, capabilities, notify, devServer, warn,
}, life) {
	const { plugins } = life.resource('kernel', (owner, previous) => {
		const services = {
			projectRoot,
			jobProgram,
			blogRoot,
			settingsFile,
			privateFile: (name) => resolve(privateRoot, name),
			testing: Boolean(testBlogRoot),
			files: { articleFolder, inside: resolveInside, writeText: atomicWriteText },
			logger,
			// What a plugin tells the author of itself (a calculation over: plugins/job), as the RetainNote's other notices.
			notify,
			articleTitle,
		};
		// The host kernel already owns the loaded plugin fibers. Replace its
		// service bindings without registering the same capabilities twice.
		const server = previous?.server ?? services;
		const plugins = previous?.plugins ?? pluginSettings.disabled().then(disabled =>
			serverKernel(projectRoot, server, { warn, disabled, capabilities }));
		owner.onActive(() => Object.assign(server, services));
		owner.onShutdown(() => plugins.then(kernel => kernel.dispose()));
		return { server, plugins };
	});
	// A plugin's file made or removed: what Vite kept of it is forgotten, so that one written again where one was is read anew.
	const pluginsFolder = resolve(projectRoot, 'plugins') + sep;
	const refreshServerPlugin = (file) => {
		if (!file.startsWith(pluginsFolder) || !/^[^/]+\/server\.mjs$/u.test(file.slice(pluginsFolder.length))) return;
		void plugins.then((kernel) => kernel.refresh()).catch((error) => logger.warn(`[plugins] ${error.message}`));
	};
	const forgetPluginFile = (file) => {
		if (!file.startsWith(pluginsFolder)) return;
		const graph = devServer.environments?.client?.moduleGraph ?? devServer.moduleGraph;
		for (const module of graph?.getModulesByFile(file) ?? []) graph.invalidateModule(module, new Set(), Date.now(), true);
	};
	const slot = life.resource('watcher', owner => {
		const slot = {};
		const watcher = devServer?.watcher;
		if (!watcher) return slot;
		const listen = (event, key) => {
			const dispatch = file => slot[key](file);
			watcher.on(event, dispatch);
			owner.onClose(() => watcher.off(event, dispatch));
		};
		for (const event of ['add', 'unlink']) listen(event, 'forgetPluginFile');
		for (const event of ['add', 'change', 'unlink']) listen(event, 'refreshServerPlugin');
		return slot;
	});
	life.onReplace(() => Object.assign(slot, { refreshServerPlugin, forgetPluginFile }));
	return { plugins };
}
