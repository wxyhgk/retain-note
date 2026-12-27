import { resolve, sep } from 'node:path';
import { createBackend } from '../retainnote/server/modules/index.mjs';
import { sayWhyItEnds } from '../retainnote/server/core/exit-log.mjs';

export default function retainnoteDev({ site, builds, desktopReview } = {}) {
	return {
		name: 'local-article-retainnote',
		apply: 'serve',
		// The editor is hundreds of modules: made ready when the server starts, not when the RetainNote is first opened.
		// apps/ is the apps' own: a page app is reloaded in its window when its files change (below), a project app by its
		// own server; the RetainNote's page is not reloaded for them (an .html outside its modules would reload it all).
		// .retainnote-cache/ is the RetainNote's own (the last good version's copy among it), not its source.
		config: () => ({ server: { warmup: { clientFiles: ['./src/retainnote/main.ts'] }, watch: { ignored: ['**/apps/**', '**/app-data/**', '**/.retainnote-cache/**'] } } }),
		// A plugin's file that nothing imports any more (its plugin was removed, and now it is written
		// again) is no dead end that would load the page again: the plugins' list (src/retainnote/plugin-modules.ts)
		// takes it in, and the RetainNote puts the plugin in without loading the page (src/retainnote/plugins.ts).
		// (Vite 8's hook for this: handleHotUpdate is not told of files made or removed.)
		hotUpdate({ file, modules }) {
			if (this.environment.name !== 'client' || !file.startsWith(resolve(this.environment.config.root, 'plugins') + sep)) return;
			return modules.filter((module) => module.importers.size > 0 || module.isSelfAccepting);
		},
		async configureServer(server) {
			sayWhyItEnds();
			const backend = await createBackend({
				projectRoot: server.config.root, httpServer: server.httpServer, logger: server.config.logger,
				site, builds, desktopReview, devServer: server,
			});
			server.middlewares.use(backend.middleware);
		},
	};
}
