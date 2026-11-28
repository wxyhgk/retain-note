import { appFetch, appRun, articleFileUrl, getTask, listArticleFiles, notesCode, notesImages, repos, uploadArticleFile, type MiniApp } from '../api/client';
import { readAppFile, readAppJson, writeAppFile, writeAppJson } from '../api/apps';
import { kept } from '../common/kept';
import { t } from '@blog/i18n/index.mjs';

export type AppBlockLink = {
	state(): string;
	meta(): string;
	set(state: string): void;
	picture(data: string, type: string): Promise<string>;
};

export type AppBridgeHost = {
	article(): { slug: string; title: string; source: string } | null;
	insert(markdown: string): void;
	toast(message: string): void;
	openPage(slug: string, find?: string): void;
};

/** Dispatches a validated MessageChannel call to RetainNote's existing host APIs. */
export async function answerAppBridgeCall(
	app: MiniApp,
	method: string,
	args: unknown[],
	link: AppBlockLink | null,
	host: AppBridgeHost,
	target?: ReturnType<AppBridgeHost['article']>,
): Promise<unknown> {
	const article = () => {
		const shown = target === undefined ? host.article() : target;
		if (!shown) throw new Error(t('还没有打开页面'));
		return shown;
	};
	const dataName = () => {
		if (typeof args[0] !== 'string') throw new Error(t('小程序数据文件名无效'));
		return args[0];
	};
	switch (method) {
		case 'article':
			return article();
		case 'insert':
			article();
			host.insert(String(args[0] ?? ''));
			return true;
		case 'files.list':
			return (await listArticleFiles(article().slug)).map((entry) => ({ path: entry.path, kind: entry.kind, size: entry.size }));
		case 'files.read': {
			const response = await fetch(articleFileUrl(article().slug, `./${String(args[0] ?? '').replace(/^\.\//u, '')}`), { cache: 'no-store' });
			if (!response.ok) throw new Error(t('读不到 {path}', { path: String(args[0]) }));
			return response.text();
		}
		case 'files.write': {
			const path = String(args[0] ?? '').replace(/^\.\//u, '');
			const slash = path.lastIndexOf('/');
			const name = path.slice(slash + 1);
			if (!name) throw new Error(t('要给出文件名'));
			return (await uploadArticleFile(article().slug, slash < 0 ? '' : path.slice(0, slash), new File([String(args[1] ?? '')], name), { replace: true })).path;
		}
		case 'fetch': {
			const init = (args[1] ?? {}) as { method?: string; headers?: Record<string, string>; body?: string };
			return appFetch(app.id, { url: String(args[0]), method: init.method, headers: init.headers, body: init.body });
		}
		case 'run': {
			const argv = Array.isArray(args[0]) ? args[0].map(String) : [];
			const options = (args[1] ?? {}) as { inArticle?: boolean };
			const id = await appRun(app.id, argv, options.inArticle ? article().slug : null);
			for (;;) {
				await new Promise((resolve) => setTimeout(resolve, 400));
				const task = await getTask(id);
				if (task.state !== 'running') return { state: task.state, log: task.log, error: task.error };
			}
		}
		case 'toast':
			host.toast(String(args[0] ?? ''));
			return true;
		case 'appFile': {
			const path = String(args[0] ?? '').split('/').map(encodeURIComponent).join('/');
			const url = app.kind === 'package'
				? `/api/retainnote/apps/packages/${encodeURIComponent(app.id)}/file/${path}`
				: `/retainnote-apps/${encodeURIComponent(app.id)}/${path}`;
			const response = await fetch(url);
			if (!response.ok) throw new Error(t('「{name}」的文件夹里没有 {path}', { name: app.name, path: String(args[0]) }));
			return response.text();
		}
		case 'storage.get':
			return kept(`retainnote.app.${app.id}.${String(args[0])}`, null);
		case 'storage.set':
			localStorage.setItem(`retainnote.app.${app.id}.${String(args[0])}`, JSON.stringify(args[1] ?? null));
			return true;
		case 'data.readJson':
			return readAppJson(app.id, dataName());
		case 'data.writeJson':
			return writeAppJson(app.id, dataName(), args[1], args[2]);
		case 'data.readFile':
			return readAppFile(app.id, dataName());
		case 'data.writeFile':
			if (!(args[1] instanceof ArrayBuffer)) throw new Error(t('小程序数据必须是二进制文件'));
			return writeAppFile(app.id, dataName(), args[1], args[2]);
		case 'openPage': {
			const options = (args[1] ?? {}) as { find?: unknown };
			host.openPage(String(args[0] ?? ''), typeof options.find === 'string' ? options.find : undefined);
			return true;
		}
		case 'notes.code':
			return notesCode();
		case 'notes.images':
			return notesImages();
		case 'repos.list':
			return repos.list();
		case 'repos.found':
			return repos.found();
		case 'repos.add':
			return repos.add(String(args[0] ?? ''));
		case 'repos.create':
			return repos.create(String(args[0] ?? ''), String(args[1] ?? ''));
		case 'repos.remove':
			return repos.remove(String(args[0] ?? ''));
		case 'repos.tree':
			return repos.tree(String(args[0] ?? ''), String(args[1] ?? ''));
		case 'repos.file':
			return repos.file(String(args[0] ?? ''), String(args[1] ?? ''));
		case 'block.get':
			return link ? { state: link.state(), meta: link.meta() } : null;
		case 'block.set':
			if (!link) throw new Error(t('它不在页面的块里'));
			link.set(String(args[0] ?? ''));
			return true;
		case 'block.picture':
			if (!link) throw new Error(t('它不在页面的块里'));
			return link.picture(String(args[0] ?? ''), String(args[1] ?? 'image/svg+xml'));
		default:
			throw new Error(t('没有 retainnote.{method}', { method }));
	}
}
