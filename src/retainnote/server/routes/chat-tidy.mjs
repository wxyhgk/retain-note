/**
 * 对话整理 (ai/chat-filing.mjs; 设置 › AI › 对话整理): its settings, how it went, 现在整理所有对话 begun (not waited for:
 * the page asks again till it is over) or stopped; a folder suggested for a conversation (先问我) taken (放进) or not (不用).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'chatFiling'>} retainnote
 */
export function chatTidyRoutes(api, { chatFiling }) {
	api.get('/chat-tidy', () => chatFiling.shown());
	api.put('/chat-tidy', async ({ json }) => chatFiling.set(await json()));
	api.post('/chat-tidy/run', () => chatFiling.begin());
	api.post('/chat-tidy/stop', () => chatFiling.stopRun());
	api.post('/library/chats/:id/suggestion/accept', ({ params }) => chatFiling.accept(params.id));
	api.post('/library/chats/:id/suggestion/dismiss', ({ params }) => chatFiling.dismiss(params.id));
}
