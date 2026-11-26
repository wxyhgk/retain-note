import { createRoot, type Root } from 'react-dom/client';

import { t } from '@blog/i18n/index.mjs';

/**
 * 出错记录 from the page's own code: what page/early-watch.mjs does not see by itself, told the same way (once each,
 * kept by the server: server/system/page-errors.mjs). And a part of the page drawn by React that gives up (an error
 * while drawing it: React then draws nothing there): told, and in its place a plain note to load the page again,
 * instead of a blank.
 */

type Tell = (kind: string, message: string, stack: string, where: string) => void;

/** Tells the server of `error` (`kind`: `react` for a part React gave up drawing), seen in `where`. */
export function tellPageError(error: unknown, where: string, kind = 'error'): void {
	const tell = (window as unknown as { __retainnoteTell?: Tell }).__retainnoteTell;
	const message = error instanceof Error ? error.message : String(error);
	const stack = error instanceof Error ? (error.stack ?? '') : '';
	if (tell) {
		tell(kind, message, stack, where);
		return;
	}
	// A page without early-watch (a test's): told directly.
	void fetch('/api/retainnote/page-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, message, stack, where }) }).catch(() => {});
}

/**
 * In place of a part React gave up drawing: that it went wrong, what, and 重新加载. Plain DOM (React is no more there).
 */
export function showBrokenPart(container: HTMLElement, error: unknown): void {
	const note = document.createElement('div');
	note.className = 'retainnote-broken-part';
	note.setAttribute('role', 'alert');
	const words = document.createElement('p');
	words.textContent = t('这一块出错了，没法再显示。笔记没有受影响。');
	const what = document.createElement('p');
	what.className = 'retainnote-broken-part-error';
	what.textContent = error instanceof Error ? error.message : String(error);
	const reload = document.createElement('button');
	reload.type = 'button';
	reload.textContent = t('重新加载');
	reload.addEventListener('click', () => window.location.reload());
	note.append(words, what, reload);
	container.replaceChildren(note);
}

/**
 * React's root in `container`, as createRoot, but a part that gives up is told (`where`: which part) and replaced by
 * {@link showBrokenPart} instead of left blank.
 */
export function retainnoteRoot(container: HTMLElement, where: string): Root {
	return createRoot(container, {
		onUncaughtError(error) {
			console.error(error);
			tellPageError(error, where, 'react');
			// After React has let go of what it drew there.
			window.setTimeout(() => showBrokenPart(container, error));
		},
	});
}

