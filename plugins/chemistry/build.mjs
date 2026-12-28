import { fenceOption, shownHeight, shownWidth } from '@blog/markdown/widgets/fence-size.mjs';
import { MOLECULE_LANGUAGES } from '@blog/science/parsers/molecule-block.ts';

import { guide, preview } from './guide.mjs';

/**
 * The blog's build: chemistry fences (```smiles, ```sdf, ```xyz, ```cube…,
 * the formats @blog/science reads) are this plugin's. They are left as they
 * are, code in the page, which page.ts draws from their text: claimed here so
 * that they are not taken for code files nor highlighted.
 */
export const name = 'block-chemistry';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: [...MOLECULE_LANGUAGES], remark: sized, guide, preview });
}

/** Left as code, with the size its fence has (`height=360 width=60%`: dragged in the RetainNote) for page.ts to draw it in. */
function sized(node) {
	const height = shownHeight(fenceOption(node.meta, 'height'));
	const width = shownWidth(fenceOption(node.meta, 'width'));
	if (height || width) {
		node.data = { ...node.data, hProperties: { ...node.data?.hProperties, ...(height ? { dataStageHeight: String(height) } : {}), ...(width ? { dataStageWidth: String(width) } : {}) } };
	}
	return undefined;
}
