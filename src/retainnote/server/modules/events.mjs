import { eventRoutes } from '../routes/events.mjs';

export function installEvents(_services, life) {
	life.routes(eventRoutes);
}
