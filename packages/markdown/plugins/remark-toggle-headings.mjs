import { defaultHandlers } from 'mdast-util-to-markdown';

/**
 * A toggle heading (Notion's): a heading said, in the file, to be one that opens and shuts what is under it. A comment
 * on the line before the heading, as a table's shades and widths are said; the heading itself is Markdown's as ever, so
 * outlines, links to it, search and every other Markdown app read it as the plain heading it also is:
 *
 *     <!-- toggle -->
 *     ## 推导
 *
 * What it holds is not written: the section, to the next heading as high or higher beside it, as the editor folds any
 * heading (editor-kit/blocks/heading-fold.ts) and the blog draws it (rehype-toggle-headings.mjs).
 *
 * Read, the comment and its heading are one `heading` with `toggle: true`; a comment before anything else stays the HTML
 * it is. `span`: the heading's place in the file starts at its comment, for what cuts an article into blocks (moved,
 * merged, given to the AI together); without it, at its `#` (the editor looks there for how the heading is written).
 */

const COMMENT = /^<!--\s*toggle\s*-->$/u;
export const TOGGLE_HEADING = '<!-- toggle -->';

function take(node, span) {
	const { children } = node;
	if (!Array.isArray(children)) return;
	for (let at = children.length - 1; at >= 0; at -= 1) {
		const child = children[at];
		const before = children[at - 1];
		if (child.type !== 'heading' || before?.type !== 'html' || !COMMENT.test(before.value.trim())) {
			take(child, span);
			continue;
		}
		child.toggle = true;
		child.data = { ...child.data, hProperties: { ...child.data?.hProperties, dataToggleHeading: '' } };
		if (span && child.position && before.position) child.position = { ...child.position, start: before.position.start };
		children.splice(at - 1, 1);
		at -= 1;
	}
}

/** What writes a heading already (Milkdown's, which keeps how it was underlined): the last one given. */
function headingWriter(extensions) {
	let found;
	for (const each of extensions) found = each?.handlers?.heading ?? headingWriter(each?.extensions ?? []) ?? found;
	return found;
}

/** Given after what else writes headings. */
export default function remarkToggleHeadings({ span = true } = {}) {
	const data = this.data();
	const writers = (data.toMarkdownExtensions ??= []);
	const write = headingWriter(writers) ?? defaultHandlers.heading;
	writers.push({
		handlers: {
			heading(node, ...rest) {
				const heading = write(node, ...rest);
				return node.toggle ? `${TOGGLE_HEADING}\n${heading}` : heading;
			},
		},
	});
	// A transform of the reading: before the editor puts HTML in paragraphs.
	(data.fromMarkdownExtensions ??= []).push({ transforms: [(tree) => take(tree, span)] });
}
