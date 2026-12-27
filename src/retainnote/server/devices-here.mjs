/**
 * Who has the RetainNote open now, and what each is looking at (其他设备: the Mac's own windows, an iPad's, another
 * computer's browser, let in by 其他设备访问): each page says so as it changes what it shows, and every while it is
 * open (`report`), and as it goes (`leave`); one not heard from for a while is gone. Every page is told the list
 * (`subscribe`, `event: devices` on /api/retainnote/events): the left column's foot says which others are there and
 * what they look at, a click opening the same here (接力). Kept only while the server runs.
 */

/** How long a page is taken to be there after it was last heard from (it says so every 25 s while open). */
export const GONE_AFTER = 70_000;

/** What a page may be looking at: a page of the notes, a conversation, or something else (its words only). */
function viewOf(view) {
	if (!view || typeof view !== 'object') return { kind: 'other', title: '' };
	const title = typeof view.title === 'string' ? view.title.trim().slice(0, 120) : '';
	if (view.kind === 'article' && typeof view.slug === 'string' && view.slug) return { kind: 'article', slug: view.slug.slice(0, 200), title };
	if (view.kind === 'chat' && typeof view.id === 'string' && view.id) return { kind: 'chat', id: view.id.slice(0, 200), title };
	return { kind: 'other', title };
}

export class DevicesHere {
	/** @type {Map<string, { client: string, device: string | null, view: ReturnType<typeof viewOf>, active: boolean, seen: number }>} */
	#pages = new Map();
	#channel;
	/** Pages that said they went: what they said before it and comes after (another connection) is not taken. */
	#left = new Set();
	#now;

	constructor({ now = () => Date.now() } = {}, channel, state) {
		this.#now = now;
		this.#channel = channel ?? { listeners: new Set(), timer: null, expire: () => this.expire() };
		if (state) {
			this.#pages = new Map(state.pages);
			this.#left = new Set(state.left);
		}
	}

	snapshot() {
		return { pages: [...this.#pages], left: [...this.#left] };
	}

	/**
	 * The page `client` (on `device`: null for this machine) is there, looking at `view`; `active`: in front, being used.
	 * One that went is not taken back, unless it says it is back (`back`: shown again from the browser's cache).
	 */
	report(client, device, view, active = true, { back = false } = {}) {
		if (!client) return this.list();
		if (this.#left.has(client)) {
			if (!back) return this.list();
			this.#left.delete(client);
		}
		this.#pages.set(client, { client, device: device ?? null, view: viewOf(view), active: Boolean(active), seen: this.#now() });
		this.#told();
		return this.list();
	}

	/** The page `client` is gone (closed, or gone to another address). */
	leave(client) {
		if (!client) return;
		this.#left.add(client);
		// A page loaded again is another; the ids of those gone kept a while only.
		if (this.#left.size > 1000) this.#left.delete(this.#left.values().next().value);
		if (this.#pages.delete(client)) this.#told();
	}

	/** The pages there now, the one used last first. */
	list() {
		this.#forgetGone();
		return [...this.#pages.values()].sort((a, b) => Number(b.active) - Number(a.active) || b.seen - a.seen).map(({ client, device, view, active, seen }) => ({ client, device, view, active, seen }));
	}

	/** Calls `listener` with the list each time it changes; returns the function that stops it. */
	subscribe(listener) {
		const channel = this.#channel;
		channel.listeners.add(listener);
		if (!channel.timer) {
			channel.timer = setInterval(channel.expire, 15_000);
			channel.timer.unref?.();
		}
		return () => {
			channel.listeners.delete(listener);
			if (!channel.listeners.size) {
				clearInterval(channel.timer);
				channel.timer = null;
			}
		};
	}

	close() {
		clearInterval(this.#channel.timer);
		this.#channel.timer = null;
	}

	expire() {
		if (this.#forgetGone()) this.#told();
	}

	#forgetGone() {
		const before = this.#now() - GONE_AFTER;
		let gone = false;
		for (const [client, page] of this.#pages) {
			if (page.seen < before) {
				this.#pages.delete(client);
				gone = true;
			}
		}
		return gone;
	}

	#told() {
		const list = this.list();
		for (const listener of this.#channel.listeners) listener(list);
	}
}
