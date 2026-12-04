import { jsonOptions, request } from './http.ts';
import type { PageElsewhere } from '../shell/shell-state.ts';

/**
 * Who has the RetainNote open and what each looks at (server/routes/devices.mjs, server/devices-here.mjs): this page says
 * what it shows (`client`: api/articles.ts THIS_PAGE), and as it goes.
 */

export type ViewHere = { kind: 'article'; slug: string; title: string } | { kind: 'chat'; id: string; title: string } | { kind: 'other'; title: string };

export function pagesHere(): Promise<{ pages: PageElsewhere[] }> {
	return request('/api/retainnote/devices-here');
}

/** `remote`: this page is on another device; `host`: the name of the machine the RetainNote runs on. */
export function sayHere(client: string, view: ViewHere, active: boolean, back = false): Promise<{ pages: PageElsewhere[]; remote?: boolean; host?: string }> {
	return request('/api/retainnote/devices-here', jsonOptions('PUT', { client, view, active, ...(back ? { back } : {}) }));
}

/**
 * As the page goes: sent even so (a beacon; as plain text, the kind a browser lets a beacon send, the server reading
 * it as JSON all the same).
 */
export function leaveHere(client: string): void {
	const body = JSON.stringify({ client });
	let sent = false;
	try {
		sent = navigator.sendBeacon?.('/api/retainnote/devices-here/leave', new Blob([body], { type: 'text/plain' })) ?? false;
	} catch {
		sent = false;
	}
	if (!sent) void fetch('/api/retainnote/devices-here/leave', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
}
