import { guide } from './guide.mjs';
import { EMBED_LANGUAGE, embedFigure, embedProblem, parseEmbed } from './embed.mjs';

/**
 * The blog's build: a ```embed fence becomes its figure (embed.mjs): the page in a sandboxed frame, or the audio or
 * video file in the browser's player. Reported for the check before publishing: an address that cannot be embedded
 * (`embed-url`).
 */
export const name = 'block-embed';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: EMBED_LANGUAGE, remark: embedBlock, guide });
}

export function embedBlock(node, file) {
	const embed = parseEmbed(node.value);
	const problem = embedProblem(embed);
	if (problem) file.message(problem, { place: node.position, source: name, ruleId: 'embed-url' });
	const figure = embedFigure(embed);
	return { type: 'embed', data: { hName: figure.tagName, hProperties: figure.properties, hChildren: figure.children } };
}
