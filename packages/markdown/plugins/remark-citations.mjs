import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SKIP, visitParents } from 'unist-util-visit-parents';

import { BIBLIOGRAPHY_PATH, CITATION, numberRanges, parseBibtex, parseCitation, referencePieces } from '../references/bibtex.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * Citations (`[@becke1993]`, `[@a; @b, p. 12]`) numbered as they first
 * come, drawn as `[1]`, `[2,3]` above the line and linked to the list of
 * them, 参考文献, added at the end from the article's `assets/refs.bib`.
 * A key the file does not have shows `[?]`; it, and citations without the
 * file, are reported (ruleId `citation`) for the check before publishing.
 */

const SKIPPED_PARENTS = new Set(['link', 'linkReference', 'inlineCode', 'code', 'inlineMath', 'math', 'html']);

const text = (value) => ({ type: 'text', value });
const element = (tagName, properties, children) => ({ type: 'element', tagName, properties, children });

/** A list entry's pieces (bibtex.mjs) as HTML. */
function referenceChildren(pieces) {
	return pieces.map((piece) => {
		if (typeof piece === 'string') return text(piece);
		if ('em' in piece) return element('em', {}, [text(piece.em)]);
		if ('strong' in piece) return element('strong', {}, [text(piece.strong)]);
		return element('a', { href: piece.link }, [text(piece.link)]);
	});
}

export default function remarkCitations() {
	return (tree, file) => {
		const article = file.path ? dirname(file.path) : null;
		const bibPath = article ? join(article, ...BIBLIOGRAPHY_PATH.split('/')) : null;
		let entries;
		const library = () => {
			if (entries !== undefined) return entries;
			entries = bibPath && existsSync(bibPath) ? parseBibtex(readFileSync(bibPath, 'utf8')) : null;
			return entries;
		};
		/** Keys in the order they are first cited; a key's number is its place here, from 1. */
		const cited = [];
		const occurrences = [];
		const renderedText = new Map();
		const missing = new Set();
		let withoutLibrary = false;

		visitParents(tree, 'text', (node, parents) => {
			const parent = parents.at(-1);
			if (!parent || SKIPPED_PARENTS.has(parent.type) || !node.value.includes('[@')) return;
			const pieces = [];
			let last = 0;
			for (const match of node.value.matchAll(CITATION)) {
				const items = parseCitation(match[1]);
				if (!items) continue;
				if (match.index > last) pieces.push(text(node.value.slice(last, match.index)));
				last = match.index + match[0].length;
				const numbers = [];
				const titles = [];
				for (const { key, locator } of items) {
					const entry = library()?.get(key);
					if (!library()) withoutLibrary = true;
					else if (!entry && !missing.has(key)) {
						missing.add(key);
						file.message(t('找不到文献 @{key}：{file} 里没有这个 key', { key, file: BIBLIOGRAPHY_PATH }), { place: node.position, ruleId: 'citation', source: 'remark-citations' });
					}
					if (!entry) continue;
					if (!cited.includes(key)) cited.push(key);
					numbers.push(cited.indexOf(key) + 1);
					titles.push(locator ? `${key}, ${locator}` : key);
				}
				const label = numbers.length ? numberRanges(numbers) : '?';
				const value = `[${label}]`;
				const block = parents[1]?.position?.start.line;
				if (block !== undefined) occurrences.push({ block, label: value, keys: items.map(({ key }) => key) });
				pieces.push({
					type: 'citation',
					value,
					data: {
						hName: 'sup',
						hProperties: { className: ['citation'] },
						hChildren: [
							numbers.length
								? element('a', { href: `#ref-${Math.min(...numbers)}`, title: titles.join('; ') }, [text(value)])
								: element('span', { className: ['citation-missing'], title: items.map((item) => `@${item.key}`).join('; ') }, [text(value)]),
						],
					},
				});
			}
			if (!pieces.length) return;
			if (last < node.value.length) pieces.push(text(node.value.slice(last)));
			const offset = node.position?.start.offset;
			if (offset !== undefined) renderedText.set(offset, { original: node.value, rendered: pieces.map((piece) => piece.value).join('') });
			const index = parent.children.indexOf(node);
			parent.children.splice(index, 1, ...pieces);
			return [SKIP, index + pieces.length];
		});

		if (withoutLibrary) {
			file.message(t('页面引用了文献，但没有 {file}', { file: BIBLIOGRAPHY_PATH }), { ruleId: 'citation', source: 'remark-citations' });
		}
		file.data.articleCitations = { references: cited, entries: library() ? [...library().keys()] : null, occurrences, renderedText };
		if (!cited.length) return;
		tree.children.push(
			{ type: 'heading', depth: 2, children: [text('参考文献')] }, // i18n-ignore: rendered into the blog
			{
				type: 'references',
				data: {
					hName: 'ol',
					hProperties: { className: ['references'] },
					hChildren: cited.map((key, index) =>
						element('li', { id: `ref-${index + 1}` }, referenceChildren(referencePieces(library().get(key)))),
					),
				},
			},
		);
	};
}
