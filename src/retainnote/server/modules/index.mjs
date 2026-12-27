import { loadModules } from '../core/modules.mjs';
import { workspaceModule } from './workspace.mjs';
import { settingsModule } from './settings.mjs';
import { articlesModule } from './articles.mjs';
import { filesModule } from './files.mjs';
import { driveModule } from './drive.mjs';
import { repositoriesModule } from './repositories.mjs';
import { terminalModule } from './terminal.mjs';
import { tasksModule } from './tasks.mjs';
import { capabilitiesModule } from './capabilities.mjs';
import { aiModule } from './ai.mjs';
import { monitorModule } from './monitor.mjs';
import { searchModule } from './search.mjs';
import { databasesModule } from './databases.mjs';
import { browserModule } from './browser.mjs';
import { updatesModule } from './updates.mjs';
import { modsModule } from './mods.mjs';
import { pluginsModule } from './plugins.mjs';
import { appsModule } from './apps.mjs';
import { remoteModule } from './remote.mjs';
import { collaborationModule } from './collaboration.mjs';
import { sharingModule } from './sharing.mjs';
import { eventsModule } from './events.mjs';

// Declaration order breaks ties between independent modules. Service dependencies determine installation order.
export const backendModules = Object.freeze([
	workspaceModule,
	settingsModule,
	articlesModule,
	driveModule,
	repositoriesModule,
	terminalModule,
	tasksModule,
	capabilitiesModule,
	aiModule,
	monitorModule,
	searchModule,
	browserModule,
	updatesModule,
	modsModule,
	pluginsModule,
	appsModule,
	filesModule,
	remoteModule,
	collaborationModule,
	sharingModule,
	databasesModule,
	eventsModule,
]);

export function backendContext({ projectRoot, httpServer, site, builds, desktopReview, devServer, logger = console } = {}) {
	const warn = message => logger.warn(`[retainnote] ${message}`);
	return { projectRoot, httpServer, site, builds, desktopReview, devServer, logger, warn };
}

export async function createBackend(options) {
	const { middleware, close, services } = await loadModules(backendModules, backendContext(options));
	return { middleware, close, updateBackend: services.updateBackend };
}
