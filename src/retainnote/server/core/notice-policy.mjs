// Shared by the AI capabilities and delivery channels. No bot or inbox is needed to validate a setting.
export const KINDS = ['job', 'ai-done', 'ai-waiting', 'automation', 'brief', 'found', 'ai-message'];

/** `HH:MM-HH:MM` (it may cross midnight) as minutes of the day; null when it is not one. */
export function quietWindow(text) {
	const found = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/u.exec(String(text ?? ''));
	if (!found) return null;
	const [from, to] = [Number(found[1]) * 60 + Number(found[2]), Number(found[3]) * 60 + Number(found[4])];
	if (from >= 24 * 60 || to >= 24 * 60 || from === to) return null;
	return { from, to };
}

/** Local binary uploads over the C2C files endpoint. Larger files use a different API. */
export const QQ_DIRECT_FILE_LIMIT = 5_000_000;
