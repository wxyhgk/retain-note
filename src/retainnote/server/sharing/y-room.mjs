import * as Y from 'yjs';
import { editBody, mergeBody } from '../../sharing/y-text.ts';
import { check } from './room-error.mjs';

const pack = bytes => Buffer.from(bytes).toString('base64');
const snapshot = doc => Y.encodeStateAsUpdate(doc);

function replica(doc) {
	const copy = new Y.Doc();
	copy.getText('body');
	Y.applyUpdate(copy, snapshot(doc));
	return copy;
}

/** One epoch per in-memory room. Only validated body operations reach the journal.
 * The speculative replica can be discarded if validation or a durable append fails.
 * Do not copy the whole note for each keystroke. */
export function createYRoom(text) {
	const live = new Y.Doc();
	const body = live.getText('body');
	body.insert(0, text.toString());
	let draft = replica(live);
	let speculative = false;
	let committed;

	function reset() {
		draft.destroy();
		draft = replica(live);
		speculative = false;
	}

	return {
		join(peer, resume) {
			const vector = peer?.yText ? resume?.vector : undefined;
			if (vector !== undefined) check(typeof vector === 'string' && vector.length <= 2400);
			const since = vector ? Buffer.from(vector, 'base64') : undefined;
			return { y: pack(Y.encodeStateAsUpdate(live, since)) };
		},

		edit(peer, message) {
			check(typeof message.op === 'string' && /^[a-zA-Z0-9-]{1,64}$/u.test(message.op));
			check(typeof message.y === 'string' && message.y.length > 0 && message.y.length <= 4_080_000);
			const bytes = Buffer.from(message.y, 'base64');
			const { structs, ds } = Y.decodeUpdate(bytes);
			check(structs.length < 8192 && ds.clients.size < 8192);
			for (const item of structs) {
				check(item instanceof Y.Item && (item.content instanceof Y.ContentString || item.content instanceof Y.ContentDeleted));
				check(item.parentSub == null && (item.parent == null || item.parent === 'body'));
				if (item.content instanceof Y.ContentString) check(!/[\r\0]/u.test(item.content.str));
			}
			if (speculative) reset();
			speculative = true;
			const changes = mergeBody(draft, bytes);
			check(!draft.store.pendingStructs && !draft.store.pendingDs && draft.share.size === 1);
			check(draft.getText('body').length <= 1_000_000);
			return {
				changes,
				commit() { committed = { bytes, op: message.op, by: peer.id }; },
			};
		},

		advance(updates, next) {
			if (committed) {
				const { bytes, op, by } = committed;
				committed = undefined;
				speculative = false;
				Y.applyUpdate(live, bytes);
				return { y: pack(bytes), op, by };
			}
			if (speculative) reset();
			// A filesystem edit, suggestion, restored version or pre-upgrade client.
			let delta;
			function capture(bytes) { delta = bytes; }
			live.on('update', capture);
			try {
				live.transact(() => {
					for (const op of updates) editBody(body, op.changes);
				});
			} finally { live.off('update', capture); }
			if (!delta) return {};
			Y.applyUpdate(draft, delta);
			return { y: pack(delta) };
		},

		destroy() { draft.destroy(); live.destroy(); },
	};
}
