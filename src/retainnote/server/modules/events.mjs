import { eventRoutes, writeEvent } from '../routes/events.mjs';

export const eventsModule = {
	name: 'events',
	live: { writeEvent },
	handoff: { version: 1, methods: {}, functions: ['sendEvent'] },
	requires: [],
	provides: ['sendEvent'],
	install: installEvents,
	routes: [
		{
			register: eventRoutes,
			requires: [
				'watcher', 'appChanges', 'semantic', 'aiEvents', 'appearanceSettings', 'authorPrefs', 'devicesHere',
				'toReview', 'mods', 'aiColumns', 'sendEvent',
			],
		},
	],
};

// Event streams own their subscriptions until the client disconnects. Even
// already connected clients go through the currently active event formatter.
function installEvents({}, life) {
	return { sendEvent: (write, data, name, id) => life.live.writeEvent(write, data, name, id) };
}
