/**
 * Quitting with words not saved yet (the page saves a moment after the typing stops): the quit waits for the pages that
 * have some to save them; one that cannot, the author is asked. A page says when it has edits not saved (`said`), so with
 * none the quit goes straight on: put off, it would stop a macOS log out.
 */
export type QuitSave = {
	/** What the page `id` says of itself: edits not saved, or none. */
	said(id: number, unsaved: boolean): void;
	/** The page `id` went, or is loading again. */
	gone(id: number): void;
	/** At `before-quit`: whether this quit is put off. `quit` is called again once it may go. */
	putOff(): boolean;
};

export function createQuitSave(host: {
	/** Has the page `id` save all of it; false: it could not. */
	save(id: number): Promise<boolean>;
	/** Something could not be saved: true to quit all the same. */
	quitAnyway(): Promise<boolean>;
	quit(): void;
}): QuitSave {
	const unsaved = new Set<number>();
	let saving = false;
	let settled = false;
	async function finish(): Promise<void> {
		let saved = false;
		try {
			saved = (await Promise.all([...unsaved].map(async (id) => await host.save(id) || !unsaved.has(id)))).every(Boolean);
			settled = saved || await host.quitAnyway();
		} catch {
			// Not known to be saved: the app stays.
		} finally {
			saving = false;
		}
		if (settled) host.quit();
	}
	return {
		said(id, has) {
			if (!has) {
				unsaved.delete(id);
				return;
			}
			unsaved.add(id);
			// Written since the author let the rest go, and still here: asked again.
			settled = false;
		},
		gone(id) {
			unsaved.delete(id);
		},
		putOff() {
			if (saving) return true;
			if (settled || !unsaved.size) return false;
			saving = true;
			void finish();
			return true;
		},
	};
}
