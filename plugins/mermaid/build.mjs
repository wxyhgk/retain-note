import { guide } from './guide.mjs';
import { MERMAID_LANGUAGE, diagramView } from './mermaid.mjs';

/**
 * The blog's build: a ```mermaid fence is left as its code, with how it is shown, for page.ts to draw. Mermaid
 * measures its words in a browser: drawing here would need one at every build, and one picture for the light and
 * another for the dark. Claimed here so that it is not taken for a code file nor highlighted; without scripts (a feed,
 * a reader) its code is there to be read.
 */
export const name = 'block-mermaid';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: MERMAID_LANGUAGE, remark: viewed, guide });
}

function viewed(node) {
	node.data = { ...node.data, hProperties: { ...node.data?.hProperties, dataMermaid: diagramView(node.meta) } };
	return undefined;
}
