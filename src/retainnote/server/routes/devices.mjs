import { hostname } from 'node:os';

import { writerOf } from '../articles/last-writers.mjs';

/** A page's id as it sends it (api/articles.ts THIS_PAGE): letters, digits and dashes. */
const clientOf = (value) => (typeof value === 'string' && /^[\w-]{8,64}$/u.test(value) ? value : null);

/**
 * Who has the RetainNote open, and what each looks at (devices-here.mjs): each page says so (and its device, by the
 * door of 其他设备访问: `x-retainnote-device`); every page is told the list (`event: devices`).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'devicesHere'>} retainnote
 */
export function deviceRoutes(api, { devicesHere }) {
	if (!devicesHere) return;
	api.get('/devices-here', () => ({ pages: devicesHere.list() }));
	// With whether the page asking is on another device (`remote`), and this machine's name (as pairing shows it): there,
	// this machine's pages are said by its name, not as 「another window」.
	api.put('/devices-here', async ({ json, request }) => {
		const { client, view, active, back } = (await json()) ?? {};
		const { device } = writerOf(request.headers);
		return { pages: devicesHere.report(clientOf(client), device, view, active !== false, { back: back === true }), remote: Boolean(request.headers['x-retainnote-remote']), host: hostname().replace(/\.local$/u, '') };
	});
	// Sent as the page goes (navigator.sendBeacon: a POST of plain text, the kind a beacon may send; JSON in it).
	api.post('/devices-here/leave', async ({ json }) => {
		devicesHere.leave(clientOf(((await json()) ?? {}).client));
		return { ok: true };
	}, { body: 'text/plain' });
}
