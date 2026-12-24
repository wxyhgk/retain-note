import path from 'node:path';

/**
 * What each 子 AI of a conversation is doing, told with the conversation's own events (its card: 「>_ 运行 xtb …」, the
 * files it changed): each child conversation followed in the server, not in a stream of its own (a browser keeps
 * only six to a server), and only the little the card shows sent on: its latest step (the item as it is, trimmed: no
 * output, no long arguments), how many steps it has taken, what its turns changed.
 *
 * `{ type: 'delegation-step', id, step, steps, changes, waiting }`, `id` the task's, `waiting` how many of the tasks it
 * gave in turn (its own 子 AI: their card is in its conversation) wait for the author (a paid AI's yes, a leave asked);
 * sent again only when it changed, at most every `wait` ms.
 */

/** The children followed at most (the latest tasks first): an old conversation's many 子 AI not all read back. */
const FOLLOWED_MAX = 12;
/** The longest a string of a step's arguments is sent (a file written whole is in them). */
const ARGUMENT_MAX = 400;
/** How much of a thought is sent (its title is taken from it). */
const THOUGHT_MAX = 1200;

/** Waiting for the author: a paid AI's yes, a leave asked or a question. */
const waitingOf = (task) => task.status === 'blocked' || (task.status === 'queued' && task.approval === 'waiting');

const STEP_KINDS = new Set(['tool', 'thought', 'message', 'permission', 'question']);

/** A value with every long string cut short. */
function trimmed(value, depth = 0) {
	if (typeof value === 'string') return value.length > ARGUMENT_MAX ? `${value.slice(0, ARGUMENT_MAX)}…` : value;
	if (!value || typeof value !== 'object' || depth > 3) return depth > 3 ? null : value;
	if (Array.isArray(value)) return value.slice(0, 20).map((entry) => trimmed(entry, depth + 1));
	return Object.fromEntries(Object.entries(value).slice(0, 30).map(([key, entry]) => [key, trimmed(entry, depth + 1)]));
}

/** The item the card says it is at, as little of it as says that. */
function stepOf(item) {
	switch (item.kind) {
		case 'tool': {
			// An edit's files kept (what it acted on, whether it made them), not their texts.
			const diffs = (item.content ?? []).filter((content) => content.type === 'diff').slice(0, 20);
			const files = diffs.map((diff) => ({ type: 'diff', path: diff.path, oldText: diff.oldText ? '…' : (diff.oldText ?? null), newText: diff.newText ? '…' : '' }));
			const { subagents, rawOutput, ...rest } = item;
			return { ...rest, rawInput: trimmed(item.rawInput), content: files, ...(subagents ? { subagents: [] } : {}) };
		}
		case 'thought':
			return { kind: 'thought', id: item.id, text: (item.text ?? '').slice(-THOUGHT_MAX), startedAt: item.startedAt, endedAt: item.endedAt };
		case 'message':
			return { kind: 'message', id: item.id, text: '' };
		case 'permission':
			return { kind: 'permission', id: item.id, title: item.title ?? '', toolCallId: item.toolCallId ?? null, chosen: item.chosen ?? null, options: [] };
		case 'question':
			return { kind: 'question', id: item.id, message: item.message ?? '', answer: item.answer ?? null };
		default:
			return null;
	}
}

/** What the card shows of a child conversation's items. */
export function childSummary(items) {
	const last = items.findLast((item) => STEP_KINDS.has(item.kind));
	return {
		step: last ? stepOf(last) : null,
		steps: items.filter((item) => item.kind === 'tool').length,
		changes: items.filter((item) => item.kind === 'changes').map((item) => ({ kind: 'changes', id: item.id, from: item.from, to: item.to, files: item.files, ...(item.undone ? { undone: item.undone } : {}), ...(item.workspace ? { workspace: item.workspace } : {}) })),
	};
}

// Inspired by Kettu's src/shared/workflow.ts. The checkpoint covers a shared folder.
// Report observations only: neither ownership of a change nor write authorization follows from it.
export function changesToCheck(task, session, changes, paths = path) {
	if (!session.cwd || !changes.length) return [];
	const output = paths.resolve(session.cwd, 'ai', 'delegations', task.id);
	const seen = new Map();
	for (const change of changes) {
		for (const [where, group, root] of [['notes', change, session.checkpoints?.root], ['workspace', change.workspace, session.cwd]]) {
			if (!root || !group?.files) continue;
			const undone = new Set(group.undone);
			for (const file of group.files) {
				if (undone.has(file.path)) continue;
				const rel = paths.relative(output, paths.resolve(root, file.path));
				if (!task.readOnly && rel !== '..' && !rel.startsWith('..' + paths.sep) && !paths.isAbsolute(rel)) continue;
				seen.set(where + '/' + file.path, { where, path: file.path });
			}
		}
	}
	return Array.from(seen.values());
}

/**
 * Following the children of one conversation's stream: `see` each task as the stream tells it (the first time, its
 * child followed, once it has one); `stop` when the stream is gone.
 * @param {{ find(id: string): Promise<{ items: object[], subscribe(listener: (event: object) => void): () => void }> }} conversations
 * @param {(event: object) => void} send
 */
export function followChildSteps(conversations, send, { wait = 300, listTasks = null } = {}) {
	/** @type {Map<string, { stop: () => void, timer: ReturnType<typeof setTimeout> | null, said: string, session: object | null, child: string, waiting: Map<string, boolean> }>} */
	const followed = new Map();
	const tasks = new Map();
	let open = true;

	function tell(id, session) {
		const entry = followed.get(id);
		if (!entry || !open) return;
		entry.timer = null;
		const details = childSummary(session.items);
		const check = changesToCheck(tasks.get(id), session, details.changes);
		const summary = { ...details, waiting: [...entry.waiting.values()].filter(Boolean).length, ...(check.length ? { check } : {}) };
		const said = JSON.stringify(summary);
		if (said === entry.said) return;
		entry.said = said;
		send({ type: 'delegation-step', id, ...summary });
	}

	function follow(task) {
		const entry = { stop: () => {}, timer: null, said: '', session: null, child: task.childConversationId, waiting: new Map() };
		followed.set(task.id, entry);
		void conversations.find(task.childConversationId).then(async (session) => {
			if (!open || followed.get(task.id) !== entry) return;
			entry.session = session;
			// Its own 子 AI waiting for the author, as they are now (then as each changes: `grandchild`).
			for (const given of (await listTasks?.(task.childConversationId).catch(() => [])) ?? []) entry.waiting.set(given.id, waitingOf(given));
			tell(task.id, session);
			entry.stop = session.subscribe(() => {
				if (entry.timer || !open) return;
				entry.timer = setTimeout(() => tell(task.id, session), wait);
			});
		}, () => {
			// Gone (deleted): nothing to tell.
		});
	}

	return {
		/** A task one of the children gave (a 子 AI's own 子 AI), as it changes: whether it waits for the author. */
		grandchild(task) {
			for (const [id, entry] of followed) {
				if (entry.child !== task?.parentConversationId) continue;
				entry.waiting.set(task.id, waitingOf(task));
				if (entry.session) tell(id, entry.session);
			}
		},
		see(task) {
			if (!open || !task?.id) return;
			tasks.set(task.id, task);
			if (!task.childConversationId || followed.has(task.id)) return;
			const latest = [...tasks.values()].filter((each) => each.childConversationId).sort((one, other) => String(other.createdAt).localeCompare(String(one.createdAt))).slice(0, FOLLOWED_MAX);
			if (latest.some((each) => each.id === task.id)) follow(task);
		},
		stop() {
			open = false;
			for (const entry of followed.values()) {
				entry.stop();
				if (entry.timer) clearTimeout(entry.timer);
			}
			followed.clear();
		},
	};
}
