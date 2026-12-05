/**
 * Who wrote each page's last version through the RetainNote (its page, by the id it sends: `x-retainnote-client`; and
 * the device it is on, for another device of the author's: `x-retainnote-device`, set by the door other devices come in
 * by, remote/remote-access.mjs): told with the page as it is read, so that a page open elsewhere says 「iPad 改了这一页」
 * rather than 「磁盘上的改动」, and merges it in without asking it to be looked over. Kept only while the server runs,
 * for that version only (a later write from outside, an AI's, the terminal's, is no one's).
 */
export class LastWriters {
	/** @type {Map<string, { revision: string, client: string | null, device: string | null, collab: boolean }>} */
	#bySlug = new Map();

	/** The page `slug` written as `revision` by `writer`. */
	mark(slug, revision, writer) {
		if (!revision || (!writer.client && !writer.device)) {
			this.#bySlug.delete(slug);
			return;
		}
		this.#bySlug.set(slug, { revision, client: writer.client, device: writer.device, collab: Boolean(writer.collab) });
		// A few hundred pages at most are written in a session; the oldest let go past that.
		if (this.#bySlug.size > 500) this.#bySlug.delete(this.#bySlug.keys().next().value);
	}

	/** Who wrote `revision` of `slug`, if it was written through the RetainNote; null otherwise. */
	of(slug, revision) {
		const kept = this.#bySlug.get(slug);
		if (!kept || kept.revision !== revision) return null;
		return kept.collab ? { client: kept.client, device: kept.device, collab: true } : { client: kept.client, device: kept.device };
	}
}

/**
 * Who a request comes from: the page's id, and the device's name when it is another device's; `collab` when it writes
 * a page of 实时协同 as its scribe (`x-retainnote-collab`: what all the pages open on it wrote together, server/collab/).
 */
export function writerOf(headers) {
	const client = /^[\w-]{8,64}$/u.test(String(headers['x-retainnote-client'] ?? '')) ? String(headers['x-retainnote-client']) : null;
	let device = null;
	if (headers['x-retainnote-remote']) {
		try {
			device = decodeURIComponent(String(headers['x-retainnote-device'] ?? '')).trim().slice(0, 60) || null;
		} catch {
			device = null;
		}
	}
	return headers['x-retainnote-collab'] === '1' ? { client, device, collab: true } : { client, device };
}
