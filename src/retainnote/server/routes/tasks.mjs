import { execFile } from 'node:child_process';

import { publicFetch } from '../apps/public-fetch.mjs';
import { proxyFetch, RETAINNOTE_CALLS } from '../apps/mini-apps.mjs';
import { runProgram } from '@blog/process/tasks.mjs';
import { refuse, reply, sendEvents } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * The background tasks (the list, each one's log, and as events while they
 * go; one cancelled), and the 小程序 (the list; what one may do beyond its
 * frame, if its app.json asks for it: net, run).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'notesRoot' | 'tasks' | 'startupReady' | 'miniApps' | 'appPackages' | 'projectApps' | 'appCapabilities' | 'appCheckpoints' | 'programEnv' | 'articleFolder' | 'testing'> & { tasksReady?: Promise<unknown>, appsReady?: Promise<unknown> }} retainnote
 */
export function taskRoutes(api, { notesRoot, tasks, startupReady, tasksReady = startupReady?.tasks ?? tasks.ready ?? Promise.resolve(), appsReady = startupReady?.apps ?? Promise.resolve(), miniApps, appPackages, projectApps, appCapabilities, appCheckpoints, programEnv, articleFolder, testing }) {
	api.get('/tasks/events', async ({ request, response }) => {
		await tasksReady;
		return sendEvents(request, response, (send) => {
			send({ type: 'all', tasks: tasks.list() });
			return tasks.subscribe((event) => {
				// A page that reads slower than a program writes: its log is skipped (the task keeps it whole), not piled up here.
				if (event.type === 'log' && response.writableLength > 1024 * 1024) return;
				send(event);
			});
		});
	}, { streams: true });
	api.get('/tasks/:id', async ({ params }) => {
		await tasksReady;
		const task = tasks.get(params.id);
		if (!task) throw refuse(404, t('没有这个任务'));
		return task;
	});
	api.post('/tasks/:id/cancel', async ({ params }) => { await tasksReady; return { cancelled: tasks.cancel(params.id) }; });

	// Not waited for appsReady: listing is only reads of the apps' manifests, the capabilities sync that
	// appsReady waits for need not hold it up (a plugin asking at startup would otherwise time out on it).
	api.get('/apps', async () => {
		return { apps: [...await miniApps.list(), ...await appPackages.list()] };
	});
	// A new app, from a template (新建小程序).
	api.post('/apps', async ({ json }) => {
		await appsReady;
		const { name, template } = await json();
		return reply(201, await miniApps.create({ name, template }));
	});
	/** The app `id` (every app may do all it asks: they are the author's own tools). */
	const known = async (id) => {
		await appsReady;
		const app = await miniApps.get(id) ?? await appPackages?.metadata(id);
		if (!app) throw refuse(404, t('没有这个小程序'));
		return app;
	};
	// A project app's development server (docs/apps-design.md): started (resolved once it answers), stopped, how it is.
	const project = async (id) => {
		await known(id);
		const dev = await miniApps.dev(id);
		if (!dev) throw refuse(400, t('这个小程序不是项目（app.json 里没有 dev）'));
		return dev;
	};
	// What went wrong in an app's pages lately (its windows and blocks say), for an AI to read (app_status).
	const errors = new Map();
	api.post('/apps/:id/errors', async ({ params, json }) => {
		await known(params.id);
		const { message } = await json();
		const kept = errors.get(params.id) ?? [];
		kept.push({ when: new Date().toISOString(), message: String(message ?? '').slice(0, 4000) });
		errors.set(params.id, kept.slice(-20));
		return { kept: kept.length };
	});
	const calls = new Map();
	api.post('/apps/:id/bridge-calls', async ({ params, json }) => {
		await known(params.id);
		const { method, durationMs, ok } = await json();
		if (!RETAINNOTE_CALLS.includes(method) || !Number.isFinite(durationMs) || durationMs < 0 || typeof ok !== 'boolean') {
			throw refuse(400, t('小程序调用记录无效'));
		}
		const kept = calls.get(params.id) ?? [];
		kept.push({ when: new Date().toISOString(), method, durationMs: Math.round(durationMs), ok });
		calls.set(params.id, kept.slice(-100));
		return { kept: Math.min(kept.length, 100) };
	});
	// A window registers when its page connects to the bridge. Expire it if the browser
	// disappears without sending a close, and briefly keep closes ahead of in-flight renewals.
	const views = new Map();
	const activeViews = () => {
		const now = Date.now();
		for (const [viewId, view] of views) {
			if (view.expires <= now) views.delete(viewId);
		}
		return views;
	};
	api.post('/apps/:id/view', async ({ params, json }) => {
		await known(params.id);
		const { viewId, open, layout } = await json();
		if (typeof viewId !== 'string' || !/^[a-f0-9-]{36}$/u.test(viewId) || typeof open !== 'boolean') {
			throw refuse(400, t('小程序页面状态无效'));
		}
		const boundedInt = (value, max) => Number.isInteger(value) && value > 0 && value <= max;
		const boundedSize = (value) => Number.isInteger(value) && value >= 0 && value <= 10_000_000;
		if (layout !== undefined && (!layout || typeof layout !== 'object'
			|| !layout.viewport || !layout.document
			|| !boundedInt(layout.viewport.width, 100_000) || !boundedInt(layout.viewport.height, 100_000)
			|| !Number.isFinite(layout.viewport.dpr) || layout.viewport.dpr <= 0 || layout.viewport.dpr > 20
			|| !(layout.viewport.scale === null || (Number.isFinite(layout.viewport.scale) && layout.viewport.scale > 0 && layout.viewport.scale <= 20))
			|| !boundedSize(layout.document.scrollWidth) || !boundedSize(layout.document.scrollHeight))) {
			throw refuse(400, t('小程序页面尺寸无效'));
		}
		const current = activeViews().get(viewId);
		if (!current || (current.id === params.id && (!open || current.open))) {
			views.set(viewId, {
				id: params.id,
				open,
				layout: layout ? { ...layout, measuredAt: new Date().toISOString() } : current?.layout,
				expires: Date.now() + 60_000,
			});
		}
		return { ok: true };
	});
	const statusOf = (id, app = null) => {
		const appViews = [...activeViews().values()].filter((view) => view.id === id);
		const recentLayout = appViews
			.filter((view) => view.layout)
			.sort((left, right) => right.layout.measuredAt.localeCompare(left.layout.measuredAt))[0]?.layout ?? null;
		return {
			...((app?.kind === 'page' || app?.kind === 'package')
				? { state: 'not-required', port: null, error: app.problem ?? null, backend: null, log: '' }
				: { ...projectApps.status(id), backend: projectApps.backendStatus(id), log: projectApps.log(id) }),
			pageOpen: appViews.some((view) => view.open), layout: recentLayout,
			errors: errors.get(id) ?? [], bridgeCalls: calls.get(id) ?? [],
		};
	};
	api.post('/apps/:id/start', async ({ params }) => {
		const dev = await project(params.id);
		try {
			await projectApps.start(params.id, dev);
		} catch {
			// Its state says why.
		}
		return statusOf(params.id);
	});
	api.post('/apps/:id/restart', async ({ params }) => {
		const dev = await project(params.id);
		projectApps.stop(params.id);
		try {
			await projectApps.start(params.id, dev);
		} catch {
			// Its state says why.
		}
		return statusOf(params.id);
	});
	api.post('/apps/:id/stop', async ({ params }) => {
		await project(params.id);
		projectApps.stop(params.id);
		return statusOf(params.id);
	});
	api.post('/apps/:id/restart-backend', async ({ params }) => {
		await project(params.id);
		const started = projectApps.restartBackend(params.id);
		if (!started) throw refuse(409, t('请先启动带托管后端的小程序'));
		await started;
		return statusOf(params.id);
	});
	api.get('/apps/:id/status', async ({ params }) => statusOf(params.id, await known(params.id)));
	api.get('/apps/:id/csv-preflight', async ({ params }) => { await appsReady; return appCapabilities.preflight(params.id); });
	// Its code as it was (before an AI changes it), kept and brought back.
	const rootOf = async (id) => {
		await known(id);
		const root = await miniApps.root(id);
		if (!root) throw refuse(404, t('没有这个小程序'));
		return root;
	};
	api.get('/apps/:id/checkpoints', async ({ params }) => {
		await known(params.id);
		return { checkpoints: await appCheckpoints.list(params.id) };
	});
	api.post('/apps/:id/checkpoints', async ({ params, json }) => {
		const { why } = await json();
		return appCheckpoints.save(params.id, await rootOf(params.id), typeof why === 'string' && why.trim() ? why.trim().slice(0, 80) : t('手动存的'));
	});
	api.post('/apps/:id/checkpoints/:stamp/restore', async ({ params }) => appCheckpoints.restore(params.id, await rootOf(params.id), params.stamp));
	// Its code shown in the Finder (看源码); the browser tests open nothing.
	api.post('/apps/:id/reveal', async ({ params }) => {
		const root = await rootOf(params.id);
		if (!testing?.blog) execFile('open', [root], { windowsHide: true }, () => {});
		return { path: root };
	});
	api.post('/apps/:id/fetch', async ({ params, json }) => {
		const app = await known(params.id);
		if (app.kind !== 'package') return proxyFetch(await json());
		if (!app.permissions.includes('net')) throw refuse(403, t('小程序没有声明联网权限'));
		const { url } = await json();
		return publicFetch({ url }, { limit: 1024 * 1024, timeout: 15_000 });
	});
	api.post('/apps/:id/run', async ({ params, json }) => {
		const app = await known(params.id);
		const asked = await json();
		if (app.kind === 'package' && !app.permissions.includes('run')) throw refuse(403, t('小程序没有声明本机命令权限'));
		const argv = Array.isArray(asked.argv) ? asked.argv.map(String) : [];
		if (!argv.length) throw refuse(400, t('要给出运行的命令（argv）'));
		const slug = typeof asked.slug === 'string' && asked.slug ? asked.slug : null;
		const cwd = slug ? articleFolder(slug) : notesRoot;
		const task = tasks.start({ kind: 'app', title: `${app.name}：${argv.join(' ').slice(0, 60)}`, slug }, ({ log, signal }) => runProgram(argv, { cwd, env: programEnv(slug, null), log, signal }));
		return reply(202, { id: task.id });
	});
}
