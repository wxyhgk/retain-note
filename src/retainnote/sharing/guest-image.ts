import type { PageChannel } from './channel';

// One transfer at a time keeps a long illustrated note from filling the socket
// send buffer. Never forward a guest-provided URL to the owner's HTTP client.
type Transfers = { tail: Promise<unknown>; loading: Map<string, Promise<string>>; previews: Map<string, string>; size: number };
const queues = new WeakMap<PageChannel, Transfers>();
const cacheLimit = 12 * 1024 * 1024;
const raster = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/iu;
const unavailable = 'data:,';

export function guestImage(channel: PageChannel, src: string): Promise<string> {
	if (raster.test(src)) return Promise.resolve(src);
	if (!src || src.length > 2048 || /^(?:[a-z][\w+.-]*:|[\\/])/iu.test(src)) return Promise.resolve(unavailable);
	if (channel.state().ended) return Promise.resolve(unavailable);
	const queue: Transfers = queues.get(channel) ?? { tail: Promise.resolve(), loading: new Map(), previews: new Map(), size: 0 };
	if (!queues.has(channel)) {
		queues.set(channel, queue);
		const stop = channel.subscribe(() => {
			if (!channel.state().online) {
				stop();
				queues.delete(channel);
				queue.previews.clear();
			}
		});
	}
	const cached = queue.previews.get(src);
	if (cached) return Promise.resolve(cached);
	const existing = queue.loading.get(src);
	if (existing) return existing;
	const transfer = queue.tail.then(() => channel.image(src))
		.then(url => {
			if (queues.get(channel) !== queue || !raster.test(url)) return unavailable;
			// Redrawing a figure or changing its caption must not re-request its bytes.
			for (const [key, value] of queue.previews) {
				if (queue.size + url.length <= cacheLimit) break;
				queue.size -= value.length;
				queue.previews.delete(key);
			}
			queue.previews.set(src, url);
			queue.size += url.length;
			return url;
		}, () => unavailable)
		.finally(() => queue.loading.delete(src));
	queue.tail = transfer.then(() => {});
	queue.loading.set(src, transfer);
	return transfer;
}
