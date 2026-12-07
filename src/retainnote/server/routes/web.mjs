import { autoSlug, freeSlug } from '@blog/document/page-names.ts';
import { refuse, reply } from '../api.mjs';
import { fetchArticle } from '../web/web-article.mjs';
import { withClipSource } from '../web/web-clip.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 剪藏网页 (web/): the article at an address read and made a draft page (under `parent`, linked from it, as a page
 * made in the tree is), its properties saying where it is from. What went wrong is said as the author is told it:
 * the address refused, the site not reached or saying no, a page made by its JavaScript with nothing to read.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'articles'>} retainnote
 */
export function webRoutes(api, { articles }) {
	api.post('/clip', async ({ json }) => {
		const { url, parent } = (await json()) ?? {};
		if (typeof url !== 'string' || !url.trim()) throw refuse(400, t('要剪藏哪个网址？'));
		const under = typeof parent === 'string' ? parent : '';
		const pages = await articles.list();
		if (under && !pages.some((page) => page.slug === under)) throw refuse(404, t('上级页面 {parent} 不存在', { parent: under }));
		const article = await fetchArticle(url);
		const slug = freeSlug(autoSlug(), pages.map((page) => page.slug));
		await articles.create({ slug, title: article.title, parent: under, body: article.markdown, link: Boolean(under) });
		const { source, revision } = await articles.read(slug);
		await articles.save(slug, { source: withClipSource(source, { url: article.finalUrl, site: article.site }), expectedRevision: revision });
		return reply(201, { slug, title: article.title, source: article.finalUrl, site: article.site, chars: article.chars, truncated: article.truncated, rendered: article.rendered });
	});
}
