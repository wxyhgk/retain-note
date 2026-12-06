import { fileURLToPath } from 'node:url';
import { buildKernel } from '@blog/kernel/node.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';
import { macrosFor } from '@blog/math/macros.mjs';

/**
 * How articles become pages (packages/markdown), for the RetainNote's check before publishing
 * (article-check.mjs, article-pipeline.mjs) and the fences the server leaves to plugins (retainnote-dev.mjs).
 * Formulas use the site's macros (@blog/math/macros.json); the blocks are those of the project's plugins
 * (plugins/*\/build.mjs), found from the project's root (four folders up). The notes' own blog builds with its own copy.
 */
const { blocks, checks } = await buildKernel(fileURLToPath(new URL('../../../..', import.meta.url)));
export const publishChecks = checks;

/** The fences the plugins claim: Shiki leaves them to their plugins (a molecule is drawn in the page from its text). */
export const blockFences = blocks.fences();

export const { remarkPlugins, rehypePlugins } = markdownPlugins({ macrosFor, blocks });
