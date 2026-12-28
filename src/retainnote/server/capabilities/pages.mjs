import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../refusal.mjs';
import { saidWhole } from '../../ops/error-detail.mjs';
import { OPERATIONS } from '../../ops/operations.mjs';

const MAX_PAGES = 50;
const MAX_TEXT = 50_000;

const READS = [
	'page_tree', 'search_pages', 'search_passages', 'backlinks', 'list_trash', 'check_page', 'list_history', 'read_history', 'read_database', 'preview_page', 'block_guide',
];
READS.push('list_templates', 'list_pending_review');
READS.push('list_files', 'search_files', 'read_page_file', 'page_changes');
const WRITES = ['add_file', 'create_page', 'edit_page', 'edit_blocks', 'move_blocks', 'set_cell', 'update_page', 'move_page', 'rename_page', 'duplicate_page', 'split_page', 'merge_page', 'delete_page', 'restore_page', 'restore_history', 'create_database', 'set_row_props', 'edit_database', 'publish_page', 'unpublish_page', 'commit_page'];

/**
 * `openPage` (open-page.mjs): what the author has open now, a state to read (/pages/open), for an AI to know what
 * 「当前」「这篇」 is without looking at the screen.
 */
export function createPagesCapability(articles, notesOps, openPage = null) {
	const nodes = { '/pages/list': { action: 'list' }, '/pages/read': { action: 'read' } };
	if (openPage) nodes['/pages/open'] = { read: 'open_page', schema: { type: 'object' }, select: (value) => value };
	const actions = {};
	if (notesOps) {
		for (const name of [...READS, ...WRITES]) {
			const operation = OPERATIONS.find((entry) => entry.name === name);
			nodes['/pages/' + name.replaceAll('_', '-')] = { action: name };
			actions[name] = {
				description: operation.description, access: WRITES.includes(name) ? 'write' : 'read',
				inputSchema: { ...operation.input, additionalProperties: false },
				execute: (args) => saidWhole(() => operation.run(notesOps, args)),
			};
		}
	}
	return {
		id: 'pages',
		version: 1,
		nodes,
		operations: {
			...actions,
			...(openPage ? {
				open_page: {
					description: 'Read which note the author has open in RetainNote now: its slug, title, file path (relative to the notes\' blog/ folder) and the lines selected in it, if any. { open: false } when none is open.',
					access: 'read',
					inputSchema: { type: 'object', additionalProperties: false },
					execute: () => openPage.read(),
				},
			} : {}),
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
