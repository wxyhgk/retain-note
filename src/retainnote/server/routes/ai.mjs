import { insertBelowImage } from '../articles/image-insert.mjs';
import { refuse } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'articles' | 'files' | 'aiSettings' | 'history'>} services
 */
export function aiRoutes(api, { articles, files, aiSettings, history }) {
	// 识别: a picture of the article (`./img/…` or `./assets/…`) read by the model, as asked by `prompt`.
	api.post('/articles/:slug/recognize', async ({ params: { slug }, json }) => {
		const { image, prompt } = await json();
		if (typeof prompt !== 'string' || !prompt.trim()) throw refuse(400, t('要说明识别什么（prompt）'));
		const picture = String(image ?? '').replace(/^\.\//u, '').match(/^(img|assets)\/(.+)$/u);
		if (!picture) throw refuse(400, t('只能识别页面自己的图片（./img/ 或 ./assets/ 里的）'));
		const { body, contentType } = await files.read(slug, picture[1], picture[2], { sizeLimit: 20 * 1024 * 1024 });
		const { askAboutImage } = await import('../ai/ai-vision.mjs');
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
