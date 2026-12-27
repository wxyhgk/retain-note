import { eventRoutes } from '../routes/events.mjs';

export const eventsModule = {
	name: 'events',
	requires: [],
	provides: [],
	routes: [
		{
			register: eventRoutes,
			requires: [
				'watcher', 'appChanges', 'semantic', 'aiEvents', 'appearanceSettings', 'authorPrefs', 'devicesHere',
				'toReview', 'mods', 'aiColumns',
			],
		},
	],
};
