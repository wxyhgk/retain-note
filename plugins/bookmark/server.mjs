import { lookup } from 'node:dns/promises';

import { createLinkMeta, previewPage } from './preview.mjs';

/**
 * The RetainNote's dev server: what a bookmark shows of a page, read when the
 * bookmark is made (or read again), so the blog's build never fetches it; and
 * what a link mention shows (its page's title and icon), read when it is drawn.
 * Under /api/retainnote/plugins/bookmark/:
 *
 *     GET  preview?url=…   { bookmark: { url, title, description, image, site } }
 *     GET  meta?url=…      { meta: { url, title, site, icon } }   (icon: a data: address, or '')
 */
export const name = 'server-bookmark';
export const inject = ['routes'];

export function apply(ctx) {
	const linkMeta = createLinkMeta({ resolve: (host) => lookup(host, { all: true }) });
	ctx.routes.get('/bookmark/preview', async ({ query }) => ({ bookmark: await previewPage(query.get('url') ?? '') }));
	ctx.routes.get('/bookmark/meta', async ({ query }) => ({ meta: await linkMeta(query.get('url') ?? '') }));
}
