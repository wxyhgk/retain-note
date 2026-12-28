import { guide } from './guide.mjs';

/** The build: nothing of a page is drawn here (a code block that runs is a code block); only how it is written is told. */
export const name = 'run-blocks';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: [], guide });
}
