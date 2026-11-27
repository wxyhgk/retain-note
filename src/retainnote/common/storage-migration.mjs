/** Renames the previous browser-storage namespace before the page reads any kept state. */
export function migrateStorageNames(storage = globalThis.localStorage) {
	try {
		for (let index = storage.length - 1; index >= 0; index -= 1) {
			const oldKey = storage.key(index);
			if (!oldKey?.startsWith('studio.')) continue;
			const newKey = `retainnote.${oldKey.slice('studio.'.length)}`;
			if (storage.getItem(newKey) === null) storage.setItem(newKey, storage.getItem(oldKey) ?? '');
			storage.removeItem(oldKey);
		}
	} catch {
		// Storage may be disabled or full; the page still works for this visit.
	}
}
