import { OCR_COMMAND, startPdfOcr } from '../tasks/pdf-ocr.mjs';
import { commandWords } from '@blog/process/tasks.mjs';
import { reply } from '../api.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'tasks' | 'articles' | 'blogRoot' | 'programEnv' | 'drive'>} services
 */
export function ocrRoutes(api, { tasks, articles, blogRoot, programEnv, drive }) {
	// A PDF of the article read by PaddleOCR into a page under it, as a task (RETAINNOTE_OCR_COMMAND: browser tests' stand-in).
	api.post('/articles/:slug/ocr', async ({ params: { slug }, json }) => {
		const { path } = await json();
		const command = ownEnv('OCR_COMMAND') ? commandWords(ownEnv('OCR_COMMAND')) : OCR_COMMAND;
		return reply(202, await startPdfOcr({ tasks, articles, blogRoot, slug, path, env: programEnv(slug, await drive.root()), command }));
	});
}
