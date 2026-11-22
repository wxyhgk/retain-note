import { jsonOptions, request } from './http.ts';

/** 主动告诉你 (server/notify/notifier.mjs): when the Studio tells the author of itself, of what, and the channels ready. */
export type NotifyShown = {
	awayAfter: number;
	always: boolean;
	quiet: string;
	kinds: Record<'job' | 'ai-done' | 'ai-waiting' | 'automation' | 'brief' | 'found', boolean>;
	channels: Array<{ name: string; ready: boolean }>;
	away: boolean;
};

/** The author's QQ bot (server/notify/qq-link.mjs): never its secret, only whether one is kept. */
export type QQShown = {
	on: boolean;
	appId: string;
	secretSet: boolean;
	state: 'unset' | 'off' | 'stopped' | 'connecting' | 'connected' | 'error';
	error: string;
	owner: boolean;
	pairing: { code: string; expires: number } | null;
	/** 扫码登录: `code` the address phone QQ scans (drawn as a QR code). */
	login: { state: 'starting' | 'waiting' | 'done' | 'expired' | 'error' | 'stopped'; code: string; error: string } | null;
};

export function notifyShown(): Promise<NotifyShown> {
	return request('/api/studio/notify');
}

export function saveNotify(change: Partial<Pick<NotifyShown, 'awayAfter' | 'always' | 'quiet'>> & { kinds?: Partial<NotifyShown['kinds']> }): Promise<NotifyShown> {
	return request('/api/studio/notify', jsonOptions('PUT', change));
}

/** A test notice to the channels ready: what became of it ('sent', 'nowhere'…). */
export async function sendTestNotice(): Promise<string> {
	return (await request<{ result: string }>('/api/studio/notify/test', jsonOptions('POST', {}))).result;
}

export function qqShown(): Promise<QQShown> {
	return request('/api/studio/qq');
}

/** On or off, the AppID, the AppSecret (blank: the one kept). */
export function saveQQ(change: { on?: boolean; appId?: string; secret?: string }): Promise<QQShown> {
	return request('/api/studio/qq', jsonOptions('PUT', change));
}

/** A code to bind the owner with (10 minutes). */
export function qqPairingCode(): Promise<QQShown> {
	return request('/api/studio/qq/pair', jsonOptions('POST', {}));
}

/** 扫码登录 begun: a code for phone QQ to scan. */
export function qqLogin(): Promise<QQShown> {
	return request('/api/studio/qq/login', jsonOptions('POST', {}));
}

export function stopQQLogin(): Promise<QQShown> {
	return request('/api/studio/qq/login/stop', jsonOptions('POST', {}));
}

export function unbindQQ(): Promise<QQShown> {
	return request('/api/studio/qq/unbind', jsonOptions('POST', {}));
}
