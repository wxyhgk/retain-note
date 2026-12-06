import { visit } from 'unist-util-visit';

/** The link title that makes a link a mention (the bookmark plugin's link-mention.ts). */
export const MENTION_TITLE = 'mention';

/**
 * A link mention (`[标题](https://… "mention")`, drawn in the RetainNote as the site's icon and the page's title) is a
 * link on the blog: classed `link-mention`, without the title, which is only the mark that it is one (the build never
 * fetches a page, so no icon).
 */
export default function remarkLinkMentions() {
	return (tree) => {
		visit(tree, 'link', (node) => {
			if (node.title !== MENTION_TITLE || !/^https?:\/\//iu.test(node.url ?? '')) return;
			node.title = null;
			node.data = { ...node.data, hProperties: { ...node.data?.hProperties, className: ['link-mention'] } };
		});
	};
}
