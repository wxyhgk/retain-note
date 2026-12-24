// The sheet can be replaced synchronously. Keep the unfinished save in this
// window until it settles and its bytes in session storage across reloads.
export type FileDraft = { text: string; revision: string };
const drafts = new Map<string, FileDraft>();
const pending = new Map<string, Promise<void>>();

export function keepFileDraft(key: string, draft: FileDraft | null): void {
	if (draft) drafts.set(key, draft);
	else drafts.delete(key);
	try {
		if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
		else sessionStorage.removeItem(key);
	} catch {
		// Private mode or quota: still recoverable within the current page.
	}
}

export function trackFileSave(key: string, write: Promise<void>): void {
	const done = write.catch(() => {});
	pending.set(key, done);
	void done.then(() => {
		if (pending.get(key) === done) pending.delete(key);
	});
}

export async function fileDraft(key: string): Promise<FileDraft | null> {
	await pending.get(key);
	const held = drafts.get(key);
	if (held) return held;
	try {
		const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
		if (typeof value?.text === 'string' && /^[0-9a-f]{64}$/u.test(value.revision)) return value;
	} catch {
		// Invalid value or storage unavailable.
	}
	return null;
}
