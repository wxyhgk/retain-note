/**
 * 记忆 (agent-memory.mjs): the folder the AIs remember in across conversations, shown and changed by the author in the
 * 记忆 window: its files, one read, written (with the text it was read as: changed meanwhile, refused), taken out.
 * @param {import('../api.mjs').StudioApi} api
 * @param {import('./index.mjs').Studio} studio
 */
export function memoryRoutes(api, { memory, memoryDream }) {
	api.get('/memory/files', async () => ({ files: await memory.files() }));
	api.get('/memory/file', async ({ query }) => {
		const path = query.get('path') ?? '';
		return { path, text: await memory.read(path) };
	});
	api.put('/memory/file', async ({ json }) => {
		const { path, text, base } = await json();
		return memory.write(path, text, typeof base === 'string' || base === null ? { base: base ?? null } : {});
	});
	api.delete('/memory/file', async ({ query }) => memory.remove(query.get('path') ?? ''));
	// 整理记忆 (memory-dream.mjs): on or off, the last run and the proposals waiting; 现在整理; a proposal 同意 or 不要.
	api.get('/memory/dream', () => memoryDream.shown());
	api.put('/memory/dream', async ({ json }) => memoryDream.set(await json()));
	api.post('/memory/dream/run', () => memoryDream.begin());
	api.post('/memory/dream/proposals/:id', async ({ params, json }) => memoryDream.answer(params.id, (await json())?.accept === true));
}
