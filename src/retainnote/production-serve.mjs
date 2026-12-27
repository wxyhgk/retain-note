/**
 * The RetainNote's production server (the bundled desktop app): the same assembly as the dev server
 * (server/modules/index.mjs: its API, the files of articles and 小程序) on a plain HTTP server, serving the
 * pages built by client-build.mjs (`--ssr` pre-renders the localized shells and retains `ssr/render.mjs`)
 * — no Vite or source serving. Only opt-in signed module updates, no development HMR.
 * the blog's preview server (博客首页: the notes' own astro, not bundled), Vite's dep optimization and
 * transforms (a plugin written in TypeScript loaded at runtime would need the dev server), and the
 * project-app dev servers (apps/react-dev.mjs spawns Vite of its own).
 *
 *     node src/retainnote/production-serve.mjs [--port 4321] [--host localhost] [--client <built folder>]
 *
 * It announces itself in `.retainnote-cache/server.json` exactly as serve.mjs does, so RetainNote.app and
 * the `retainnote` command find it the same way. Its stdin is RetainNote.app's lifeline pipe when the app
 * started it (the app passes `--desktop-review`, whose token arrives on that pipe).
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createBackend } from './server/modules/index.mjs';
import { sayWhyItEnds } from './server/core/exit-log.mjs';
import { desktopReview as readDesktopReview } from './server/capabilities/desktop-review.mjs';
import { CLIENT_BASE, CLIENT_TYPES, ClientBuilds, SITE, builtPage } from './client-build.mjs';
import { PAGES } from './page/page-styles.mjs';
import { codeCache, ownEnv } from './server/own-names.mjs';
import { updatePath } from './updates/catalog.mjs';
import { t } from '@blog/i18n/index.mjs';
import { askedLocales } from '@blog/i18n/server.mjs';
import { LocaleSettings, retainnoteSettingsFile } from './server/locale-settings.mjs';

/** Where a running RetainNote says where it is (serve.mjs's SERVER_FILE). */
const SERVER_FILE = 'server.json';

// Vite serves public/ during development. Expose only these exact files on the desktop server.
const PUBLIC_ASSETS = new Set([
	'/favicon.svg', '/favicon.ico', '/apple-touch-icon.png',
	'/retainnote.webmanifest', '/retainnote-192.png', '/retainnote-512.png',
	'/vendor/rdkit/RDKit_minimal.js', '/vendor/rdkit/RDKit_minimal.wasm',
]);

/**
 * Starts the production server at `root` (the bundled RetainNote folder), serving the built pages in
 * `clientDir` (default the folder client-build filled there, `.retainnote-cache/client`).
 * Takes the port asked for, or the next one free (as Vite's server did).
 */
export async function startProduction({ root = process.cwd(), port = 4321, host = 'localhost', clientDir, desktopReview } = {}) {
	const folder = clientDir ? resolve(clientDir) : resolve(root, '.retainnote-cache', 'client');
	const builds = new ClientBuilds({ root, folder, fixed: true });
	const built = builds.current();
	if (!built) {
		throw new Error(t('还没有构建好的页面（{folder}）：先运行 node src/retainnote/client-build.mjs --ssr --out 把它建出来', { folder }));
	}
	const locales = new LocaleSettings(retainnoteSettingsFile(root));
	const assetNames = () => {
		try {
			return readdirSync(join(folder, 'assets'));
		} catch {
			return [];
		}
	};

	// The middleware chain, in registration order: the built pages' own first (below), then the assembly's.
	const stack = [];
	const use = (mount, fn) => {
		if (typeof mount === 'function') stack.push({ mount: null, fn: mount });
		else stack.push({ mount, fn });
	};
	const dispatch = (request, response) => {
		let at = 0;
		const next = (error) => {
			if (error) {
				console.error(error);
				if (!response.writableEnded) {
					response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
					response.end(error instanceof Error ? error.message : String(error));
				}
				return;
			}
			while (at < stack.length) {
				const { mount, fn } = stack[at++];
				const url = request.url ?? '/';
				if (mount) {
					if (!url.startsWith(mount)) continue;
					const rest = url.slice(mount.length) || '/';
					const inner = (err) => {
						request.url = url;
						next(err);
					};
					request.url = rest.startsWith('/') ? rest : `/${rest}`;
					try {
						const out = fn(request, response, inner);
						if (out?.catch) out.catch(inner);
					} catch (caught) {
						inner(caught);
					}
					return;
				}
				try {
					const out = fn(request, response, next);
					if (out?.catch) out.catch(next);
				} catch (caught) {
					next(caught);
				}
				return;
			}
			if (!response.writableEnded) {
				response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
				response.end('Not found');
			}
		};
		next();
	};
	const httpServer = createServer(dispatch);
	// Trust only the key pinned when packaging. No update API or network activity
	// on an unconfigured desktop. Do not delay the first page for a download.
	const publisherFile = join(root, 'update-publisher.json');
	const enabled = ownEnv('UPDATES_DISABLED') !== '1' && existsSync(publisherFile);
	let updates;
	if (enabled) {
		use(updatePath, (req, res) => updates ? updates.handle(req, res) : res.writeHead(503).end());
	}

	// The built pages' files (each named by what it holds, kept by a device for good), as retainnotePages served them.
	use(CLIENT_BASE, (request, response, next) => {
		const file = resolve(folder, `.${decodeURIComponent((request.url ?? '/').split('?', 1)[0])}`);
		let stats = null;
		try {
			stats = file.startsWith(folder + sep) ? statSync(file) : null;
		} catch {
			// Not there.
		}
		if (!stats?.isFile()) return next();
		const kept = file.startsWith(join(folder, 'assets') + sep);
		response.writeHead(200, { 'Content-Type': CLIENT_TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': stats.size, 'Cache-Control': kept ? 'public, max-age=31536000, immutable' : 'no-cache' });
		if (request.method === 'HEAD') return response.end();
		createReadStream(file).pipe(response);
	});
	// The pages themselves, pre-rendered in every supported locale.
	use(async (request, response, next) => {
		const path = (request.url ?? '/').split('?', 1)[0];
		if (request.method !== 'GET' && request.method !== 'HEAD') return next();
		if (PUBLIC_ASSETS.has(path)) {
			const file = join(root, 'public', path);
			if (!existsSync(file)) return next();
			response.writeHead(200, { 'Content-Type': CLIENT_TYPES[extname(file)], 'Content-Length': statSync(file).size, 'Cache-Control': 'no-cache' });
			if (request.method === 'HEAD') return response.end();
			return createReadStream(file).on('error', () => response.destroy()).pipe(response);
		}
		if (path === '/') {
			response.writeHead(302, { Location: '/retainnote' });
			return response.end();
		}
		const page = path === '/retainnote' || path === '/retainnote/' ? 'renderRetainNotePage' : path === '/retainnote/window' ? 'renderRetainNoteWindow' : null;
		if (!page) return next();
		try {
			const name = page === 'renderRetainNotePage' ? 'retainnote' : 'window';
			const acceptLanguage = request.headers['accept-language'] ?? null;
			const language = await locales.spoken(askedLocales(acceptLanguage));
			let html = built.shells?.[language]?.[name];
			if (!html) {
				// A client built before shells were pre-rendered.
				const render = await import(pathToFileURL(join(folder, 'ssr', 'render.mjs')).href);
				const drawn = await render[page]({ root, acceptLanguage });
				html = builtPage(drawn.html, built.pages[name], { stylesMark: render.STYLES, entry: PAGES[name].entry, assets: assetNames() });
			}
			if (updates) html = html.replace('</head>', '<meta name="retainnote-updates" content="1"></head>');
			response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html), 'Cache-Control': 'no-store' });
			response.end(html);
		} catch (error) {
			next(error);
		}
	});

	sayWhyItEnds();
	let publisher, store;
	if (enabled) {
		try {
			const { publisherConfig, defaultUpdateDir, updateDirectory } = await import('./server/updates/config.mjs');
			const { createUpdateStore } = await import('./server/updates/store.mjs');
			const { publicKey, feed } = JSON.parse(readFileSync(publisherFile, 'utf8'));
			const dir = ownEnv('UPDATE_DIR') || defaultUpdateDir();
			publisher = { ...publisherConfig(publicKey, feed), dir };
			store = createUpdateStore({ dir: updateDirectory(dir, publicKey), publicKey });
		} catch (error) {
			console.warn('[updates] Disabled', error);
		}
	}
	const options = { projectRoot: root, site: SITE, builds, desktopReview, httpServer };
	let backend;
	try {
		backend = await createBackend({ ...options, store });
	} catch (error) {
		if (!store) throw error;
		console.warn('[updates] Starting with installed backend', error.message);
		store = null;
		backend = await createBackend(options);
	}
	use(backend.middleware);
	if (store) {
		try {
			const { moduleRuntime } = await import('./server/updates/runtime.mjs');
			updates = moduleRuntime({ ...publisher, backend: backend.updateBackend, packages: backend.packages });
			httpServer.once('listening', () => { void updates.start().catch(console.warn); });
			httpServer.once('close', () => { void updates.dispose().catch(console.warn); });
		} catch (error) {
			console.warn('[updates] Disabled', error);
		}
	}

	const listen = (candidate) =>
		new Promise((resolveListen, reject) => {
			const onError = (error) => {
				httpServer.off('listening', onListening);
				reject(error);
			};
			const onListening = () => {
				httpServer.off('error', onError);
				resolveListen(candidate);
			};
			httpServer.once('error', onError);
			httpServer.once('listening', onListening);
			httpServer.listen(candidate, host);
		});
	let actual = null;
	for (let candidate = port; candidate < port + 20 && actual === null; candidate += 1) {
		try {
			actual = await listen(candidate);
		} catch (error) {
			if (error?.code !== 'EADDRINUSE') {
				await backend.close();
				throw error;
			}
		}
	}
	if (actual === null) {
		await backend.close();
		throw new Error(t('端口 {port} 起都被人占了', { port }));
	}
	const url = `http://${host}:${actual}/`;
	const told = codeCache(root, SERVER_FILE);
	const forget = () => {
		try {
			if (JSON.parse(readFileSync(told, 'utf8')).pid === process.pid) rmSync(told);
		} catch {
			// Not there, or another's.
		}
	};
	mkdirSync(dirname(told), { recursive: true });
	writeFileSync(told, JSON.stringify({ pid: process.pid, url }));
	process.once('exit', forget);
	return {
		server: httpServer,
		url,
		close: async () => {
			forget();
			await new Promise((done) => httpServer.close(done));
			await backend.close();
		},
	};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const asked = (name) => {
		const at = process.argv.indexOf(`--${name}`);
		return at > 0 ? process.argv[at + 1] : undefined;
	};
	const desktopReview = process.argv.includes('--desktop-review') ? readDesktopReview(process.stdin) : undefined;
	const clientDir = asked('client') ?? (ownEnv('CLIENT_DIR') ? resolve(ownEnv('CLIENT_DIR')) : undefined);
	const { url } = await startProduction({ port: Number(asked('port') ?? process.env.PORT ?? 4321), host: asked('host') ?? 'localhost', desktopReview, clientDir });
	console.log(`RetainNote: ${url}retainnote`);
}
