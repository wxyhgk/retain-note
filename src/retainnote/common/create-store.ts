/**
 * A value the RetainNote's parts change and React draws: `set` merges what is given (unchanged, nothing is told). Apart
 * from store.ts (which adds `useStore`, React's) so that what keeps one loads without React (a test in node).
 */
export type Store<T extends object> = {
	get(): T;
	set(change: Partial<T>): void;
	subscribe(listener: () => void): () => void;
};

export function createStore<T extends object>(initial: T): Store<T> {
	let state = initial;
	const listeners = new Set<() => void>();
	return {
		get: () => state,
		set(change) {
			if (Object.entries(change).every(([key, value]) => Object.is(state[key as keyof T], value))) return;
			state = { ...state, ...change };
			for (const listener of listeners) listener();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
