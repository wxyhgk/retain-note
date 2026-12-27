import { createPrivateKey, createPublicKey, KeyObject, sign, verify } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzipSync } from 'node:zlib';

const MAX_CODE = 8 * 1024 * 1024;
const MAX_AGENT = 32 * 1024 * 1024;
const MAX_PACKAGE = 16 * 1024 * 1024;
const DOMAIN = 'RetainNote module update';
const decompress = promisify(gunzip);

function moduleId(id) {
	if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/u.test(id)) throw new Error('Invalid module id');
	return id;
}

function revision(version) {
	if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid module version');
	return version;
}

function validateSource(code, limit) {
	if (typeof code !== 'string' || !code.length || Buffer.byteLength(code) > limit || !code.isWellFormed()) {
		throw new Error('Invalid module source or size');
	}
}

function payload({ id, version, api, code }) {
	moduleId(id);
	revision(version);
	if (api !== 1) throw new Error('Unsupported module API');
	validateSource(code, MAX_CODE);
	return { id, version, api, code };
}

// A domain and a fixed field order give signing and verification the same bytes,
// independent of the formatting or property order in a downloaded JSON document.
function bytes(body) {
	const data = Buffer.from(JSON.stringify([DOMAIN, body]));
	if (data.byteLength > MAX_PACKAGE - 256) throw new Error('Module package too large');
	return data;
}

export function signUpdate(update, privateKey) {
	// Only the bundled agent is compressed in API 1. Bind the exact wire
	// representation to the signature, and keep its transport limit unchanged.
	if (update.id === 'agent-host') {
		validateSource(update.code, MAX_AGENT);
		update = { ...update, code: gzipSync(update.code).toString('base64') };
	}
	const body = payload(update);
	const key = privateKey instanceof KeyObject ? privateKey : createPrivateKey(privateKey);
	if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 private key');
	return { ...body, signature: sign(null, bytes(body), key).toString('base64') };
}

function checked(envelope, key) {
	const body = payload(envelope);
	const { signature } = envelope;
	if (Object.keys(envelope).length !== 5 || typeof signature !== 'string' || signature.length !== 88) {
		throw new Error('Invalid module envelope');
	}
	const raw = Buffer.from(signature, 'base64');
	if (raw.length !== 64 || raw.toString('base64') !== signature || !verify(null, bytes(body), key, raw)) {
		throw new Error('Invalid module signature');
	}
	return { ...body, signature };
}

function stale() {
	throw Object.assign(new Error('Module version already used or superseded'), { code: 'UPDATE_STALE' });
}

// parent is NULL until activation or rejection. A staged download may be retried on
// restart, but rolling back never clears its activation history or lowers MAX(version).
const SCHEMA = `
	CREATE TABLE IF NOT EXISTS modules (
		id TEXT NOT NULL,
		version INTEGER NOT NULL CHECK (version > 0),
		envelope TEXT NOT NULL,
		parent INTEGER CHECK (parent >= 0 AND parent < version),
		active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
		PRIMARY KEY (id, version)
	) STRICT;
	CREATE UNIQUE INDEX IF NOT EXISTS current_module ON modules(id) WHERE active = 1;
`;

function highest(db, id) {
	return db.prepare('SELECT max(version) AS n FROM modules WHERE id = ?').get(moduleId(id)).n ?? 0;
}

function current(db, id) {
	return db.prepare('SELECT version, parent FROM modules WHERE id = ? AND active = 1').get(moduleId(id));
}

/** Only the configured key is trusted. No downloaded public key, path or executable file is used. */
export function createUpdateStore({ dir, publicKey }) {
	if (typeof dir !== 'string' || !dir) throw new Error('Missing module directory');
	const folder = resolve(dir);
	if (!(publicKey instanceof KeyObject) && !String(publicKey).trimStart().startsWith('-----BEGIN PUBLIC KEY-----')) {
		throw new Error('Expected an Ed25519 public key');
	}
	const key = publicKey instanceof KeyObject ? publicKey : createPublicKey(publicKey);
	if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 public key');

	// Transactions serialize competing launchers as well as multiple requests.
	// No open DB handle between operations, and no await inside a transaction.
	async function transaction(write, run, committed) {
		const { DatabaseSync } = await import('node:sqlite');
		mkdirSync(folder, { recursive: true, mode: 0o700 });
		const db = new DatabaseSync(join(folder, 'modules.sqlite'));
		try {
			db.exec('PRAGMA busy_timeout = 2000; PRAGMA trusted_schema = OFF;');
			db.exec(SCHEMA);
			db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
			const result = run(db);
			db.exec('COMMIT');
			committed?.();
			return result;
		} finally {
			db.close(); // Also rolls back an uncommitted transaction on error.
		}
	}

	function read(db, id, version) {
		const row = db.prepare('SELECT envelope FROM modules WHERE id = ? AND version = ? AND length(CAST(envelope AS BLOB)) <= ?')
			.get(moduleId(id), revision(version), MAX_PACKAGE);
		if (!row) throw new Error('Module package missing or too large');
		const envelope = checked(JSON.parse(row.envelope), key);
		if (envelope.id !== id || envelope.version !== version) throw new Error('Mismatched module package');
		return envelope;
	}

	function activate(db, id, version) {
		read(db, id, version);
		const before = current(db, id)?.version ?? 0;
		if (before === version) return version;
		if (version !== highest(db, id)) stale();
		db.prepare('UPDATE modules SET active = 0 WHERE id = ? AND active = 1').run(id);
		const { changes } = db.prepare('UPDATE modules SET active = 1, parent = ? WHERE id = ? AND version = ? AND parent IS NULL')
			.run(before, id, version);
		if (!changes) stale();
		return version;
	}

	return {
		async install(update) {
			const envelope = checked(update, key);
			const { id, version } = envelope;
			return transaction(true, (db) => {
				const latest = highest(db, id);
				if (version < latest) stale();
				if (version === latest) {
					const row = db.prepare('SELECT parent FROM modules WHERE id = ? AND version = ?').get(id, version);
					if (row.parent !== null || read(db, id, version).signature !== envelope.signature) stale();
					return envelope;
				}
				db.prepare('INSERT INTO modules (id, version, envelope) VALUES (?, ?, ?)').run(id, version, JSON.stringify(envelope));
				return envelope;
			});
		},
		highest: (id) => transaction(false, (db) => highest(db, id)),
		read: (id, version) => transaction(false, (db) => read(db, id, version)),
		async source(id, version) {
			const { code } = await transaction(false, (db) => read(db, id, version));
			if (id !== 'agent-host') return code;
			// Decompress after signature and identity checks, outside the DB transaction.
			const compressed = Buffer.from(code, 'base64');
			if (compressed.toString('base64') !== code) throw new Error('Invalid agent encoding');
			const raw = await decompress(compressed, { maxOutputLength: MAX_AGENT });
			const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
			validateSource(source, MAX_AGENT);
			return source;
		},
		pending: () => transaction(false, (db) => Object.fromEntries(
			db.prepare(`SELECT id, version FROM modules AS candidate
				WHERE parent IS NULL AND version = (SELECT max(version) FROM modules WHERE id = candidate.id)`)
				.all().map(({ id, version }) => [moduleId(id), revision(version)]),
		)),
		reject: (id, version) => transaction(true, (db) => {
			const { changes } = db.prepare('UPDATE modules SET parent = 0 WHERE id = ? AND version = ? AND parent IS NULL AND active = 0')
				.run(moduleId(id), revision(version));
			return changes === 1;
		}),
		active: () => transaction(false, (db) => Object.fromEntries(
			db.prepare('SELECT id, version FROM modules WHERE active = 1').all().map(({ id, version }) => [moduleId(id), revision(version)]),
		)),
		previous: (id) => transaction(false, (db) => current(db, id)?.parent ?? 0),
		activate: (id, version) => transaction(true, db => activate(db, id, version)),
		// Build a candidate against the most recent state while the version is
		// reserved. No await between snapshot, durable activation and dispatch.
		async activateBackend(id, version, prepare) {
			let plan, committed = false;
			try {
				await transaction(true, db => {
					activate(db, id, version);
					plan = prepare();
				}, () => {
					committed = true;
					plan.commit();
				});
			} catch (error) {
				plan?.abort?.();
				if (committed) await this.rollback(id);
				throw error;
			}
		},
		activateBatch: releases => transaction(true, db => {
			for (const [id, version] of releases) activate(db, id, version);
		}),
		rollback: (id) => transaction(true, (db) => {
			const before = current(db, id);
			if (!before) return 0;
			if (before.parent) read(db, id, before.parent);
			db.prepare('UPDATE modules SET active = 0 WHERE id = ? AND active = 1').run(id);
			if (before.parent) db.prepare('UPDATE modules SET active = 1 WHERE id = ? AND version = ?').run(id, before.parent);
			return before.parent;
		}),
	};
}
