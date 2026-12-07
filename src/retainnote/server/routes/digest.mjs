/**
 * 要点 (ai/chat-digest.mjs): what a conversation of the AI panel came to, at the top of it. Its 要点 as kept, with how
 * many times the author spoke since and whether one can be made; made now (现在整理, 更新要点).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'chatDigest'>} retainnote
 */
export function digestRoutes(api, { chatDigest }) {
	api.get('/conversations/:id/digest', ({ params }) => chatDigest.shown(params.id));
	api.post('/conversations/:id/digest', async ({ params }) => {
		await chatDigest.make(params.id);
		return chatDigest.shown(params.id);
	});
}
