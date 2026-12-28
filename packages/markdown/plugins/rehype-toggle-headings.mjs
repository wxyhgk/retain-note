/**
 * A toggle heading (remark-toggle-headings.mjs) on the page: the heading in the `<summary>` of a `<details>` that holds
 * its section, to the next heading as high or higher beside it, so it opens and shuts with no script. Shut to begin
 * with, as a toggle block is; a browser opens it itself for a link to something in it, and for its own find.
 *
 * What the page adds at an article's end (footnotes, 参考文献) is the article's, not the last heading's.
 */

const HEADING = /^h([1-6])$/u;
const levelOf = (node) => (node.type === 'element' ? Number(HEADING.exec(node.tagName)?.[1] ?? 0) : 0);
const isBlank = (node) => node.type === 'text' && !node.value.trim();
const classes = (node) => [node?.properties?.className ?? []].flat();

/** Whether the page's own end starts at `children[at]`: the footnotes, or the references' heading (its list next). */
function endsArticle(children, at) {
	const node = children[at];
	if (node.type !== 'element') return false;
	if (node.properties?.dataFootnotes !== undefined || classes(node).includes('footnotes')) return true;
	return levelOf(node) > 0 && classes(children.slice(at + 1).find((next) => !isBlank(next))).includes('references');
}

function fold(node) {
	if (!Array.isArray(node.children)) return;
	const { children } = node;
	// From the last: a toggle heading in another's section is folded already when that section is taken.
	for (let at = children.length - 1; at >= 0; at -= 1) {
		const heading = children[at];
		fold(heading);
		const level = levelOf(heading);
		if (!level || heading.properties?.dataToggleHeading === undefined) continue;
		const { dataToggleHeading: _said, ...properties } = heading.properties;
		heading.properties = properties;
		let end = at + 1;
		while (end < children.length && !endsArticle(children, end)) {
			const next = children[end];
			const other = classes(next).includes('toggle-heading') ? levelOf(next.children[0].children[0]) : levelOf(next);
			if (other && other <= level) break;
			end += 1;
		}
		const held = children.slice(at + 1, end);
		const summary = { type: 'element', tagName: 'summary', properties: { style: 'margin: 1em 0 0.5em; cursor: pointer;' }, children: [heading] };
		const details = { type: 'element', tagName: 'details', properties: { className: ['toggle-heading'] }, children: [summary, ...held] };
		// Beside its triangle, not under it, and as far from the text as a heading (inline, its own margins are none),
		// also where no style of ours is.
		heading.properties.style = `display: inline;${properties.style ? ` ${properties.style}` : ''}`;
		children.splice(at, end - at, details);
	}
}

export default function rehypeToggleHeadings() {
	return fold;
}
