import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { articleSummary } from '../../../articles/schemas.mjs';
import { articleBundlePaths, resolveInside } from '../../../articles/bundle-paths.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { serverKernel } from '@blog/kernel/node.mjs';
import { pluginRoutes } from '../routes/plugins.mjs';

export function installPlugins({ projectRoot, blogRoot, privateRoot, settingsFile, testBlogRoot, logger, pluginSettings, updateBackend, capabilities, aiSide: ai, devServer, warn }, life) {
	// The title of an article, as its page says it (a plugin's notice).
	const articleTitle = async (slug) => articleSummary(await readFile(articleBundlePaths(blogRoot, slug).markdown, 'utf8'), '').title || null;
	const plugins = pluginSettings.disabled().then((disabled) => serverKernel(projectRoot, {
		projectRoot,
		jobProgram: (original) => updateBackend.program(original),
		blogRoot,
		settingsFile,
		privateFile: (name) => resolve(privateRoot, name),
		testing: Boolean(testBlogRoot),
		files: { articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory, inside: resolveInside, writeText: atomicWriteText },
		logger,
		// What a plugin tells the author of itself (a calculation over: plugins/job), as the RetainNote's other notices.
		notify: (notice) => ai.notify(notice),
		articleTitle,
	}, { warn, disabled, capabilities }));
	life.onClose(() => plugins.then(kernel => kernel.dispose()));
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
	const watcher = devServer?.watcher;
	if (watcher) {
		for (const event of ['add', 'unlink']) {
			watcher.on(event, forgetPluginFile);
			life.onClose(() => watcher.off(event, forgetPluginFile));
		}
		for (const event of ['add', 'change', 'unlink']) {
			watcher.on(event, refreshServerPlugin);
			life.onClose(() => watcher.off(event, refreshServerPlugin));
		}
	}
	life.routes(pluginRoutes);
	return { plugins };
}
