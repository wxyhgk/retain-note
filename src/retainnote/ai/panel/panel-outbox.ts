import type { ChoiceStorage, Said } from './panel-types.ts';

// Kettu src/agent-host/sessions.ts queueOnce, closedView, resumeQueue. Only the panel drains these
// messages: they go through /prompt with the original request ID, never through the server's /queue.
// One key per message, so two windows can enqueue without replacing each other's work.
const prefix = (chat: string) => 'retainnote.ai.outbox.' + encodeURIComponent(chat) + '.';
const key = (chat: string, id: string) => prefix(chat) + id;

function read(raw: string | null): Said | null {
	try {
		const row = JSON.parse(raw ?? 'null');
		if (typeof row?.id !== 'string' || !/^[a-z0-9-]{1,128}$/iu.test(row.id) || typeof row.text !== 'string' || !row.text.trim() || !Number.isFinite(row.order)) return null;
		if (row.claim !== undefined && (typeof row.claim?.id !== 'string' || !['steer', 'prompt'].includes(row.claim.action))) return null;
		return { id: row.id, text: row.text, order: row.order, ...(row.claim ? { claim: row.claim } : {}),
			...(typeof row.open === 'string' && row.open ? { open: row.open } : {}), mentions: [], quotes: [], pictures: [], files: [], pastes: [] };
	} catch {
		return null;
	}
}

export function panelOutbox(storage: ChoiceStorage, warn: () => void) {
	let latest = 0;
	function persist(chat: string, said: Said): boolean {
		const name = key(chat, said.id);
		const raw = JSON.stringify({ id: said.id, text: said.text, order: said.order, open: said.open, claim: said.claim });
		storage.set(name, raw);
		return storage.get(name) === raw;
	}
	function enqueue(chat: string, said: Said): Said {
		if (!storage.keys || !said.text || said.also?.length || said.mentions.length || said.quotes.length || said.files.length || said.pastes.length ||
			said.pictures.length || said.chats?.length || said.kept?.length || said.keptFiles?.length || said.note || said.rewind) return said;
		const entry = { ...said, order: said.order ?? Math.max(Date.now(), latest + 1) };
		latest = Math.max(latest, entry.order);
		if (persist(chat, entry)) return entry;
		warn();
		return said;
	}
	function remove(chat: string, said: Said): void {
		if (said.order !== undefined) storage.set(key(chat, said.id), null);
	}
	function load(chat: string): Said[] {
		try {
			const list: Said[] = [];
			for (const name of storage.keys?.() ?? []) {
				if (!name.startsWith(prefix(chat))) continue;
				const row = read(storage.get(name));
				if (row && name === key(chat, row.id)) list.push(row);
			}
			list.sort((a, b) => a.order! - b.order! || a.id.localeCompare(b.id));
			latest = Math.max(latest, list.at(-1)?.order ?? 0);
			return list;
		} catch {
			return [];
		}
	}
	/** The write-ahead claim survives a crash/lost HTTP reply. A stale window cannot revive a removed message.
	 * The server's existing send receipts also collapse simultaneous requests on browsers without Web Locks.
	 * `ready` is asked once its turn has come, before it is claimed: false, it is neither claimed nor posted. */
	async function deliver(chat: string, said: Said, steer: boolean, post: () => Promise<void>, ready: () => Promise<boolean> = async () => true): Promise<void> {
		if (said.order === undefined) {
			if (await ready()) await post();
			return;
		}
		const run = async () => {
			if (!(await ready())) return;
			const current = read(storage.get(key(chat, said.id)));
			if (!current || current.claim?.id !== said.claim?.id || current.text !== said.text || current.open !== said.open) return;
			const claimed: Said = { ...current, claim: { id: crypto.randomUUID(), action: steer ? 'steer' : 'prompt' } };
			if (!persist(chat, claimed)) {
				warn();
				return;
			}
			await post();
			if (read(storage.get(key(chat, said.id)))?.claim?.id === claimed.claim?.id) remove(chat, said);
		};
		return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(prefix(chat), run) : run();
	}
	function watch(chat: string, changed: () => void): () => void {
		if (typeof window === 'undefined') return () => {};
		const listener = (event: StorageEvent) => {
			if (!event.key || event.key.startsWith(prefix(chat))) changed();
		};
		window.addEventListener('storage', listener);
		return () => window.removeEventListener('storage', listener);
	}
	return { enqueue, load, remove, deliver, watch };
}
