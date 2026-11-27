import { jsonOptions, request } from './http.ts';

/** The RetainNote's own settings (server/routes/settings.mjs): its language, other devices, that it has started, notes kept. */

/** The RetainNote has started (its article shown): RetainNote.app is told, and the code's commit kept as the last good one. */
export function tellStarted(): Promise<unknown> {
	return request('/api/retainnote/started', jsonOptions('POST', {}));
}

/** Something the page saw going wrong, kept in the blog's .retainnote-cache/retainnote-notes.log for whoever looks into it. */
export function keepNote(what: string): Promise<unknown> {
	return request('/api/retainnote/notes', jsonOptions('POST', { what }));
}

/** The language the RetainNote speaks: chosen (`system`: the browser's), and the languages there are. */
export type LocalesShown = { chosen: string; locales: Array<{ id: string; name: string }> };

/** 其他设备访问 (server/remote/remote-access.mjs): on or off, where another device may reach this Mac, the devices paired. */
export type RemoteShown = {
	enabled: boolean;
	running: boolean;
	port: number | null;
	addresses: Array<{ kind: 'lan' | 'tailscale'; host: string }>;
	fingerprint: string | null;
	devices: Array<{ id: string; name: string; kind: 'browser' | 'app'; added: number; seen: number | null }>;
};

export function remoteAccess(): Promise<RemoteShown> {
	return request('/api/retainnote/remote');
}

export function setRemoteAccess(enabled: boolean): Promise<RemoteShown> {
	return request('/api/retainnote/remote', jsonOptions('PUT', { enabled }));
}

/** A code to pair a device with (5 minutes, once), and what its QR code says (`pairing`, for the iPad app). */
export function remotePairing(): Promise<{ code: string; expires: number; pairing: string }> {
	return request('/api/retainnote/remote/pairing', jsonOptions('POST', {}));
}

export function removeRemoteDevice(id: string): Promise<RemoteShown> {
	return request(`/api/retainnote/remote/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function localeSettings(): Promise<LocalesShown> {
	return request<LocalesShown>('/api/retainnote/settings/locale');
}

export function saveLocale(locale: string): Promise<LocalesShown> {
	return request<LocalesShown>('/api/retainnote/settings/locale', jsonOptions('PUT', { locale }));
}
