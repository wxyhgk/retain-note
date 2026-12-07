/**
 * 书签 in the margin (server/articles/reading-bookmarks.mjs): all of them (⌘K's 搜索书签, an article opened), and an
 * article's put in place of what was kept for it.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'readingBookmarks'>} retainnote
 */
export function bookmarkRoutes(api, { readingBookmarks }) {
	api.get('/bookmarks', async () => ({ bookmarks: await readingBookmarks.list() }));
	api.put('/bookmarks/:slug', async ({ params, json }) => ({ bookmarks: await readingBookmarks.setFor(params.slug, (await json())?.bookmarks) }));
}
