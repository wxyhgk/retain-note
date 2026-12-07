/**
 * What follows the author from device to device (author-prefs.mjs): the starred models, the left column, each
 * conversation's unsent words. Any device may change them, one let in by 其他设备访问 too (it is the author's); each
 * change is told on /api/retainnote/events (`prefs`, `chat-draft`).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'authorPrefs'>} retainnote
 */
export function prefRoutes(api, { authorPrefs }) {
	api.get('/prefs', async () => ({ prefs: await authorPrefs.shown() }));
	api.put('/prefs/:key', async ({ params, json }) => {
		const { value, from } = (await json()) ?? {};
		return authorPrefs.set(params.key, value, { from });
	});
	api.get('/prefs/drafts', async () => ({ drafts: await authorPrefs.drafts() }));
	api.put('/prefs/drafts/:id', async ({ params, json }) => {
		const { text, from } = (await json()) ?? {};
		return authorPrefs.setDraft(params.id, text, { from });
	});
}
