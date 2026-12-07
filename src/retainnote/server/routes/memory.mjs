/**
 * 记忆 (agent-memory.mjs): the folder the AIs remember in across conversations, shown and changed by the author in the
 * 记忆 window: its files, one read, written (with the text it was read as: changed meanwhile, refused), taken out.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'memory' | 'memoryDream'>} retainnote
 */
export function memoryRoutes(api, { memory, memoryDream }) {
	api.get('/memory/files', async () => ({ files: await memory.files() }));
	api.get('/memory/file', async ({ query }) => {
		const path = query.get('path') ?? '';
		return { path, text: await memory.read(path) };
	});
	api.put('/memory/file', async ({ json }) => {
		const { path, text, base } = await json();
		return memory.write(path, text, typeof base === 'string' || base === null ? { base: base ?? null, by: 'you' } : { by: 'you' });
	});
	api.delete('/memory/file', async ({ query }) => memory.remove(query.get('path') ?? ''));
	// On or off (the AIs told of it, what they write listed).
	api.get('/memory/state', async () => ({ on: await memory.on() }));
	api.put('/memory/state', async ({ json }) => memory.set(await json()));
	// One entry (a line, as it is now) changed into another, or taken out (`to` null); set aside (归档), put back.
	api.post('/memory/entry', async ({ json }) => {
		const { path, line, to } = await json();
		return memory.entry(path, line, to ?? null);
	});
	api.post('/memory/entry/archive', async ({ json }) => {
		const { path, line } = await json();
		return memory.archive(path, line);
	});
	api.get('/memory/archived', async () => ({ entries: await memory.archived() }));
	api.post('/memory/archived/restore', async ({ json }) => memory.restore((await json())?.raw));
	// 改动记录: every change, the latest first; one undone (`force`: though changed since).
	api.get('/memory/history', async () => ({ changes: await memory.history() }));
	api.post('/memory/history/:id/undo', async ({ params, json }) => memory.revert(params.id, { force: (await json())?.force === true }));
	// 整理记忆 (memory-dream.mjs): on or off, the last run and the proposals waiting; 现在整理; a proposal 同意 or 不要.
	api.get('/memory/dream', () => memoryDream.shown());
	api.put('/memory/dream', async ({ json }) => memoryDream.set(await json()));
	api.post('/memory/dream/run', () => memoryDream.begin());
	api.post('/memory/dream/proposals/:id', async ({ params, json }) => memoryDream.answer(params.id, (await json())?.accept === true));
}
