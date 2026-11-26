// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/knowledge/indexingPlan.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors.

/**
 * What an indexing pass has to do, and which passages keep their vectors:
 *
 * - computeIndexPlan: the sources found now against those indexed → to index (new, changed since, or failed last
 *   time: a failure is tried again, never taken as done), to forget (gone), unchanged;
 * - diffChunks: a source's passages now against those it had, matched by what a model is given for each (`key`):
 *   one with the same words keeps its vector wherever it now is (a paragraph put in above moves the rest, and they are
 *   not asked for again); only the others go to the model.
 */

/**
 * @typedef {{ sourceId: string, fingerprint: string }} ScanRow a source found now; `fingerprint` changes when it does
 * @typedef {{ sourceId: string, fingerprint: string, status: string }} StoredMeta a source indexed, `status` 'ok' or 'error'
 */

/**
 * @template {ScanRow} Row
 * @param {Row[]} scanned
 * @param {StoredMeta[]} stored
 * @returns {{ toIndex: Row[], toDelete: string[], unchanged: string[] }}
 */
export function computeIndexPlan(scanned, stored) {
	const before = new Map(stored.map((meta) => [meta.sourceId, meta]));
	const found = new Set(scanned.map((row) => row.sourceId));
	const toIndex = [];
	const unchanged = [];
	for (const row of scanned) {
		const was = before.get(row.sourceId);
		if (!was || was.fingerprint !== row.fingerprint || was.status !== 'ok') toIndex.push(row);
		else unchanged.push(row.sourceId);
	}
	const toDelete = stored.map((meta) => meta.sourceId).filter((id) => !found.has(id));
	return { toIndex, toDelete, unchanged };
}

/** What two passages are the same by, by default: their headings and their words. */
const sameWords = (chunk) => `${chunk.headingPath}\u0000${chunk.content}`;

/**
 * @template V
 * @param {Array<{ headingPath: string, content: string, embedding: V }>} oldChunks
 * @param {Array<{ headingPath: string, content: string }>} newChunks
 * @param {(chunk: any) => string} [key] what two passages are the same by
 * @returns {{ reusable: Array<V | null>, toEmbed: number[] }} `reusable[i]`: the vector newChunks[i] keeps, or null;
 *   `toEmbed`: the indices of those to ask the model for
 */
export function diffChunks(oldChunks, newChunks, key = sameWords) {
	const kept = new Map();
	for (const chunk of oldChunks) {
		const at = key(chunk);
		if (!kept.has(at)) kept.set(at, chunk.embedding);
	}
	const reusable = [];
	const toEmbed = [];
	newChunks.forEach((chunk, index) => {
		const hit = kept.get(key(chunk));
		if (hit) reusable.push(hit);
		else {
			reusable.push(null);
			toEmbed.push(index);
		}
	});
	return { reusable, toEmbed };
}
