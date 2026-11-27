// 主动告诉你 (server/notify/notifier.mjs): the page tells the server the author is using the RetainNote — while its window
// has the focus, now and then, and at once when they come back to it or type — so that what it has to tell them goes
// to their phone (QQ) only when they are away.
import { request } from '../api/http';

/** How often it says so while the window has the focus. */
const EVERY = 60_000;
/** Not said again sooner than this after a key or a click. */
const AGAIN_AFTER = 20_000;

export function watchPresence(): void {
	let last = 0;
	const say = () => {
		if (!document.hasFocus() || Date.now() - last < AGAIN_AFTER) return;
		last = Date.now();
		void request('/api/retainnote/presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
	};
	say();
	window.setInterval(() => {
		last = 0;
		say();
	}, EVERY);
	window.addEventListener('focus', () => {
		last = 0;
		say();
	});
	window.addEventListener('keydown', say, { capture: true, passive: true });
	window.addEventListener('pointerdown', say, { capture: true, passive: true });
}
