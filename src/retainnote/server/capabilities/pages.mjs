import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

const MAX_PAGES = 50;
const MAX_TEXT = 50_000;

export function createPagesCapability(articles) {
	return {
		id: 'pages',
		version: 1,
		nodes: {
			'/pages/list': { action: 'list' },
			'/pages/read': { action: 'read' },
		},
		operations: {
			list: {
				description: 'Find accessible note titles and slugs by a search term.',
				access: 'read',
				inputSchema: { type: 'object', properties: { query: { type: 'string' } }, additionalProperties: false },
				async execute({ query = '' }) {
					const term = query.trim().toLocaleLowerCase();
					const matches = (await articles.list()).filter(({ slug, title }) => slug.toLocaleLowerCase().includes(term) || title?.toLocaleLowerCase().includes(term));
					return { pages: matches.slice(0, MAX_PAGES).map(({ slug, title }) => ({ slug, title: title || slug })), total: matches.length };
				},
			},
			read: {
				description: 'Read the Markdown of a note by the slug returned by pages.list.',
				access: 'read',
				inputSchema: { type: 'object', properties: { slug: { type: 'string', minLength: 1 } }, required: ['slug'], additionalProperties: false },
				async execute({ slug }) {
					if (!(await articles.list()).some((entry) => entry.slug === slug)) throw refuse(404, t('找不到这一页'));
					const { source } = await articles.read(slug);
					return { slug, markdown: source.slice(0, MAX_TEXT), truncated: source.length > MAX_TEXT };
				},
			},
		},
	};
}
