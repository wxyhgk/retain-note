import { useSyncExternalStore } from 'react';

import type { Store } from './create-store.ts';

export { createStore, type Store } from './create-store.ts';

/** The store's value, drawn again when it changes; `initial` as the server draws it. */
export function useStore<T extends object>(store: Store<T>, initial: T = store.get()): T {
	return useSyncExternalStore(store.subscribe, store.get, () => initial);
}
