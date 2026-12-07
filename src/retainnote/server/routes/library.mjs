/**
 * 对话的整理 (ai/chat-library.mjs): the folders of the AI panel's conversations, and how each is placed (folder,
 * pinned, archived); made, changed, taken out; conversations put somewhere (several at once), what the AI did undone.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'chatLibrary'>} retainnote
 */
export function libraryRoutes(api, { chatLibrary: library }) {
	api.get('/library', () => library.shown());
	api.post('/library/folders', async ({ json }) => library.addFolder(await json()));
	api.put('/library/folders/:id', async ({ params, json }) => library.changeFolder(params.id, await json()));
	api.delete('/library/folders/:id', async ({ params }) => library.removeFolder(params.id));
	api.post('/library/place', async ({ json }) => {
		const { ids, ...change } = await json();
		return { placed: await library.place(ids, change, { by: 'you' }) };
	});
	api.post('/library/chats/:id/undo', async ({ params }) => library.undoAi(params.id));
}
