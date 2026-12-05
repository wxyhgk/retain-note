import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/page.ts';

import './embed.css';

/** The blog's pages: the embeds build.mjs drew are styled (embed.css); the pages in them are their sites' own. */
export const name = 'page-embed';
export const inject = ['page'];

export function apply(_ctx: Context): void {}
