import { loadModules } from '../core/modules.mjs';
import { installWorkspace } from './workspace.mjs';
import { installSettings } from './settings.mjs';
import { installArticles } from './articles.mjs';
import { installFiles } from './files.mjs';
import { installDrive } from './drive.mjs';
import { installRepositories } from './repositories.mjs';
import { installTerminal } from './terminal.mjs';
import { installTasks } from './tasks.mjs';
import { installCapabilities } from './capabilities.mjs';
import { installAi } from './ai.mjs';
import { installMonitor } from './monitor.mjs';
import { installSearch } from './search.mjs';
import { installDatabases } from './databases.mjs';
import { installBrowser } from './browser.mjs';
import { installUpdates } from './updates.mjs';
import { installMods } from './mods.mjs';
import { installPlugins } from './plugins.mjs';
import { installApps } from './apps.mjs';
import { installRemote } from './remote.mjs';
import { installCollaboration } from './collaboration.mjs';
import { installSharing } from './sharing.mjs';
import { installEvents } from './events.mjs';

// Providers before consumers. Routes bind only after every module has installed.
export const backendModules = Object.freeze([
	installWorkspace,
	installSettings,
	installArticles,
	installDrive,
	installRepositories,
	installTerminal,
	installTasks,
	installCapabilities,
	installAi,
	installMonitor,
	installSearch,
	installBrowser,
	installUpdates,
	installMods,
	installPlugins,
	installApps,
	installFiles,
	installRemote,
	installCollaboration,
	installSharing,
	installDatabases,
	installEvents,
]);

export function createBackend({ projectRoot, httpServer, site, builds, desktopReview, devServer, logger = console }) {
	const warn = message => logger.warn(`[retainnote] ${message}`);
	return loadModules(backendModules, { projectRoot, httpServer, site, builds, desktopReview, devServer, logger, warn });
}
