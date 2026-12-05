import type { DiskChange } from '../../common/disk-events';
import type { ArticleSummary } from '../../types';

/**
 * The databases whose rows or settings `changes` (on disk: an AI's set_row_props, edit_database, another editor) touch,
 * by their folder names: a database's own page, or a row of one (a page under it); `null` alone when a page not known
 * yet changed (a row just made: every database view reads again).
 */
export function databasesTouched(articles: ArticleSummary[], changes: DiskChange[]): Array<string | null> {
	const known = new Map(articles.map((article) => [article.slug, article]));
	const touched = new Set<string>();
	for (const { slug } of changes) {
		const article = known.get(slug);
		if (!article) return [null];
		if (article.type === 'database') touched.add(slug);
		else if (article.parent && known.get(article.parent)?.type === 'database') touched.add(article.parent);
	}
	return [...touched];
}
