import { join } from 'node:path';
import { ChangeSet, Text } from '@codemirror/state';

export const JOURNAL_FILE = 'changes.sqlite';

// A row exists only while a page has accepted edits not yet reflected in its
// Markdown file. Save the pre-edit body once for recovery/three-way merge, then
// append normalized operations. Never store guest-supplied binary state here.
export class ShareJournal {
	static async open(folder) {
		const { DatabaseSync } = await import('node:sqlite');
		const db = new DatabaseSync(join(folder, JOURNAL_FILE));
		try {
			return new ShareJournal(db);
		} catch (error) {
			db.close();
			throw error;
		}
	}

	constructor(db) {
		this.db = db;
		db.exec(`
			PRAGMA journal_mode = WAL;
			PRAGMA synchronous = FULL;
			PRAGMA foreign_keys = ON;
			CREATE TABLE IF NOT EXISTS pending (
				slug TEXT PRIMARY KEY, identity TEXT NOT NULL, base TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS batches (
				id INTEGER PRIMARY KEY, slug TEXT NOT NULL REFERENCES pending(slug) ON DELETE CASCADE,
				changes TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS page_batches ON batches(slug, id);
			CREATE TABLE IF NOT EXISTS detached (
				slug TEXT NOT NULL, identity TEXT NOT NULL, retired INTEGER NOT NULL, draft TEXT NOT NULL
			);
		`);
		this.start = db.prepare('INSERT INTO pending(slug, identity, base) VALUES (?, ?, ?)');
		this.delta = db.prepare('INSERT INTO batches(slug, changes) VALUES (?, ?)');
		this.remove = db.prepare('DELETE FROM pending WHERE slug = ?');
	}

	transaction(fn) {
		this.db.exec('BEGIN IMMEDIATE');
		try {
			fn();
			this.db.exec('COMMIT');
		} catch (error) {
			if (this.db.isTransaction) this.db.exec('ROLLBACK');
			throw error;
		}
	}

	append(slug, identity, base, updates) {
		const json = JSON.stringify(updates.map(update => update.changes.toJSON()));
		if (!base) {
			this.delta.run(slug, json);
			return json.length;
		}
		this.transaction(() => {
			this.start.run(slug, identity, base.toString());
			this.delta.run(slug, json);
		});
		return json.length;
	}

	// If the backing file changed, replay must use the *new* disk version as
	// its base, including after an abrupt stop in the middle of a writeback.
	rebase(slug, identity, base, changes) {
		this.transaction(() => {
			this.clear(slug);
			this.start.run(slug, identity, base.toString());
			this.delta.run(slug, JSON.stringify([changes.toJSON()]));
		});
	}

	*recover() {
		const batches = this.db.prepare('SELECT changes FROM batches WHERE slug = ? ORDER BY id');
		const pending = this.db.prepare('SELECT slug, identity FROM pending').all();
		for (const { slug, identity } of pending) {
			const row = this.db.prepare('SELECT base FROM pending WHERE slug = ?').get(slug);
			const base = Text.of(row.base.split('\n'));
			let doc = base;
			for (const batch of batches.iterate(slug)) {
				for (const delta of JSON.parse(batch.changes)) doc = ChangeSet.fromJSON(delta).apply(doc);
			}
			yield { slug, identity, base, doc };
		}
	}

	clear(slug) {
		this.remove.run(slug);
	}

	// An unrelated folder may reuse a slug. Keep its predecessor's unsaved
	// edits for local recovery only, never attach them to the new document.
	detach(slug, identity, doc) {
		this.transaction(() => {
			this.db.prepare('INSERT INTO detached VALUES (?, ?, ?, ?)').run(slug, identity, Date.now(), doc.toString());
			this.clear(slug);
		});
	}

	close() {
		this.db.close();
	}
}
