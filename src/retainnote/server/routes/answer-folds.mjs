/**
 * 回答折叠 (ai/answer-folds.mjs): an answer of the AI panel folded by the cheap model, kept with its conversation; asked
 * once, as the author reads it at a level below 全文. `{ fold }`, or `{ fold: null, why }` (the panel folds by the rules).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {import('./index.mjs').RetainNote} retainnote
 */
export function answerFoldRoutes(api, { answerFolds }) {
	api.post('/conversations/:id/answers/:item/fold', ({ params }) => answerFolds.fold(params.id, params.item));
}
