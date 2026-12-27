import { backendNames } from '../../updates/backend-catalog.mjs';
import { loadModules } from '../core/modules.mjs';
import { installPackages } from '../core/packages.mjs';
import * as workspace from './workspace.mjs';
import * as settings from './settings.mjs';
import * as articles from './articles.mjs';
import * as files from './files.mjs';
import * as drive from './drive.mjs';
import * as repositories from './repositories.mjs';
import * as terminal from './terminal.mjs';
import * as tasks from './tasks.mjs';
import * as capabilities from './capabilities.mjs';
import * as ai from './ai.mjs';
import * as monitor from './monitor.mjs';
import * as search from './search.mjs';
import * as databases from './databases.mjs';
import * as browser from './browser.mjs';
import * as updates from './updates.mjs';
import * as mods from './mods.mjs';
import * as plugins from './plugins.mjs';
import * as apps from './apps.mjs';
import * as remote from './remote.mjs';
import * as collaboration from './collaboration.mjs';
import * as sharing from './sharing.mjs';
import * as events from './events.mjs';

// Declaration order breaks ties between independent modules. Service dependencies determine installation order.
const entries = {
	workspace, settings, articles, drive, repositories, terminal, tasks, capabilities, ai, monitor,
	search, browser, updates, mods, plugins, apps, files, remote, collaboration, sharing, databases, events,
};
export const backendModules = Object.freeze(backendNames.map(name => {
	const entry = entries[name];
	return { ...entry[name + 'Module'], setupHash: entry.setupHash, resourceHash: entry.resourceHash };
}));

export function backendContext({ projectRoot, httpServer, site, builds, desktopReview, devServer, logger = console } = {}) {
	const warn = message => logger.warn(`[retainnote] ${message}`);
	return { projectRoot, httpServer, site, builds, desktopReview, devServer, logger, warn };
}

export async function createBackend(options) {
	const context = backendContext(options);
	const { middleware, close, services, packages } = options.store
		? await installPackages(backendModules, context, options.store)
		: await loadModules(backendModules, context);
	return { middleware, close, updateBackend: services.updateBackend, packages };
}
