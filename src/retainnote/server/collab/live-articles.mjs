// 实时协同（试验）: one Y.Doc per page open with it on, kept by this server, served by Hocuspocus on the RetainNote's own
// port. Adapted from Ramet (AGPL, its author allows the copy): packages/server/src/collab.ts (createHocuspocus's hooks,
// drainDocWrites, isEmptyUpdate) and packages/server/src/index.ts ~584-623 (the upgrade: a WebSocketServer of no server
// of its own, the request checked first, then handleUpgrade → handleConnection), commit abdad24. Postgres → files in the
// notes' .retainnote-cache/collab/; cookie sessions → this machine's own pages and the devices paired by 其他设备访问.
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';

import { Hocuspocus } from '@hocuspocus/server';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';

import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { upgradeDocument } from './upgrade.live.mjs';

export { COLLAB_PATH } from './upgrade.live.mjs';
/** A page's document: `article:<slug>`, its body only (its properties stay the file's). */
export const DOC_PREFIX = 'article:';
/** The body's fragment, as y-prosemirror names it by default. */
export const BODY = 'prosemirror';
/**
 * How the body's blocks are put in it, said by the page that joins (its token's `format`). 2: a toggle's title is a line
 * in it (toggle-block.ts). A window left open since before does not know that line, and its editor deletes from the
 * shared document what it does not know: it is refused, and goes on with the file alone.
 */
export const BODY_FORMAT = 2;
/** Compact the append-only update log after this many CRDT changes, even during continuous typing. */
export const UPDATE_COMPACT_THRESHOLD = 200;

/**
 * The pages written with 实时协同 on. The Markdown file stays the truth; the Y.Doc is what the pages open share while
 * they are open, and is kept (`<slug>.yjs`, with `<slug>.json`: `{ revision, body, epoch }`, the file's revision it was
 * last written as or seeded from) so that edits not written yet survive the server going away:
 * - Markdown ⇄ Y happens in a page, not here (the editor's blocks and its faithful Markdown are only there). A page
 *   with nothing kept is filled from the file by one page (`seed`), the others wait (`ready`); what it filled is kept at
 *   once, or a later load would grow the same text again beside it.
 * - Written back by one page, the scribe (the one the author last used; another when it goes): told to (`store`) a
 *   while after the edits stop (Hocuspocus's debounce, ~2 s, at most ~10 s), it writes the page through the RetainNote's
 *   own PUT (`x-retainnote-collab`), and `written()` is told the revision it made.
 * - Kept for a file changed since (an AI, the terminal: its revision is not the one kept): let go, and seeded again
 *   from the file (phase 1; merging the two is phase 2).
 * - `epoch`: the line of descent of a document. A page that comes back (the server restarted) with another epoch than
 *   the document's would bring its old state into one seeded anew, doubling the text: it is refused (`stale`) and
 *   joins afresh.
 */
export class LiveArticles {
	/** @type {Map<string, Promise<Live>>} */
	#records = new Map();
	#outside = new Set();
	#watcher;
	/** Following the disk, while a document is open (the watcher runs only while someone listens). */
	#channel;
	#handlers;
	#wss;
	/** Writes of the documents' state under way (drainWrites waits for them). */
	#pending = new Set();

	/**
	 * @param {{
	 *   folder: string,
	 *   snapshot: (slug: string) => Promise<{ source: string, revision: string }>,
	 *   watcher?: { subscribe(listener: (changes: Array<{ slug: string, paths: string[] }>) => void): () => void },
	 *   debounce?: number,
	 *   maxDebounce?: number,
	 *   timeout?: number,
	 *   host?: string,
	 *   log?: (message: string) => void,
	 * }} options `folder`: where the documents are kept (the notes' .retainnote-cache/collab); `snapshot`: the page's file
	 * as it is now (articles.snapshot)
	 */
	constructor({ folder, snapshot, watcher, debounce = 2000, maxDebounce = 10_000, timeout = 30_000, host = hostname().replace(/\.local$/u, ''), log = (message) => console.warn(message) }, previous = null) {
		this.folder = folder;
		this.snapshot = snapshot;
		this.host = host;
		this.log = log;
		const live = this;
		const retained = previous?.handoff();
		this.#channel = retained?.channel ?? { unwatch: null };
		if (retained) {
			this.#records = retained.records;
			this.#outside = retained.outside;
			this.#pending = retained.pending;
		}
		this.#wss = retained?.wss ?? new WebSocketServer({ noServer: true });
		const handlers = {
			quiet: true,
			debounce,
			maxDebounce,
			// A line that says nothing is closed after this long; one that is open, pinged as often.
			timeout,
			// The page's token says the document's epoch it holds, if it held one (a reconnection).
			async onAuthenticate({ documentName, token }) {
				const slug = slugOf(documentName);
				if (!slug) throw refusal('unknown-page');
				let record;
				try {
					record = await live.#record(slug);
				} catch {
					throw refusal('unknown-page');
				}
				if (told(token)?.format !== BODY_FORMAT) throw refusal('stale');
				const held = epochOf(token);
				if (held && held !== record.epoch) throw refusal('stale');
			},
			async onLoadDocument({ document, documentName }) {
				const record = await live.#record(slugOf(documentName));
				if (record.state) Y.applyUpdate(document, record.state);
				record.state = null;
				record.document = document;
				// What was kept may hold edits not written yet: the first scribe looks (an equal file is not written again).
				record.dirty = record.seeded;
				return document;
			},
			async connected({ documentName, connectionInstance, context, requestParameters }) {
				const record = await live.#record(slugOf(documentName));
				const client = /^[\w-]{8,64}$/u.test(requestParameters.get('client') ?? '') ? requestParameters.get('client') : null;
				record.members.set(connectionInstance.socketId, { connection: connectionInstance, client, device: context.device ?? null, remote: Boolean(context.remote), active: 0, joined: Date.now() });
				send(connectionInstance, { t: 'hello', device: context.device ?? null, host: context.remote ? live.host : null });
				if (record.seeded) send(connectionInstance, { t: 'ready', epoch: record.epoch });
				else live.#askSeed(record);
				live.#chooseScribe(record);
			},
			async onStateless({ connection, documentName, payload }) {
				const record = await live.#record(slugOf(documentName));
				let message;
				try {
					message = JSON.parse(payload);
				} catch {
					return;
				}
				const member = record.members.get(connection.socketId);
				if (!member) return;
				if (message?.t === 'seeded' && record.seeder === connection.socketId) await live.#seeded(record, String(message.revision ?? ''));
				else if (message?.t === 'active') {
					member.active = Date.now();
					live.#chooseScribe(record);
				}
			},
			async onChange({ documentName, update }) {
				const record = await live.#record(slugOf(documentName));
				record.dirty = true;
				await live.#append(record, update);
			},
			async onStoreDocument({ document, documentName }) {
				const record = await live.#record(slugOf(documentName));
				await live.#keep(record, document);
				const scribe = record.scribe && record.members.get(record.scribe);
				if (record.dirty && record.seeded && scribe) {
					record.dirty = false;
					send(scribe.connection, { t: 'store' });
				}
			},
			async onDisconnect({ documentName, socketId }) {
				const record = await live.#record(slugOf(documentName));
				record.members.delete(socketId);
				if (record.seeder === socketId) {
					record.seeder = null;
					live.#askSeed(record);
				}
				if (record.scribe === socketId) {
					record.scribe = null;
					live.#chooseScribe(record);
				}
			},
			async afterUnloadDocument({ documentName }) {
				// Read again from what is kept, and checked against the file, the next time it is opened.
				live.#records.delete(slugOf(documentName));
				if (!live.#records.size) live.#unwatch();
			},
		};
		this.#handlers = handlers;
		this.#watcher = watcher ?? null;
		const channel = this.#channel;
		// Hocuspocus owns the Y documents and active sockets. Dispatch every
		// subsequent operation through the committed generation's private methods.
		if (!retained) this.activate();
		this.hocuspocus = retained?.hocuspocus ?? new Hocuspocus(Object.fromEntries(
			Object.entries(handlers).map(([key, value]) => [key, typeof value === 'function'
				? (...args) => channel.handlers[key](...args) : value]),
		));
	}

	handoff() {
		return { channel: this.#channel, records: this.#records, outside: this.#outside, pending: this.#pending,
			wss: this.#wss, hocuspocus: this.hocuspocus };
	}

	activate() {
		this.#channel.handlers = this.#handlers;
		this.#channel.changed = changes => this.#changedOnDisk(changes);
	}

	/**
	 * A WebSocket to the RetainNote's server: taken if it is to COLLAB_PATH (true), refused there unless it comes from the
	 * RetainNote's own page on this machine, or from another device through 其他设备访问 (remote-access.mjs, which checks
	 * the device first and asks as the RetainNote's page). WebSockets are not held back by CORS: the same checks as the API's
	 * (api.mjs `fromRetainNote`), the Host's too (Vite's host check does not see an upgrade: a page of another name made to
	 * point at this machine would pass the Origin check alone).
	 */
	upgrade(request, socket, head, handle = upgradeDocument) {
		return handle(this.#wss, this.hocuspocus, request, socket, head);
	}

	/**
	 * The scribe wrote the page (PUT /articles/:slug with `x-retainnote-collab`): the file is now `revision`, its body
	 * the document's as it was. Kept with the document as it is now, so that the two stay in step.
	 */
	async written(slug, revision, source) {
		if (!SLUG_PATTERN.test(slug) || !revision) return;
		const found = this.#records.get(slug);
		const record = found ? await found.catch(() => null) : null;
		if (record) {
			record.revision = revision;
			record.body = bodyOf(source);
			if (record.document) await this.#keep(record, record.document);
			return;
		}
		// Gone meanwhile (the last page left as it wrote): what was kept as it went, told the revision.
		const kept = await this.#readKept(slug);
		if (kept.meta) await this.#writeMeta(slug, { ...kept.meta, revision, body: bodyOf(source) });
	}

	/** Told of each change of a page's text on disk that is not a scribe's write (an AI's, the terminal's): `{ slug, revision }`. */
	onOutside(listener) {
		this.#outside.add(listener);
		return () => this.#outside.delete(listener);
	}

	/** The pages connected to `slug`'s document now: `{ client, device, scribe }` (for tests and the log). */
	members(slug) {
		const found = this.#records.get(slug);
		return found ? found.then((record) => [...record.members.entries()].map(([id, member]) => ({ client: member.client, device: member.device, scribe: record.scribe === id }))) : Promise.resolve([]);
	}

	/** Waits for the documents' writes under way. */
	async drainWrites() {
		while (this.#pending.size) await Promise.allSettled([...this.#pending]);
	}

	async close() {
		this.#unwatch();
		this.hocuspocus.closeConnections();
		await this.drainWrites();
		this.#wss.close();
	}

	// ---- the documents ----

	/** `slug`'s record: what is kept of it, if it is still the file's, else a new epoch to be seeded. */
	#record(slug) {
		if (!slug) return Promise.reject(new Error('unknown page'));
		let found = this.#records.get(slug);
		if (!found) {
			found = this.#load(slug);
			this.#records.set(slug, found);
			found.catch(() => {
				this.#records.delete(slug);
				if (!this.#records.size) this.#unwatch();
			});
			// A document open: the disk followed (a page not open is checked against its file as it is opened).
			this.#channel.unwatch ??= this.#watcher?.subscribe((changes) => void this.#channel.changed(changes)) ?? null;
		}
		return found;
	}

	#unwatch() {
		this.#channel.unwatch?.();
		this.#channel.unwatch = null;
	}

	async #load(slug) {
		const file = await this.snapshot(slug);
		const kept = await this.#readKept(slug);
		/** @type {Live} */
		const record = { slug, epoch: randomUUID(), revision: null, body: null, state: null, seeded: false, seeder: null, scribe: null, members: new Map(), dirty: false, document: null, updates: 0, persistence: Promise.resolve() };
		if (kept.meta && kept.state && kept.meta.revision === file.revision && typeof kept.meta.epoch === 'string') {
			Object.assign(record, { epoch: kept.meta.epoch, revision: kept.meta.revision, body: kept.meta.body ?? null, state: kept.state, seeded: true, updates: kept.updates });
			if (kept.validUpdates && kept.validUpdates.length !== kept.updateBytes) {
				await writeAtomically(this.#paths(slug).updates, kept.validUpdates);
			}
		} else if (kept.meta || kept.state) {
			// The file changed since (or what was kept is half there): let go, seeded anew from the file.
			await this.#forget(slug);
		}
		return record;
	}

	/** One page asked to fill the document from the file (the first that is there); the others wait for `ready`. */
	#askSeed(record) {
		if (record.seeded || record.seeder) return;
		const first = [...record.members.entries()].sort(([, a], [, b]) => a.joined - b.joined)[0];
		if (!first) return;
		record.seeder = first[0];
		send(first[1].connection, { t: 'seed', epoch: record.epoch });
	}

	/** The seeder filled the document from the file at `revision`: kept at once, the others told it is ready. */
	async #seeded(record, revision) {
		const file = await this.snapshot(record.slug).catch(() => null);
		record.revision = revision || file?.revision || null;
		record.body = file && file.revision === record.revision ? bodyOf(file.source) : null;
		record.seeded = true;
		record.seeder = null;
		record.dirty = false;
		if (record.document) await this.#keep(record, record.document);
		for (const member of record.members.values()) send(member.connection, { t: 'ready', epoch: record.epoch });
		this.#chooseScribe(record);
	}

	/**
	 * Who writes the page back: the page the author used last (`active`), else the one there longest. Told when it
	 * becomes the scribe or stops being it; the new one told to write if there is something not written yet.
	 */
	#chooseScribe(record) {
		if (!record.seeded) return;
		const members = [...record.members.entries()];
		if (!members.length) {
			record.scribe = null;
			return;
		}
		const [chosen] = members.sort(([, a], [, b]) => b.active - a.active || a.joined - b.joined)[0];
		if (chosen === record.scribe) return;
		const before = record.scribe && record.members.get(record.scribe);
		record.scribe = chosen;
		if (before) send(before.connection, { t: 'scribe', you: false });
		const scribe = record.members.get(chosen);
		send(scribe.connection, { t: 'scribe', you: true });
		if (record.dirty) {
			record.dirty = false;
			send(scribe.connection, { t: 'store' });
		}
	}

	/** A page's text changed on disk: not the scribe's own write (its revision is the one kept) is an outside change. */
	async #changedOnDisk(changes) {
		for (const { slug, paths } of changes) {
			if (!SLUG_PATTERN.test(slug) || !paths.some((path) => path === 'index.md' || path === 'article.views.json' || path === '')) continue;
			const found = this.#records.get(slug);
			const record = found ? await found.catch(() => null) : null;
			if (!record?.revision) continue;
			const file = await this.snapshot(slug).catch(() => null);
			if (!file || file.revision === record.revision) continue;
			// The scribe merges it in (its page follows the disk) and writes it; the document's revision then follows. Gone
			// before that, what was kept stands on the revision before, and is let go as it is next opened.
			for (const listener of this.#outside) listener({ slug, revision: file.revision });
		}
	}

	// ---- what is kept: <slug>.yjs, <slug>.json ----

	#paths(slug) {
		return { state: join(this.folder, `${slug}.yjs`), meta: join(this.folder, `${slug}.json`), updates: join(this.folder, `${slug}.updates`) };
	}

	async #readKept(slug) {
		const paths = this.#paths(slug);
		const [state, meta, updates] = await Promise.all([
			readFile(paths.state).catch(() => null),
			readFile(paths.meta, 'utf8').then(JSON.parse).catch(() => null),
			readFile(paths.updates).catch(() => null),
		]);
		const recovered = state || updates ? new Y.Doc() : null;
		if (state && recovered) Y.applyUpdate(recovered, state);
		let count = 0;
		let validBytes = 0;
		if (updates && recovered) {
			for (let offset = 0; offset + 4 <= updates.length;) {
				const length = updates.readUInt32BE(offset);
				if (!length || offset + 4 + length > updates.length) break;
				try {
					Y.applyUpdate(recovered, updates.subarray(offset + 4, offset + 4 + length));
				} catch {
					break;
				}
				count += 1;
				offset += 4 + length;
				validBytes = offset;
			}
		}
		const recoveredState = recovered ? Y.encodeStateAsUpdate(recovered) : null;
		recovered?.destroy();
		return {
			state: recoveredState,
			meta: meta && typeof meta === 'object' ? meta : null,
			updates: count,
			updateBytes: updates?.length ?? 0,
			validUpdates: updates?.subarray(0, validBytes) ?? null,
		};
	}

	/** Append every CRDT change before acknowledging it, preserving edits between full snapshots. */
	#append(record, update) {
		const data = Buffer.from(update);
		const frame = Buffer.allocUnsafe(4 + data.length);
		frame.writeUInt32BE(data.length);
		data.copy(frame, 4);
		return this.#enqueue(record, async () => {
			await mkdir(this.folder, { recursive: true });
			await appendFile(this.#paths(record.slug).updates, frame, { mode: 0o600 });
			record.updates += 1;
			if (record.document && record.updates >= UPDATE_COMPACT_THRESHOLD) await this.#writeSnapshot(record, record.document);
		});
	}

	/** The document as it is now, then what it stands on (the state first: a revision never says more than what is kept). */
	#keep(record, document) {
		return this.#enqueue(record, () => this.#writeSnapshot(record, document));
	}

	async #writeSnapshot(record, document) {
		if (!record.seeded || !record.revision) return;
		await mkdir(this.folder, { recursive: true });
		// Out of git even where the notes' own .gitignore does not say so (as the semantic index's).
		await writeFile(join(this.folder, '..', '.gitignore'), '*\n', { flag: 'wx' }).catch(() => {});
		const paths = this.#paths(record.slug);
		await writeAtomically(paths.state, Y.encodeStateAsUpdate(document));
		await this.#writeMeta(record.slug, { revision: record.revision, body: record.body, epoch: record.epoch });
		// Snapshot and metadata are durable before clearing the log. Replaying it twice is safe; clearing it first is not.
		await writeAtomically(paths.updates, Buffer.alloc(0));
		record.updates = 0;
	}

	#enqueue(record, operation) {
		const write = record.persistence.then(operation);
		record.persistence = write.catch((error) => this.log(`[collab] ${record.slug}: ${error instanceof Error ? error.message : error}`));
		this.#pending.add(write);
		void write.then(() => this.#pending.delete(write), () => this.#pending.delete(write));
		return write;
	}

	async #writeMeta(slug, meta) {
		await mkdir(this.folder, { recursive: true });
		await writeAtomically(this.#paths(slug).meta, JSON.stringify(meta));
	}

	async #forget(slug) {
		const paths = this.#paths(slug);
		await Promise.all([rm(paths.state, { force: true }), rm(paths.meta, { force: true }), rm(paths.updates, { force: true })]);
	}
}

/**
 * @typedef {object} Live
 * @property {string} slug
 * @property {string} epoch
 * @property {string | null} revision the file's revision the document was last written as or seeded from
 * @property {string | null} body that revision's body (what phase 2 will merge from)
 * @property {Uint8Array | null} state what was kept, till the document is loaded with it
 * @property {boolean} seeded
 * @property {string | null} seeder the socket asked to seed
 * @property {string | null} scribe the socket that writes the page back
 * @property {Map<string, { connection: import('@hocuspocus/server').Connection, client: string | null, device: string | null, remote: boolean, active: number, joined: number }>} members
 * @property {boolean} dirty changed since it was last asked to be written
 * @property {import('@hocuspocus/server').Document | null} document
 */

function send(connection, message) {
	try {
		connection.sendStateless(JSON.stringify(message));
	} catch {
		// Gone meanwhile.
	}
}

function slugOf(documentName) {
	if (typeof documentName !== 'string' || !documentName.startsWith(DOC_PREFIX)) return null;
	const slug = documentName.slice(DOC_PREFIX.length);
	return SLUG_PATTERN.test(slug) ? slug : null;
}

/** What a page's token says; null for none that can be read. */
function told(token) {
	try {
		return JSON.parse(token);
	} catch {
		return null;
	}
}

function epochOf(token) {
	const epoch = told(token)?.epoch;
	return typeof epoch === 'string' && epoch ? epoch : null;
}

/** Refused, with why (the page reads it: `stale` joins afresh). */
function refusal(reason) {
	return Object.assign(new Error(reason), { reason });
}

/** A Markdown file's body: after its front matter, if it has one. */
export function bodyOf(source) {
	const text = String(source ?? '');
	const found = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u.exec(text);
	return found ? text.slice(found[0].length) : text;
}

async function writeAtomically(path, content) {
	const aside = `${path}.${randomUUID()}.tmp`;
	try {
		await writeFile(aside, content, { mode: 0o600 });
		await rename(aside, path);
	} catch (error) {
		await rm(aside, { force: true }).catch(() => {});
		throw error;
	}
}
