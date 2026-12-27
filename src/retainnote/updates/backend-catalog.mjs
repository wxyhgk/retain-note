// Stable release IDs. The order is the tie breaker for independent modules.
// Keep this data-only: the publisher and the feed must not start a backend.
export const backendNames = Object.freeze([
	'workspace', 'settings', 'articles', 'drive', 'repositories', 'terminal', 'tasks',
	'capabilities', 'ai', 'monitor', 'search', 'browser', 'updates', 'mods', 'plugins',
	'apps', 'files', 'remote', 'collaboration', 'sharing', 'databases', 'events',
]);

export const backendEntries = Object.freeze(Object.fromEntries(backendNames.map(name =>
	['backend-' + name, 'src/retainnote/server/modules/' + name + '.mjs'])));
export const kernelId = 'server-kernel';
export const serverPackages = Object.freeze({
	...backendEntries,
	[kernelId]: 'src/retainnote/server/core/kernel.mjs',
});
export const isBackend = id => Object.hasOwn(serverPackages, id);
