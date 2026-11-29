// The windows of their own (显示方式 › 新窗口: a 小程序, the AI): what they ask of the RetainNote here answered, and
// whether one has opened.
import { t } from '@blog/i18n/index.mjs';
import type { createMiniApps } from '../panels/mini-apps';
import { answerWindows } from '../windows/retainnote-line';
import type { createAiChat } from './ai-chat';

/** How long a window has to say it is open. */
const HELLO_WAIT = 6000;

export function connectWindows(miniApps: ReturnType<typeof createMiniApps>, chat: ReturnType<typeof createAiChat>) {
	const line = answerWindows(async (method, args) => {
		if (method === 'app.call') return miniApps.answerFor(String(args[0]), String(args[1]), Array.isArray(args[2]) ? args[2] : []);
		if (method === 'app.dock') {
			const where = args[1] === 'side' || args[1] === 'float' ? args[1] : 'page';
			await miniApps.openIn(String(args[0]), where, String(args[2] ?? ''));
			return true;
		}
		if (method.startsWith('ai.')) return chat.answerWindow(method, args);
		throw new Error(t('RetainNote 不认识 {method}', { method }));
	});

	/** Whether a window showing `kind` says it is open within a few seconds. */
	function opened(kind: string): Promise<boolean> {
		return new Promise((resolve) => {
			const timer = window.setTimeout(() => {
				stop();
				resolve(false);
			}, HELLO_WAIT);
			const stop = line.heard(({ what, kind: shown }) => {
				if (what !== 'hello' || shown !== kind) return;
				clearTimeout(timer);
				stop();
				resolve(true);
			});
		});
	}

	chat.windows(line, opened);
	return {
		/** Tells every window what changed (the notes). */
		tell: (event: string) => line.tell(event),
		opened,
	};
}
