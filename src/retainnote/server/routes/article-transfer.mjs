import { ArticleExport } from '../articles/article-export.mjs';
import { ArticleImport } from '../articles/article-import.mjs';
import { refuse, reply } from '../api.mjs';
import { freeSlug } from '../articles/new-slug.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'articles' | 'blogRoot' | 'manager' | 'site'>} services
 */
export function articleTransferRoutes(api, { articles, blogRoot, manager, site }) {
	// 导出 Markdown (article-export.mjs): the page's .md, or a .zip with its files (and the pages under it, asked).
	const exporter = new ArticleExport({ articles, manager, blogRoot, site });
	api.get('/articles/:slug/export', async ({ params, query, response }) => {
		const out = await exporter.export(params.slug, { children: query.get('children') === '1' });
		response.statusCode = 200;
		response.setHeader('Content-Type', out.type);
		response.setHeader('Content-Length', out.body.length);
		// The title as the file's name; where that cannot be read (filename*), the folder's.
		response.setHeader('Content-Disposition', `attachment; filename="${params.slug}${out.name.slice(out.name.lastIndexOf('.'))}"; filename*=UTF-8''${encodeURIComponent(out.name)}`);
		response.end(out.body);
	}, { streams: true });
	// 导入 Markdown (article-import.mjs): a zip of .md files and what they show, made pages (under `parent`).
	const importer = new ArticleImport({ articles, manager, slugs: freeSlug });
	api.post('/import', async ({ query, request }) => {
		const chunks = [];
		let size = 0;
		for await (const chunk of request) {
			size += chunk.length;
			if (size > 512 * 1024 * 1024) throw refuse(413, t('太大了（超过 512 MB）'));
			chunks.push(chunk);
		}
		return reply(201, await importer.import(Buffer.concat(chunks), { parent: query.get('parent') ?? '' }));
	}, { body: 'application/octet-stream' });
}
