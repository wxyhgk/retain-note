/** How a stream of the server's events (EventSource) is followed when its connection is lost. */
export type FollowOptions = {
	/**
	 * Followed again: the browser tries again by itself; when the server refused it (the stream closed), opened again
	 * here, after 1 s, then twice as long each time up to 15 s (back to 1 s once something comes). Otherwise closed at
	 * the first loss.
	 */
	reconnect?: boolean;
	/** Told each time the connection is lost (before it is followed again, or closed). */
	onLost?: () => void;
	/**
	 * Gone on from where it was when opened again here (`since`: the id of the last event had), as the browser's own
	 * retry does (Last-Event-ID): a conversation's stream then sends only what was missed (conversation-events.ts).
	 */
	resume?: boolean;
};

const FIRST_WAIT = 1000;
const LONGEST_WAIT = 15_000;

/**
 * Follows the server's events at `url` (each message's data, JSON, given to `listener`): a conversation, a 问问, the
 * background tasks. Returns the function that stops. The page's one line of news (`/api/retainnote/events`, many
 * listeners on one connection, never closed) is common/disk-events.ts.
 */
export function follow<T>(url: string, listener: (event: T) => void, { reconnect = false, onLost, resume = false }: FollowOptions = {}): () => void {
	let source: EventSource | null = null;
	let over = false;
	let timer = 0;
	let wait = FIRST_WAIT;
	let last = '';
	const open = () => {
		const opened = new EventSource(resume && last ? `${url}${url.includes('?') ? '&' : '?'}since=${encodeURIComponent(last)}` : url);
		source = opened;
		opened.addEventListener('message', (event) => {
			wait = FIRST_WAIT;
			if (event.lastEventId) last = event.lastEventId;
			listener(JSON.parse(event.data) as T);
		});
		opened.addEventListener('error', () => {
			if (over) return;
			onLost?.();
			if (!reconnect) {
				opened.close();
				return;
			}
			// Still trying by itself; refused by the server (closed): here, after a while.
			if (opened.readyState !== EventSource.CLOSED) return;
			timer = window.setTimeout(open, wait);
			wait = Math.min(wait * 2, LONGEST_WAIT);
		});
	};
	open();
	return () => {
		over = true;
		window.clearTimeout(timer);
		source?.close();
	};
}
