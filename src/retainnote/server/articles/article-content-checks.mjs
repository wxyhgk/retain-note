import { lstat } from 'node:fs/promises';
import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { BIBLIOGRAPHY_PATH } from '@blog/markdown/references/bibtex.mjs';
import { t } from '@blog/i18n/index.mjs';
import { articleBundlePaths, resolveInside } from '../../../articles/bundle-paths.mjs';

const missing = (error) => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';

export async function parentIssue(blogRoot, slug, frontmatter) {
	const parent = typeof frontmatter?.parent === 'string' ? frontmatter.parent.trim() : '';
	if (!parent) return [];
	const warning = (message) => [{ check: 'article-parent', severity: 'warning', message }];
	if (parent === slug) return warning(t('页面不能把自己设为上级页面'));
	if (!SLUG_PATTERN.test(parent)) return warning(t('上级页面的文件夹名 {parent} 无效', { parent }));
	const paths = articleBundlePaths(blogRoot, parent);
	try {
		if ((await lstat(paths.directory)).isDirectory() && (await lstat(paths.markdown)).isFile()) return [];
	} catch (error) {
		if (!missing(error)) return warning(t('无法检查上级页面 {parent}', { parent }));
	}
	return warning(t('上级页面 {parent} 不存在', { parent }));
}

/** Unused keys follow the exact library snapshot read by the published citation transform. */
export function unusedBibliographyIssue(references, entries) {
	if (!Array.isArray(entries)) return [];
	const cited = new Set(references);
	const unused = entries.filter((key) => !cited.has(key));
	const shown = unused.slice(0, 12).join(', ') + (unused.length > 12 ? ', …' : '');
	return unused.length ? [{ check: 'bibliography-unused', severity: 'warning', message: t('{file} 里有 {count} 条文献没有被正文引用：{keys}', {
		file: BIBLIOGRAPHY_PATH, count: unused.length, keys: shown,
	}) }] : [];
}
