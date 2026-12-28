import { SKIP, visit } from 'unist-util-visit';

import { codeCaption, takesCaption } from '../code-files/captions.mjs';

/**
 * A code block or a diagram with a caption (`caption="…"`, ../code-files/captions.mjs) put in a figure, the words under
 * it. First of the plugins that change code blocks: the block is left in the figure for them, as any other.
 * @param {{ claimed?: readonly string[] }} [options] the fences plugins have made theirs
 */
export default function remarkCodeCaptions({ claimed = [] } = {}) {
	return (tree) => {
		visit(tree, 'code', (node, index, parent) => {
			const words = codeCaption(node.meta);
			if (!parent || index === undefined || !words || !takesCaption(node.lang, claimed)) return;
			parent.children[index] = {
				type: 'captionedCode',
				data: { hName: 'figure', hProperties: { className: ['captioned-code'] } },
				children: [node, { type: 'codeCaption', data: { hName: 'figcaption', hProperties: { className: ['code-caption'] } }, children: [{ type: 'text', value: words }] }],
			};
			return SKIP;
		});
	};
}
