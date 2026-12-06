import { fileURLToPath } from 'node:url';
import { buildKernel } from '@blog/kernel/node.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';
import { macrosFor } from '@blog/math/macros.mjs';

/**
 * How this blog's articles become pages (packages/markdown): the build uses
 * these plugins (astro.config.mjs), and the RetainNote's check before publishing
 * runs them too. Formulas use the site's macros (@blog/math/macros.json);
 * the blocks are those of the project's plugins (plugins/*\/build.mjs).
 */
const { blocks, checks } = await buildKernel(fileURLToPath(new URL('../..', import.meta.url)));
export const publishChecks = checks;

/** The fences the plugins claim: Shiki leaves them to their plugins (a molecule is drawn in the page from its text). */
export const blockFences = blocks.fences();

export const { remarkPlugins, rehypePlugins } = markdownPlugins({ macrosFor, blocks });
