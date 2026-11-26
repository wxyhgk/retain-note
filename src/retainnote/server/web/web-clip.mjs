import { setFrontmatterField } from '@blog/document/frontmatter.ts';
import { t } from '@blog/i18n/index.mjs';
import { fetchArticle } from './web-article.mjs';

/**
 * 剪藏网页 and what goes with it: a page clipped is a note whose properties say where it is from (`source:` its
 * address, `site:` the site); a link said alone in the AI panel (with a few words at most: 总结一下) is read by the
 * RetainNote before the AI is told it, and given to it with what was said (ReinAgent's lesson: told to read the page with
 * its tool, a model now and then did not, and summed up what it guessed the page said; the program reads it, the model
 * only works on what was read; a page that could not be read is said so, the reason with it).
 */

/** At most this many characters besides the link, for it to be a link said alone (with what to do with it). */
const FEW_WORDS = 80;

/**
 * The address said alone in `text` (one http(s) link, a few words at most besides: 总结一下, 剪下来); null otherwise
 * (no link, several, a link among a paragraph's words). Punctuation run on at its end left off.
 * @param {string} text
 */
export function loneLink(text) {
	const said = String(text ?? '').trim();
	const links = [...said.matchAll(/https?:\/\/[^\s<>"'`，。；、！？）】」』]+/giu)];
	if (links.length !== 1) return null;
	const url = links[0][0].replace(/[.,;:!?)\]}>，。；：！？）】」』]+$/u, '');
	const rest = said.replace(links[0][0], '').trim();
	if ([...rest].length > FEW_WORDS) return null;
	try {
		return new URL(url).href;
	} catch {
		return null;
	}
}

/** A clipped page's properties: where it is from (`source`), the site (`site`). */
export function withClipSource(source, { url, site }) {
	return setFrontmatterField(setFrontmatterField(source, 'source', url), 'site', site);
}

/**
 * The step before the AI is told a link said alone (`text`, loneLink): the page read (fetchArticle), shown in the
 * conversation as a step, and what was read (or why nothing was) told with what was said (`web`, retainnote-agents.mjs).
 * Null when `text` is no link said alone.
 * @param {string} text
 * @param {{ read?: typeof fetchArticle }} [options]
 */
export function readLinkFirst(text, { read = fetchArticle } = {}) {
	const url = loneLink(text);
	if (!url) return null;
	let host = url;
	try {
		host = new URL(url).hostname;
	} catch {}
	return {
		title: t('读网页 {host}', { host }),
		kind: 'fetch',
		input: { url },
		async run() {
			try {
				const article = await read(url);
				return {
					context: { web: { url: article.finalUrl, title: article.title, site: article.site, markdown: article.markdown, truncated: article.truncated } },
					output: t('读到「{title}」，{count} 个字', { title: article.title, count: article.chars }),
				};
			} catch (error) {
				const why = error instanceof Error ? error.message : String(error);
				return { failed: true, output: why, context: { web: { url, error: why } } };
			}
		},
	};
}
