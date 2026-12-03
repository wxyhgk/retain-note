import type { Page, Route } from '@playwright/test';

// Codex's model list of a service (模型列表来源, api/conversations.ts `CodexCatalog`) as the server will give it, made up
// here until the server does (2026-12-03: the page is built first). The requests still go to the test server; what it
// answers is given the fields it does not have yet: each service Codex can drive gets its `codexCatalog`, the list of
// services `codexBuiltin`; `configure` keeps the source chosen, `refresh` with `kind: 'codex'` publishes the list (or
// fails, the one before kept). Drop this file, and its `mockCodexCatalog` calls, once the server answers so itself.

type Source = 'builtin' | 'provider';
type Model = { slug: string; name: string; from: 'official' | 'native' | 'cloned'; like?: string };
type Catalog = { source: Source; defaultSource: Source; format: 'native' | 'openai' | null; models: Model[]; publishedAt: string | null; error: { code: string; why: string } | null };
type Service = { id: string; preset: string; models: string[]; extraModels: string[]; usedBy: string[]; able: string[]; codexCatalog?: Catalog };
type Failure = { code: string; why: string; status?: number };

/** Codex's own (made up: a few, enough to tell them apart). */
export const CODEX_BUILTIN = [
	{ slug: 'gpt-5.5', name: 'GPT-5.5' },
	{ slug: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
	{ slug: 'gpt-6-luna', name: 'GPT-6 Luna' },
];

export type CodexCatalogMock = {
	/** What each request to /ai-services… was sent with (path, body), in order. */
	calls: Array<{ path: string; body: Record<string, unknown> }>;
	/** The shape a service's list answers in (`native`: Codex's own shape; `openai`: ids, each given gpt-5.5's settings). */
	answer(format: 'native' | 'openai'): void;
	/** The next Codex refresh fails so (the list before kept, the error said with it). */
	failNext(failure: Failure): void;
};

const defaultOf = (preset: string): Source => (preset === 'openai' ? 'builtin' : 'provider');

export async function mockCodexCatalog(page: Page): Promise<CodexCatalogMock> {
	const calls: CodexCatalogMock['calls'] = [];
	const sources = new Map<string, Source>();
	const lists = new Map<string, Catalog>();
	let format: 'native' | 'openai' = 'openai';
	let failing: Failure | null = null;

	const listOf = (service: Service): Catalog => {
		const defaultSource = defaultOf(service.preset);
		const source = sources.get(service.id) ?? defaultSource;
		const was = lists.get(service.id);
		return was ? { ...was, source, defaultSource } : { source, defaultSource, format: null, models: [], publishedAt: null, error: null };
	};
	const decorate = (shown: { services?: Service[]; codexBuiltin?: unknown }) => {
		if (!Array.isArray(shown.services)) return shown;
		shown.codexBuiltin = CODEX_BUILTIN;
		for (const service of shown.services) if (service.usedBy.includes('codex') || service.able.includes('codex')) service.codexCatalog = listOf(service);
		return shown;
	};
	const publish = (service: Service) => {
		const source = sources.get(service.id) ?? defaultOf(service.preset);
		const ids = [...new Set([...service.models, ...service.extraModels])];
		const models: Model[] =
			source === 'builtin'
				? CODEX_BUILTIN.map((entry) => ({ ...entry, from: 'official' }))
				: format === 'native'
					? ids.map((id) => ({ slug: id, name: id, from: 'native' }))
					: ids.map((id) => ({ slug: id, name: id, from: 'cloned', like: 'gpt-5.5' }));
		lists.set(service.id, { source, defaultSource: defaultOf(service.preset), format: source === 'builtin' ? null : format, models, publishedAt: new Date().toISOString(), error: null });
	};

	await page.route('**/api/retainnote/ai-services**', async (route: Route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname.replace('/api/retainnote/ai-services', '') || '/';
		const body = request.method() === 'POST' ? ((request.postDataJSON() as Record<string, unknown> | null) ?? {}) : {};
		calls.push({ path, body });
		const refreshing = /^\/[^/]+\/refresh$/u.exec(path) && body.kind === 'codex';
		const id = decodeURIComponent(path.split('/')[1] ?? '');
		if (refreshing && failing) {
			const failure = failing;
			failing = null;
			const was = lists.get(id);
			lists.set(id, { ...(was ?? { source: sources.get(id) ?? 'provider', defaultSource: 'provider', format: null, models: [], publishedAt: null }), error: { code: failure.code, why: failure.why } });
			return route.fulfill({ json: { ok: false, protocol: body.protocol, ...failure } });
		}
		// Codex's refresh made here: the server asked only to list the service's catalog (a server that builds Codex's list
		// itself, as the test server cannot read Codex's own, would fail it).
		const response = await route.fetch(refreshing ? { postData: JSON.stringify({ protocol: body.protocol }) } : undefined);
		if (!response.ok() || !(response.headers()['content-type'] ?? '').includes('json')) return route.fulfill({ response });
		const shown = await response.json();
		if (path === '/configure' && typeof shown.saved === 'string' && (body.codexCatalog === 'builtin' || body.codexCatalog === 'provider')) sources.set(shown.saved, body.codexCatalog);
		if (refreshing && shown.ok !== false) {
			const service = (shown.services as Service[] | undefined)?.find((entry) => entry.id === id);
			if (service) publish(service);
		}
		return route.fulfill({ response, json: decorate(shown) });
	});

	return {
		calls,
		answer: (next) => {
			format = next;
		},
		failNext: (failure) => {
			failing = failure;
		},
	};
}
