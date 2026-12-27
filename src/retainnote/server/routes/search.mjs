import { FindReplace } from '../articles/find-replace.mjs';
import { sendFile } from '../api.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'articles' | 'history' | 'blogRoot' | 'site' | 'articleFilesText' | 'notesIndex'>} services
 */
export function searchRoutes(api, { articles, history, blogRoot, site, articleFilesText, notesIndex }) {
	// 查找替换 in all the articles (find-replace.mjs): where the words are, then the places chosen changed.
	const finder = new FindReplace({ articles, history, blogRoot, site });
	const findOptions = ({ caseSensitive, skipCode }) => ({ caseSensitive: caseSensitive === true, skipCode: skipCode !== false });
	api.post('/find', async ({ json }) => {
		const asked = await json();
		return { results: await finder.preview(String(asked.find ?? ''), findOptions(asked)) };
	});
	api.post('/replace', async ({ json }) => {
		const asked = await json();
		return finder.apply(String(asked.find ?? ''), asked.replacement, asked.picks, findOptions(asked));
	});
	// Articles whose title or text holds `q`.
	api.get('/search', async ({ query }) => ({ results: await articles.search(query.get('q') ?? '') }));
	// The files attached to them (img/, assets/) whose words hold `q`: a PDF, a Word file, a log.
	api.get('/search/files', ({ query }) => articleFilesText.search(query.get('q') ?? ''));
	// What is scattered in all the notes, gathered: their code (fences, scripts in their folders), their pictures.
	api.get('/notes/code', async () => ({ items: await notesIndex.code() }));
	api.get('/notes/images', async () => ({ items: await notesIndex.images() }));
	api.get('/notes/pictures/:slug/*path', async ({ params, response }) => sendFile(response, await notesIndex.picture(params.slug, params.path)), { streams: true });
}
