// Who else has the RetainNote open, and what each looks at (another device of the author's, let in by 其他设备访问; another
// window here): this page says what it shows as that changes (looked at every 2 s), and every 25 s while open, and as
// it goes; the others are kept in the shell's state (`elsewhere`), drawn at the left column's foot (shell/DevicesHere.tsx),
// a click opening the same here (接力). The server keeps the list (server/devices-here.mjs) and tells it (`devices`).
import { t } from '@blog/i18n/index.mjs';
import { THIS_PAGE } from '../api/articles';
import { leaveHere, pagesHere, sayHere, type ViewHere } from '../api/devices';
import { watchDevicesHere } from '../common/disk-events';
import { shell, type PageElsewhere } from '../shell/shell-state';

/** How often what is shown is looked at, and how often it is said anyway (the server forgets one not heard from in 70 s). */
const LOOK_EVERY = 2000;
const SAY_EVERY = 25_000;

const isPage = (entry: unknown): entry is PageElsewhere => Boolean(entry) && typeof (entry as PageElsewhere).client === 'string' && typeof (entry as PageElsewhere).view === 'object';

/**
 * The pages there but this one, each said as this page says it: another device by its name; one of the machine the
 * RetainNote runs on, by that machine's name when this page is on another device (`host`), else as another window.
 */
function others(pages: unknown[], host: string | null): PageElsewhere[] {
	return pages
		.filter(isPage)
		.filter((page) => page.client !== THIS_PAGE)
		.map((page) => ({ ...page, label: page.device ?? host ?? t('另一个窗口') }));
}

/** `view()`: what this page shows now. Returns the function that stops. */
export function followDevicesHere(view: () => ViewHere): () => void {
	let said = '';
	let saidAt = 0;
	const active = () => document.visibilityState === 'visible' && document.hasFocus();
	/** The machine's name when this page is on another device (said by the server as this page says what it shows). */
	let host: string | null = null;
	let heard: unknown[] = [];
	const keep = (pages: unknown[]) => {
		heard = pages;
		shell.set({ elsewhere: others(pages, host) });
	};

	/** Gone (the page hidden away for good, or going): nothing said after the leave, which it would undo. */
	let left = false;

	/** Shown again from the browser's cache after it went: said so once, the server taking it back. */
	let returned = false;

	function say(force = false): void {
		if (left) return;
		const now = view();
		const state = JSON.stringify([now, active()]);
		if (!force && state === said && Date.now() - saidAt < SAY_EVERY) return;
		said = state;
		saidAt = Date.now();
		const back = returned;
		returned = false;
		void sayHere(THIS_PAGE, now, active(), back).then(
			(answer) => {
				host = answer.remote ? answer.host || t('这台电脑') : null;
				keep(answer.pages ?? heard);
			},
			() => {},
		);
	}

	const look = window.setInterval(() => say(), LOOK_EVERY);
	const sayNow = () => say(true);
	document.addEventListener('visibilitychange', sayNow);
	window.addEventListener('focus', sayNow);
	window.addEventListener('blur', sayNow);
	const gone = () => {
		left = true;
		leaveHere(THIS_PAGE);
	};
	// Back from the browser's cache (‹ to it): there again.
	const back = (event: PageTransitionEvent) => {
		if (!event.persisted) return;
		left = false;
		returned = true;
		say(true);
	};
	window.addEventListener('pagehide', gone);
	window.addEventListener('pageshow', back);
	// Back after a loss (the server restarted, the line dropped): said again, the list read again.
	const stop = watchDevicesHere(({ pages }) => keep(pages), () => {
		say(true);
		void pagesHere().then(({ pages }) => keep(pages), () => {});
	});
	say(true);
	return () => {
		window.clearInterval(look);
		document.removeEventListener('visibilitychange', sayNow);
		window.removeEventListener('focus', sayNow);
		window.removeEventListener('blur', sayNow);
		window.removeEventListener('pagehide', gone);
		window.removeEventListener('pageshow', back);
		stop();
		gone();
	};
}
