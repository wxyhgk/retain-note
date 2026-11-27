export const ARTICLE_TEXT_FILES = ['index.md', 'article.views.json'];
export const WRITE_ORIGIN_HEADER = 'x-retainnote-writer';

export const isWriteOrigin = (value) => typeof value === 'string' && /^[a-f0-9]{32}$/u.test(value);

/**
 * @typedef {{ slug: string, paths: string[], writers?: Record<string, string> }} DiskChange
 * Paths are relative to the article. An empty path denotes its folder.
 * Writers are only provided for text files whose written revision was observed on disk.
 */

/** @param {unknown} value @returns {value is DiskChange[]} */
export function isDiskChanges(value) {
	return Array.isArray(value) && value.every((change) =>
		change && typeof change.slug === 'string' && Array.isArray(change.paths) &&
		change.paths.every((path) => typeof path === 'string') &&
		(change.writers === undefined || (
			change.writers && typeof change.writers === 'object' && !Array.isArray(change.writers) &&
			Object.entries(change.writers).every(([path, writer]) => ARTICLE_TEXT_FILES.includes(path) && change.paths.includes(path) && isWriteOrigin(writer))
		)),
	);
}
