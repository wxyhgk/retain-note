import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { t } from '@blog/i18n/index.mjs';

import { comparePages } from '../../articles/page-order.mjs';

/**
 * @typedef {object} PageTreeNode
 * @property {string} slug
 * @property {string} title
 * @property {boolean} draft
 * @property {string} [type]
 * @property {number} modified
 * @property {number} childCount
 * @property {string} [parent]
 * @property {string} [parentTitle]
 * @property {string} [displayTitle]
 * @property {number} [referenceCount]
 * @property {string} [address]
 * @property {PageTreeNode[]} [children] Compact results omit empty or depth-limited branches.
 */

/**
 * Put pages in sibling groups once. Unnamed databases and names shared with other pages
 * get a display title for this tree, keeping the titles and slugs callers already use.
 */
export function describePageTree(pages, { sort, depth, compact, referenceCounts }) {
	const bySlug = new Map(pages.map((page) => [page.slug, page]));
	const labels = new Map();
	const labelCounts = new Map();
	for (const page of pages) {
		let label = page.title;
		const untitled = page.untitled || page.title === '无标题'; // i18n-ignore: legacy literal title in the note
		if (page.type === 'database' && untitled) {
			label = page.pubDate ? t('数据库 {date}', { date: page.pubDate }) : t('数据库');
		}
		labels.set(page.slug, label);
		labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
	}

	const references = (page) => referenceCounts?.get(page.slug) ?? 0;
	const compare = sort === 'modified'
		? (a, b) => b.modified - a.modified || comparePages(a, b)
		: sort === 'references'
			? (a, b) => references(b) - references(a) || comparePages(a, b)
			: comparePages;
	const children = new Map();
	for (const page of [...pages].sort(compare)) {
		const parent = page.parent !== page.slug && bySlug.has(page.parent) ? page.parent : '';
		let siblings = children.get(parent);
		if (!siblings) children.set(parent, (siblings = []));
		siblings.push(page);
	}

	/** @returns {PageTreeNode[]} */
	const branch = (parent, level) => (children.get(parent) ?? []).map((page) => {
		const childCount = children.get(page.slug)?.length ?? 0;
		const label = labels.get(page.slug);
		const parentTitle = labels.get(page.parent);
		let displayTitle = label;
		if (labelCounts.get(label) > 1) {
			displayTitle = parentTitle
				? t('{title}（{parent} / {slug}）', { title: label, parent: parentTitle, slug: page.slug })
				: t('{title}（{slug}）', { title: label, slug: page.slug });
		}
		return {
			slug: page.slug,
			title: page.title,
			draft: page.draft,
			...(page.type ? { type: page.type } : {}),
			modified: page.modified,
			childCount,
			...(page.parent ? { parent: page.parent } : {}),
			...(parentTitle ? { parentTitle } : {}),
			...(displayTitle !== page.title ? { displayTitle } : {}),
			...(referenceCounts ? { referenceCount: references(page) } : {}),
			...(!compact ? { address: articleAddress(page.kind, page.slug) } : {}),
			...(!compact || (childCount && level < depth) ? { children: level < depth ? branch(page.slug, level + 1) : [] } : {}),
		};
	});

	return branch('', 1);
}
