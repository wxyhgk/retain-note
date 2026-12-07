import { askAboutImage } from '../ai/ai-vision.mjs';
import { insertBelowImage } from '../articles/image-insert.mjs';
import { OCR_COMMAND, startPdfOcr } from '../tasks/pdf-ocr.mjs';
import { commandWords } from '@blog/process/tasks.mjs';
import { refuse, reply } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * What an AI does in the RetainNote beside the AI panel (conversations.mjs): the
 * model it asks (设置 › AI › 识别图片), a shell for the 终端 tab, a PDF read
 * into a page, a picture read by the model and what it read put under it.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'notesRoot' | 'blogRoot' | 'articles' | 'files' | 'history' | 'manager' | 'drive' | 'driveText' | 'terminals' | 'tasks' | 'aiSettings' | 'aiUsage' | 'programEnv' | 'articleFolder'>} retainnote
 */
export function aiRoutes(api, { notesRoot, blogRoot, articles, files, history, manager, drive, driveText, terminals, tasks, aiSettings, aiUsage, programEnv, articleFolder }) {
	// AI 设置: the page sees no key, only whether there is one.
	api.get('/ai/settings', () => aiSettings.shown());
	api.put('/ai/settings', async ({ json }) => aiSettings.set(await json()));
	// 设置 › AI › 用量: what the conversations used in the last 7, 30 or 90 days (`range`: 7d, 30d, 90d), or ever (all);
	// and all of it by the hour, AI and model, for its charts.
	api.get('/ai/usage', ({ query }) => aiUsage.query(query.get('range') ?? '7d'));
	api.get('/ai/usage/series', () => aiUsage.series());

	// A shell for the 终端 tab: in the notes' folder, the open article's folder, or the drive.
	api.post('/terminal', async ({ json }) => {
		const { cwd, slug } = await json();
		const driveRoot = await drive.root();
		if (cwd === 'drive' && !driveRoot) throw refuse(409, t('还没有选择资料库文件夹'));
		const folder = cwd === 'article' ? articleFolder(slug) : cwd === 'drive' ? driveRoot : notesRoot;
		if (cwd === 'article') await manager.locate(slug, '');
		const env = programEnv(cwd === 'article' ? slug : null, driveRoot);
		// The drive's text brought up to date for what the AI may read.
		if (driveRoot) void driveText.refresh().catch(() => {});
		return { ...(await terminals.open(folder, env)), cwd: folder };
	});

	// A PDF of the article read by PaddleOCR into a page under it, as a task (RETAINNOTE_OCR_COMMAND: browser tests' stand-in).
	api.post('/articles/:slug/ocr', async ({ params: { slug }, json }) => {
		const { path } = await json();
		const command = ownEnv('OCR_COMMAND') ? commandWords(ownEnv('OCR_COMMAND')) : OCR_COMMAND;
		return reply(202, await startPdfOcr({ tasks, articles, blogRoot, slug, path, env: programEnv(slug, await drive.root()), command }));
	});

	// 识别: a picture of the article (`./img/…` or `./assets/…`) read by the model, as asked by `prompt`.
	api.post('/articles/:slug/recognize', async ({ params: { slug }, json }) => {
		const { image, prompt } = await json();
		if (typeof prompt !== 'string' || !prompt.trim()) throw refuse(400, t('要说明识别什么（prompt）'));
		const picture = String(image ?? '').replace(/^\.\//u, '').match(/^(img|assets)\/(.+)$/u);
		if (!picture) throw refuse(400, t('只能识别页面自己的图片（./img/ 或 ./assets/ 里的）'));
		const { body, contentType } = await files.read(slug, picture[1], picture[2], { sizeLimit: 20 * 1024 * 1024 });
		return { text: await askAboutImage(await aiSettings.config(), { image: body, mediaType: String(contentType).split(';')[0], prompt }) };
	});

	// What was read from a picture, put under it in the file (the text as it was goes into history first):
	// open in the RetainNote, it comes as a change from outside, to accept or not.
	api.post('/articles/:slug/below-image', async ({ params: { slug }, json }) => {
		const { image, markdown } = await json();
		if (typeof image !== 'string' || typeof markdown !== 'string' || !markdown.trim()) throw refuse(400, t('要给出图片和要放的内容'));
		const { source, revision } = await articles.read(slug);
		const next = insertBelowImage(source, image, markdown);
		if (next === null) throw refuse(404, t('没在页面里找到这张图'));
		await history.keep(slug, source, 'before-change');
		await articles.save(slug, { source: next, expectedRevision: revision });
		return { slug };
	});
}
