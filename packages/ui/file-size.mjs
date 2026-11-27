/**
 * A file's size as people read it, the same wherever one is shown: the RetainNote's file panel and 资料库, a file's card in
 * an article (Office files among them), the search box.
 */

/** `812 B`, `14.2 KB`, `356 KB`, `3.1 MB`, `1.2 GB`: one decimal below 10, whole numbers above; '' for no size. */
export function fileSize(bytes) {
	if (!Number.isFinite(bytes) || bytes < 0) return '';
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KB', 'MB', 'GB', 'TB'];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
