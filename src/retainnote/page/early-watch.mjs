/**
 * What RetainNote's pages run before anything else (page/render.tsx puts it in their head, as text: it imports nothing
 * and uses nothing outside itself), so that it works even when their code does not load:
 *
 * - 出错记录: an error nothing caught (thrown, a promise rejected with no one waiting, a script that did not load) told to
 *   the server (server/system/page-errors.mjs), each different one once a load of the page and at most {@link MOST};
 *   `window.__retainnoteTell` tells one more (common/page-errors.ts: a part of the shell React gave up drawing).
 * - 没能启动完 (the RetainNote's page only, `recover`): went wrong before the page's code was running (main.ts marks it so
 *   on the <html> once it has put the page together, `data-running`), and still not running a while after; or not
 *   running at all after a long while: a plain screen over the page, 重新加载 or 最小启动 (安全模式, ?safe), or 继续等. It
 *   goes once the page runs. What goes wrong after that (an article that does not open) the page says itself.
 *
 * - A part of the page's code that did not load (RetainNote's code changed while the page was open: the parts it loads
 *   later are gone): the page loaded again, once, as t3code does (apps/web/src/lib/chunkReloadGuard.ts, MIT); not again
 *   within a minute (sessionStorage), so a part that never loads does not reload it over and over.
 *
 * @param {{ endpoint: string, where: string, recover: boolean, grace: number, slow: number, words: Record<string, string> }} options
 */
export function earlyWatch(options) {
	const MOST = 20;
	/** How each browser says a module imported later did not load (Chromium, Firefox, Safari). */
	const CHUNK_FAILED = ['Failed to fetch dynamically imported module', 'error loading dynamically imported module', 'Importing a module script failed'];
	const RELOADED = 'retainnote.chunk-reloaded';
	const chunkFailed = (message) => CHUNK_FAILED.some((prefix) => String(message || '').startsWith(prefix));
	/** Loaded again, unless it was so within a minute (or nothing can be kept to tell: it might never stop). */
	const reloadOnce = () => {
		try {
			const at = Number(sessionStorage.getItem(RELOADED)) || 0;
			if (Date.now() - at < 60_000) return false;
			sessionStorage.setItem(RELOADED, String(Date.now()));
		} catch {
			return false;
		}
		setTimeout(() => location.reload(), 50);
		return true;
	};
	const told = new Set();
	let last = '';

	const tell = (kind, message, stack, where) => {
		const said = String(message || '').slice(0, 1000);
		if (!said || told.size >= MOST) return;
		const key = `${kind}\n${said}\n${String(stack || '').split('\n').slice(0, 3).join('\n')}`;
		if (told.has(key)) return;
		told.add(key);
		try {
			const body = {
				kind,
				message: said,
				stack: String(stack || ''),
				where: where || options.where,
				page: location.pathname + location.search,
				agent: navigator.userAgent + ('__TAURI_INTERNALS__' in window ? ' (Tauri)' : ''),
			};
			void fetch(options.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
		} catch {
			// Not told: nothing more to be done from here.
		}
	};
	window.__retainnoteTell = tell;

	const started = () => document.documentElement.hasAttribute('data-running');

	const show = (slow) => {
		if (started() || document.getElementById('start-trouble')) return;
		const words = options.words;
		const box = document.createElement('div');
		box.id = 'start-trouble';
		box.setAttribute('role', 'alertdialog');
		box.setAttribute('aria-label', slow ? words.slowTitle : words.failedTitle);
		box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--background,Canvas);color:var(--foreground,CanvasText);font:14px/1.6 -apple-system,"PingFang SC",system-ui,sans-serif';
		const card = document.createElement('div');
		card.style.cssText = 'max-width:480px;width:100%;display:grid;gap:12px';
		const title = document.createElement('h2');
		title.style.cssText = 'margin:0;font-size:18px;font-weight:600';
		title.textContent = slow ? words.slowTitle : words.failedTitle;
		const explain = document.createElement('p');
		explain.style.cssText = 'margin:0;color:var(--muted-foreground,GrayText)';
		explain.textContent = words.explain;
		card.append(title, explain);
		if (last) {
			const error = document.createElement('pre');
			error.className = 'start-trouble-error';
			error.style.cssText = 'margin:0;max-height:160px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:12px/1.5 ui-monospace,Menlo,monospace;color:var(--danger,#c62828);background:transparent;border:1px solid var(--border,GrayText);border-radius:6px;padding:8px 10px';
			error.textContent = last;
			card.append(error);
		}
		const row = document.createElement('div');
		row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
		const button = (text, primary, run) => {
			const each = document.createElement('button');
			each.type = 'button';
			each.textContent = text;
			each.style.cssText = `height:32px;padding:0 14px;border-radius:6px;font:inherit;cursor:pointer;border:1px solid ${primary ? 'var(--foreground,CanvasText)' : 'var(--border,GrayText)'};background:${primary ? 'var(--foreground,CanvasText)' : 'transparent'};color:${primary ? 'var(--background,Canvas)' : 'inherit'}`;
			each.addEventListener('click', run);
			row.append(each);
			return each;
		};
		button(words.reload, true, () => location.reload()).id = 'start-trouble-reload';
		button(words.safe, false, () => {
			const url = new URL(location.href);
			url.searchParams.set('safe', '1');
			location.href = url.href;
		}).id = 'start-trouble-safe';
		button(words.wait, false, () => box.remove()).id = 'start-trouble-wait';
		const hint = document.createElement('p');
		hint.style.cssText = 'margin:0;font-size:12px;color:var(--muted-foreground,GrayText)';
		hint.textContent = words.hint;
		card.append(row, hint);
		box.append(card);
		document.body.append(box);
		if (slow) tell('start', words.slowTold, '', '');
		// Started after all: out of the way.
		const gone = setInterval(() => {
			if (!box.isConnected) clearInterval(gone);
			else if (started()) {
				clearInterval(gone);
				box.remove();
			}
		}, 500);
	};

	/** Went wrong before the page started: it is shown, should the page still not have started a while after. */
	const wrong = (message) => {
		if (!options.recover || started()) return;
		last = String(message || '').slice(0, 1000);
		setTimeout(() => show(false), options.grace);
	};

	addEventListener(
		'error',
		(event) => {
			const target = event.target;
			// A script or a stylesheet of the page's that did not load (told on the element, not the window).
			if (target && target !== window && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
				const message = `${options.words.notLoaded} ${target.src || target.href || ''}`;
				tell('error', message, '', '');
				if (target.tagName === 'SCRIPT') wrong(message);
				return;
			}
			if (target && target !== window) return;
			const error = event.error;
			const message = (error && error.message) || event.message || '';
			tell('error', message, (error && error.stack) || (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : ''), '');
			wrong(message);
		},
		true,
	);
	addEventListener('unhandledrejection', (event) => {
		const reason = event.reason;
		const message = reason && typeof reason === 'object' && 'message' in reason ? String(reason.message) : String(reason);
		tell('rejection', message, (reason && reason.stack) || '', '');
		if (chunkFailed(message) && reloadOnce()) return;
		wrong(message);
	});
	// Vite's own word for a part that did not load (its preloads): loaded again once, the error not thrown.
	addEventListener('vite:preloadError', (event) => {
		if (reloadOnce()) event.preventDefault();
	});
	if (options.recover) setTimeout(() => show(true), options.slow);
}
