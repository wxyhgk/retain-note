// The schema, the vectors' storage and the cosine search follow ReinAgent's knowledge index (src-tauri/src/knowledge_index.rs,
// https://github.com/web3claw/ReinAgent), rewritten for Node. Adapted from ReinAgent, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Where 按意思搜 keeps its passages and their vectors: one SQLite file (node:sqlite) in the notes' `.retainnote-cache/`, out
 * of git, made again from the notes whenever it is lost. Vectors are float32 BLOBs; a search compares the question's
 * with every one (cosine, brute force): a few tens of thousands of passages take milliseconds, with no extension to
 * install. The vectors are kept in memory between searches, read again once the file has changed (this process's
 * writes, or another's: the `retainnote` command searches the same file the RetainNote's server writes).
 *
 * A source is a page (`page:<folder>`), a file of the drive (`drive:<path>`) or a conversation (`chat:<id>`).
 */

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS sources (
	source_id   TEXT PRIMARY KEY,
	kind        TEXT    NOT NULL CHECK (kind IN ('page', 'drive', 'chat')),
	title       TEXT    NOT NULL DEFAULT '',
	path        TEXT    NOT NULL DEFAULT '',
	fingerprint TEXT    NOT NULL DEFAULT '',
	chunk_count INTEGER NOT NULL DEFAULT 0,
	status      TEXT    NOT NULL CHECK (status IN ('ok', 'error')),
	error       TEXT,
	dims        INTEGER,
	indexed_at  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chunks (
	id           INTEGER PRIMARY KEY AUTOINCREMENT,
	source_id    TEXT    NOT NULL REFERENCES sources(source_id) ON DELETE CASCADE,
	chunk_index  INTEGER NOT NULL,
	heading_path TEXT    NOT NULL DEFAULT '',
	content      TEXT    NOT NULL,
	input_key    TEXT    NOT NULL,
	embedding    BLOB    NOT NULL,
	dims         INTEGER NOT NULL,
	UNIQUE (source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS chunks_by_source ON chunks(source_id);

CREATE TABLE IF NOT EXISTS state (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
`;

export const DEFAULT_TOP_K = 10;
export const MAX_TOP_K = 50;

/** The cosine of `query` (its length `queryNorm`) and `vector` (its length `norm`, worked out once as it was read). */
export function cosineWithNorm(query, queryNorm, vector, norm) {
	if (query.length !== vector.length || norm <= 0 || queryNorm <= 0) return 0;
	let dot = 0;
	for (let index = 0; index < query.length; index += 1) dot += query[index] * vector[index];
	return dot / (queryNorm * norm);
}

export function l2Norm(vector) {
	let sum = 0;
	for (const value of vector) sum += value * value;
	return Math.sqrt(sum);
}

/** A vector as the BLOB kept (float32, this machine's byte order: the file never leaves it). */
const toBlob = (vector) => {
	const floats = vector instanceof Float32Array ? vector : Float32Array.from(vector);
	return new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength);
};
/** A BLOB read back: copied, so that it starts where a Float32Array may. */
const fromBlob = (bytes) => new Float32Array(Uint8Array.from(bytes).buffer);

export class SemanticStore {
	/** @param {string} file the SQLite file; made with its folder when not there */
	constructor(file, { DatabaseSync }) {
		mkdirSync(dirname(file), { recursive: true });
		// The notes' .retainnote-cache/ out of git even where the notes' own .gitignore does not say so.
		const ignore = join(dirname(file), '.gitignore');
		if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
		this.db = new DatabaseSync(file);
		this.db.exec(SCHEMA);
		/** The vectors as last read, and the file's version then (PRAGMA data_version: another connection's writes). */
		this.cache = null;
		this.cacheVersion = -1;
		this.written = 0;
	}

	/**
	 * The store at `file`, node:sqlite loaded when first wanted (a Node without it says so, and nothing else of the
	 * RetainNote minds).
	 */
	static async open(file) {
		const { DatabaseSync } = await import('node:sqlite');
		return new SemanticStore(file, { DatabaseSync });
	}

	close() {
		this.db.close();
	}

	state(key) {
		return this.db.prepare('SELECT value FROM state WHERE key = ?').get(key)?.value ?? null;
	}

	setState(key, value) {
		this.db.prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
	}

	/** Every source indexed: as computeIndexPlan takes them. */
	sources() {
		return this.db.prepare('SELECT source_id AS sourceId, kind, title, path, fingerprint, status, error, chunk_count AS chunkCount FROM sources').all();
	}

	/** A source's passages as kept, with their vectors (to keep those whose words have not changed). */
	chunksOf(sourceId) {
		return this.db
			.prepare('SELECT heading_path AS headingPath, content, input_key AS inputKey, embedding FROM chunks WHERE source_id = ? ORDER BY chunk_index')
			.all(sourceId)
			.map((row) => ({ headingPath: row.headingPath, content: row.content, inputKey: row.inputKey, embedding: fromBlob(row.embedding) }));
	}

	#transaction(work) {
		this.db.exec('BEGIN IMMEDIATE');
		try {
			work();
			this.db.exec('COMMIT');
		} catch (error) {
			this.db.exec('ROLLBACK');
			throw error;
		} finally {
			this.cache = null;
		}
	}

	/**
	 * A source as it now is: its passages (`chunks`, each with its vector) put in place of those it had, at once (a
	 * search never sees half of it).
	 * @param {{ sourceId: string, kind: string, title: string, path: string, fingerprint: string }} source
	 * @param {Array<{ headingPath: string, content: string, inputKey: string, embedding: ArrayLike<number> }>} chunks
	 */
	replaceSource(source, chunks) {
		const dims = chunks[0]?.embedding.length ?? null;
		this.#transaction(() => {
			this.db.prepare('DELETE FROM chunks WHERE source_id = ?').run(source.sourceId);
			this.db
				.prepare(`INSERT INTO sources (source_id, kind, title, path, fingerprint, chunk_count, status, error, dims, indexed_at) VALUES (?, ?, ?, ?, ?, ?, 'ok', NULL, ?, ?)
					ON CONFLICT(source_id) DO UPDATE SET kind = excluded.kind, title = excluded.title, path = excluded.path, fingerprint = excluded.fingerprint,
					chunk_count = excluded.chunk_count, status = 'ok', error = NULL, dims = excluded.dims, indexed_at = excluded.indexed_at`)
				.run(source.sourceId, source.kind, source.title, source.path, source.fingerprint, chunks.length, dims, Date.now());
			const insert = this.db.prepare('INSERT INTO chunks (source_id, chunk_index, heading_path, content, input_key, embedding, dims) VALUES (?, ?, ?, ?, ?, ?, ?)');
			chunks.forEach((chunk, index) => insert.run(source.sourceId, index, chunk.headingPath, chunk.content, chunk.inputKey, toBlob(chunk.embedding), chunk.embedding.length));
		});
	}

	/** A source that could not be indexed: tried again next time; what it had kept meanwhile. */
	markError(source, message) {
		this.#transaction(() => {
			this.db
				.prepare(`INSERT INTO sources (source_id, kind, title, path, fingerprint, status, error, indexed_at) VALUES (?, ?, ?, ?, ?, 'error', ?, ?)
					ON CONFLICT(source_id) DO UPDATE SET title = excluded.title, status = 'error', error = excluded.error, indexed_at = excluded.indexed_at`)
				.run(source.sourceId, source.kind, source.title, source.path, source.fingerprint, String(message), Date.now());
		});
	}

	removeSources(ids) {
		if (!ids.length) return;
		this.#transaction(() => {
			const remove = this.db.prepare('DELETE FROM sources WHERE source_id = ?');
			for (const id of ids) remove.run(id);
		});
	}

	/** Everything forgotten (another model: its vectors do not compare with the old ones). */
	clear() {
		this.#transaction(() => this.db.exec('DELETE FROM chunks; DELETE FROM sources;'));
	}

	/** How much is indexed: sources, passages, sources that failed (with the first's error). */
	counts() {
		const sources = this.db.prepare("SELECT COUNT(*) AS n, SUM(status = 'error') AS failed FROM sources").get();
		const chunks = this.db.prepare('SELECT COUNT(*) AS n FROM chunks').get();
		const failed = this.db.prepare("SELECT source_id AS sourceId, error FROM sources WHERE status = 'error' LIMIT 1").get();
		return { sources: Number(sources.n), chunks: Number(chunks.n), failed: Number(sources.failed ?? 0), firstError: failed ? `${failed.sourceId}: ${failed.error}` : null };
	}

	#vectors() {
		const version = Number(this.db.prepare('PRAGMA data_version').get().data_version);
		if (this.cache && version === this.cacheVersion) return this.cache;
		const rows = this.db.prepare('SELECT c.id, c.embedding, s.kind FROM chunks c JOIN sources s ON s.source_id = c.source_id').all();
		this.cache = rows.map((row) => {
			const vector = fromBlob(row.embedding);
			return { id: row.id, kind: row.kind, vector, norm: l2Norm(vector) };
		});
		this.cacheVersion = version;
		return this.cache;
	}

	/**
	 * The passages nearest `query` (a vector), the nearest first: each with its source. `kinds` keeps to some kinds of
	 * source; `perSource` keeps at most so many of one source (a long PDF would fill the list on its own).
	 * @returns {Array<{ sourceId: string, kind: string, title: string, path: string, chunkIndex: number, headingPath: string, content: string, score: number }>}
	 */
	search(query, { limit = DEFAULT_TOP_K, kinds = null, perSource = 3 } = {}) {
		const wanted = Math.min(Math.max(1, Math.trunc(limit) || DEFAULT_TOP_K), MAX_TOP_K);
		const entries = this.#vectors();
		if (!entries.length) return [];
		const asked = query instanceof Float32Array ? query : Float32Array.from(query);
		if (!entries.some((entry) => entry.vector.length === asked.length)) {
			throw Object.assign(new Error(`dims ${entries[0].vector.length} != ${asked.length}`), { code: 'DIMS' });
		}
		const queryNorm = l2Norm(asked);
		const scored = [];
		for (const entry of entries) {
			if (entry.vector.length !== asked.length || (kinds && !kinds.includes(entry.kind))) continue;
			scored.push({ id: entry.id, score: cosineWithNorm(asked, queryNorm, entry.vector, entry.norm) });
		}
		scored.sort((a, b) => b.score - a.score);
		const read = this.db.prepare(`SELECT c.chunk_index AS chunkIndex, c.heading_path AS headingPath, c.content, s.source_id AS sourceId, s.kind, s.title, s.path
			FROM chunks c JOIN sources s ON s.source_id = c.source_id WHERE c.id = ?`);
		const hits = [];
		const perSourceCount = new Map();
		for (const { id, score } of scored) {
			if (hits.length >= wanted) break;
			const row = read.get(id);
			if (!row) continue;
			const count = perSourceCount.get(row.sourceId) ?? 0;
			if (count >= perSource) continue;
			perSourceCount.set(row.sourceId, count + 1);
			hits.push({ ...row, score });
		}
		return hits;
	}
}
