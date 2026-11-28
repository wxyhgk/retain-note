import { jsonOptions, request, RetainNoteApiError } from './http.ts';

/** The 小程序 (server/routes/tasks.mjs, server/apps/). */

/** A 小程序 (server/apps/mini-apps.mjs): what it is, how big its window opens, what it may do (`problem`: its app.json is wrong). */
export type MiniApp = { id: string; name: string; icon: string; description: string; width: number; height: number; permissions: string[]; kind: 'page' | 'project' | 'package'; blocks: AppBlock[]; commands: AppCommand[]; pages?: AppPage[]; problem?: string };

/** A command an app gives ⌘K: its window opened at `entry`. */
export type AppCommand = { id: string; title: string; entry: string };

/** A named in-app route from app.json. */
export type AppPage = { id: string; title: string; entry: string };

/** A block an app gives the articles (its app.json's `blocks`): its fence, the page of the app showing it, how tall it starts. */
export type AppBlock = { fence: string; entry: string; height: number; title: string };

/** A project app's development server: how it is, and what it wrote last. */
type AppState = 'stopped' | 'starting' | 'running' | 'failed';
export type AppBridgeCall = { when: string; method: string; durationMs: number; ok: boolean };
export type AppLayout = {
	measuredAt: string;
	viewport: { width: number; height: number; dpr: number; scale: number | null };
	document: { scrollWidth: number; scrollHeight: number };
};
export type AppStatus = {
	state: AppState | 'not-required';
	pageOpen?: boolean;
	layout?: AppLayout | null;
	port: number | null;
	error: string | null;
	log: string;
	backend?: { state: AppState; healthy: boolean; error: string | null } | null;
	bridgeCalls?: AppBridgeCall[];
};

/** An app's code as it was (before an AI changed it): kept now (`why`), listed, or brought back. */
export type AppCheckpoint = { stamp: string; when: string; why: string; files: number };

export function keepAppCheckpoint(id: string, why: string): Promise<AppCheckpoint> {
	return request(`/api/retainnote/apps/${encodeURIComponent(id)}/checkpoints`, jsonOptions('POST', { why }));
}

export async function appCheckpoints(id: string): Promise<AppCheckpoint[]> {
	return (await request<{ checkpoints: AppCheckpoint[] }>(`/api/retainnote/apps/${encodeURIComponent(id)}/checkpoints`)).checkpoints;
}

export function restoreAppCheckpoint(id: string, stamp: string): Promise<{ stamp: string; files: number }> {
	return request(`/api/retainnote/apps/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(stamp)}/restore`, jsonOptions('POST', {}));
}

/** What went wrong in an app's page, told the server (an AI reads it: app_status). */
export function reportAppError(id: string, message: string): void {
	void request(`/api/retainnote/apps/${encodeURIComponent(id)}/errors`, jsonOptions('POST', { message })).catch(() => {});
}

/** An app's code shown in the Finder: where it is. */
export function revealApp(id: string): Promise<{ path: string }> {
	return request(`/api/retainnote/apps/${encodeURIComponent(id)}/reveal`, jsonOptions('POST', {}));
}

/** A new app from a template (新建小程序): as listed, and its folder. */
export function createApp(name: string, template: 'page' | 'react'): Promise<MiniApp & { folder: string }> {
	return request('/api/retainnote/apps', jsonOptions('POST', { name, template }));
}

/** A project app's development server started (`start`, answered once it answers or has failed), started again, or how it is. */
export function appServer(id: string, action: 'start' | 'restart' | 'restart-backend' | 'status'): Promise<AppStatus> {
	const path = `/api/retainnote/apps/${encodeURIComponent(id)}/${action}`;
	return action === 'status' ? request(path) : request(path, jsonOptions('POST', {}));
}

export function reportAppBridgeCall(id: string, method: string, durationMs: number, ok: boolean): void {
	void request(`/api/retainnote/apps/${encodeURIComponent(id)}/bridge-calls`, jsonOptions('POST', { method, durationMs, ok })).catch(() => {});
}

/** Track a connected app window until it closes or navigates away from the app. */
export function trackAppView(id: string, frame?: HTMLIFrameElement): () => void {
	const path = `/api/retainnote/apps/${encodeURIComponent(id)}/view`;
	const report = (viewId: string, open: boolean, layout?: Omit<AppLayout, 'measuredAt'>) => {
		void request(path, { ...jsonOptions('POST', { viewId, open, layout }), keepalive: true }).catch(() => {});
	};
	let viewId = crypto.randomUUID();
	let lastLayout = '';
	let resizeObserver: ResizeObserver | undefined;
	let mutationObserver: MutationObserver | undefined;
	let resizeTimer = 0;
	const measure = (): Omit<AppLayout, 'measuredAt'> | undefined => {
		try {
			const child = frame?.contentWindow;
			const page = child?.document;
			if (!child || !page) return undefined;
			const result = {
				viewport: {
					width: Math.round(child.innerWidth),
					height: Math.round(child.innerHeight),
					dpr: Math.round(child.devicePixelRatio * 100) / 100,
					scale: child.visualViewport ? Math.round(child.visualViewport.scale * 100) / 100 : null,
				},
				document: {
					scrollWidth: Math.round(page.documentElement.scrollWidth),
					scrollHeight: Math.round(page.documentElement.scrollHeight),
				},
			};
			return result;
		} catch {
			return undefined;
		}
	};
	const sendLayout = () => {
		const layout = measure();
		if (!layout) return;
		const encoded = JSON.stringify(layout);
		if (encoded === lastLayout) return;
		lastLayout = encoded;
		report(viewId, true, layout);
	};
	const scheduleLayout = () => {
		window.clearTimeout(resizeTimer);
		resizeTimer = window.setTimeout(sendLayout, 100);
	};
	const observe = () => {
		resizeObserver?.disconnect();
		mutationObserver?.disconnect();
		try {
			const page = frame?.contentDocument;
			const child = frame?.contentWindow;
			if (!page || !child) return;
			child.addEventListener('resize', scheduleLayout);
			child.visualViewport?.addEventListener('resize', scheduleLayout);
			resizeObserver = new ResizeObserver(scheduleLayout);
			for (const element of [page.documentElement, page.body]) if (element) resizeObserver.observe(element);
			mutationObserver = new MutationObserver(scheduleLayout);
			mutationObserver.observe(page.documentElement, { childList: true, subtree: true });
		} catch {
			// A sandboxed app has an opaque origin and cannot be inspected by its host.
		}
	};
	const renew = () => report(viewId, true, measure());
	let timer = window.setInterval(renew, 15_000);
	renew();
	frame?.addEventListener('load', observe);
	observe();
	const pause = () => {
		clearInterval(timer);
		window.clearTimeout(resizeTimer);
		report(viewId, false, measure());
	};
	const resume = ({ persisted }: PageTransitionEvent) => {
		if (!persisted) return;
		viewId = crypto.randomUUID();
		renew();
		timer = window.setInterval(renew, 15_000);
	};
	window.addEventListener('pagehide', pause);
	window.addEventListener('pageshow', resume);
	return () => {
		window.removeEventListener('pagehide', pause);
		window.removeEventListener('pageshow', resume);
		frame?.removeEventListener('load', observe);
		try {
			frame?.contentWindow?.removeEventListener('resize', scheduleLayout);
			frame?.contentWindow?.visualViewport?.removeEventListener('resize', scheduleLayout);
		} catch {
			// A sandboxed app has an opaque origin and cannot be inspected by its host.
		}
		resizeObserver?.disconnect();
		mutationObserver?.disconnect();
		pause();
	};
}

export async function listMiniApps(): Promise<MiniApp[]> {
	return (await request<{ apps: MiniApp[] }>('/api/retainnote/apps')).apps;
}

/** A 小程序's request to the network (its `net`), made by the RetainNote: no limit of the browser's on where to. */
export function appFetch(id: string, init: { url: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; ok: boolean; headers: Record<string, string>; text: string }> {
	return request(`/api/retainnote/apps/${encodeURIComponent(id)}/fetch`, jsonOptions('POST', init));
}

/** A 小程序's command (its `run`), as a background task, in the article's folder (`slug`) or the repository's. */
export async function appRun(id: string, argv: string[], slug: string | null): Promise<string> {
	return (await request<{ id: string }>(`/api/retainnote/apps/${encodeURIComponent(id)}/run`, jsonOptions('POST', { argv, slug }))).id;
}

const appDataUrl = (id: string, kind: 'json' | 'file', name: string) => `/api/retainnote/apps/${encodeURIComponent(id)}/data/${kind}/${encodeURIComponent(name)}`;

export function appDataFiles(id: string): Promise<{ files: Array<{ name: string; size: number; kind: 'json' | 'file' }> }> {
	return request(`/api/retainnote/apps/${encodeURIComponent(id)}/data`);
}

export function readAppJson(id: string, name: string): Promise<{ value: unknown; revision: string } | null> {
	return request(appDataUrl(id, 'json', name));
}

export function writeAppJson(id: string, name: string, value: unknown, expectedRevision: unknown): Promise<{ revision: string }> {
	return request(appDataUrl(id, 'json', name), jsonOptions('PUT', { value, expectedRevision }));
}

export async function readAppFile(id: string, name: string): Promise<{ bytes: ArrayBuffer; revision: string } | null> {
	const response = await fetch(appDataUrl(id, 'file', name));
	if (response.status === 204) return null;
	if (!response.ok) {
		const body = await response.json() as { error: string; code?: string };
		throw new RetainNoteApiError(body.error, response.status, body.code);
	}
	return { bytes: await response.arrayBuffer(), revision: response.headers.get('X-RetainNote-Revision')! };
}

export function writeAppFile(id: string, name: string, bytes: ArrayBuffer, expectedRevision: unknown): Promise<{ revision: string }> {
	const revision = expectedRevision === null ? 'new' : typeof expectedRevision === 'string' ? expectedRevision : '';
	const query = new URLSearchParams({ revision });
	return request(`${appDataUrl(id, 'file', name)}?${query}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
}

export function importAppPackage(source: string): Promise<{ id: string }> {
	return request('/api/retainnote/apps/packages', {
		method: 'POST', headers: { 'Content-Type': 'application/json' }, body: source,
	});
}

export function appPackageDownload(id: string): string {
	return `/api/retainnote/apps/packages/${encodeURIComponent(id)}/export`;
}

export function openAppPackage(id: string, entry = ''): Promise<{ url: string; ticket: string }> {
	return request(`/api/retainnote/apps/packages/${encodeURIComponent(id)}/view`, jsonOptions('POST', { entry }));
}
