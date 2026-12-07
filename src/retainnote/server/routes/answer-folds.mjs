/**
 * 回答折叠 (ai/answer-folds.mjs): an answer of the AI panel folded by the cheap model, kept with its conversation. Those
 * kept, read as the conversation is read folded; one asked now (AI 折得更准, clicked under the answer): `{ fold }`, or
 * `{ fold: null, why }` (the panel folds it by the rules).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'answerFolds'>} retainnote
 */
export function answerFoldRoutes(api, { answerFolds }) {
	api.get('/conversations/:id/answer-folds', async ({ params }) => ({ folds: await answerFolds.kept(params.id) }));
	api.post('/conversations/:id/answers/:item/fold', ({ params }) => answerFolds.fold(params.id, params.item));
}
