/**
 * The plan in a line above the input, as opencode's todo pill says it (packages/app/src/session/composer/todo-pill.tsx,
 * todos.ts; MIT, Copyright (c) 2025 opencode; THIRD_PARTY_NOTICES.md): how many of its steps are done, of how many, and
 * the one it is at. Pure.
 */

type Entry = { content: string; status: 'pending' | 'in_progress' | 'completed' };
type Item = { kind: string; entries?: Entry[] };

/** The step it is at: the one going on, else the next to do, else the last done. */
export function currentStep(entries: Entry[]): Entry | null {
	return entries.find((entry) => entry.status === 'in_progress') ?? entries.find((entry) => entry.status === 'pending') ?? entries.findLast((entry) => entry.status === 'completed') ?? null;
}

/**
 * The pill of a conversation's items: its latest plan, while some of it is still to do, or done in the turn going on
 * (after the last thing the author said); null when there is none to show.
 */
export function planPill(items: Item[], running: boolean): { done: number; total: number; current: string; finished: boolean; at: number } | null {
	let at = -1;
	let said = -1;
	for (let index = items.length - 1; index >= 0 && (at < 0 || said < 0); index -= 1) {
		const kind = items[index]!.kind;
		if (at < 0 && kind === 'plan') at = index;
		if (said < 0 && kind === 'user') said = index;
	}
	if (at < 0) return null;
	const entries = items[at]!.entries ?? [];
	if (!entries.length) return null;
	const done = entries.filter((entry) => entry.status === 'completed').length;
	const finished = done === entries.length;
	if (finished && !(running && at > said)) return null;
	return { done, total: entries.length, current: currentStep(entries)?.content ?? '', finished, at };
}
