import type { ChatMatch } from './chat-find.ts';

// See Kettu's features/session/find/{find-schedule,find-occurrences}.ts. RetainNote searches
// synchronously in the panel, with one ChatMatch per occurrence, including unmounted messages.
export const QUERY_REST = 120;
export const STREAM_REFRESH = 1000;

/** A typed query gets its own short wait. Streams can request another pass but cannot
 * keep pushing it back. Each pass reads the newest array when it actually runs. */
export function scheduleChatFind(search: () => void) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const run = () => {
		timer = undefined;
		search();
	};
	timer = setTimeout(run, QUERY_REST);
	return {
		changed() {
			timer ??= setTimeout(run, STREAM_REFRESH);
		},
		stop() {
			clearTimeout(timer);
		},
	};
}

/** Keep the chosen occurrence even if older messages were prepended or a live answer
 * changed size. If it was removed, prefer another hit in the same message. */
export function keepMatch(matches: readonly ChatMatch[], chosen: ChatMatch, oldIndex: number): number {
	let inMessage = -1;
	for (let index = 0; index < matches.length; index++) {
		const next = matches[index]!;
		if (next.id !== chosen.id) continue;
		inMessage = index;
		if (next.occurrence === chosen.occurrence) return index;
	}
	return inMessage !== -1 ? inMessage : Math.max(0, Math.min(oldIndex, matches.length - 1));
}
