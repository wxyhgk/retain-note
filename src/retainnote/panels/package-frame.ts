import { t } from '@blog/i18n/index.mjs';
import { openAppPackage, trackAppView } from '../api/apps';
import { bridgeError } from '../windows/retainnote-line';

const MESSAGE = 'retainnote-app';

/** The sandboxed document supplies its own port, bound to the issued package URL and the current load. */
export function packageFrame(frame: HTMLIFrameElement, id: string, options: {
	call(method: string, args: unknown[], signal: AbortSignal): Promise<unknown>;
	error(error: unknown): void;
}) {
	frame.setAttribute('sandbox', 'allow-scripts');
	frame.referrerPolicy = 'no-referrer';
	let ticket: string | undefined;
	let challenge: string | undefined;
	let port: MessagePort | undefined;
	let active: AbortController | undefined;
	let untrack: (() => void) | undefined;
	let generation = 0;
	let handshakeUsed = false;
	const theme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
	const disconnect = () => {
		active?.abort();
		active = undefined;
		port?.close();
		port = undefined;
		untrack?.();
		untrack = undefined;
	};
	const connect = () => {
		if (!ticket || handshakeUsed) {
			disconnect();
			return;
		}
		disconnect();
		handshakeUsed = true;
		challenge = crypto.randomUUID();
		frame.contentWindow?.postMessage({ kind: MESSAGE, type: 'connect', challenge, theme: theme() }, '*');
	};
	const receive = (event: MessageEvent) => {
		const data = event.data;
		if (ticket && event.source === frame.contentWindow && event.origin === 'null' && data?.kind === MESSAGE && data.type === 'error') {
			options.error(String(data.message ?? t('小程序出错了')));
			return;
		}
		if (!ticket || !challenge || event.source !== frame.contentWindow || event.origin !== 'null' || data?.kind !== MESSAGE
			|| data.type !== 'package-port' || data.ticket !== ticket || data.challenge !== challenge || !event.ports[0]) return;
		challenge = undefined;
		const connection = event.ports[0];
		const current = new AbortController();
		port = connection;
		active = current;
		untrack = trackAppView(id, frame);
		let busy = false;
		connection.onmessage = ({ data: call }: MessageEvent) => {
			if (current.signal.aborted || call?.type !== 'call' || !Number.isSafeInteger(call.id) || typeof call.method !== 'string' || !Array.isArray(call.args)) return;
			const reply = (answer: Record<string, unknown>) => {
				if (!current.signal.aborted) connection.postMessage({ type: 'answer', id: call.id, ...answer });
			};
			if (busy) {
				reply({ error: t('小程序还有一项请求在处理') });
				return;
			}
			busy = true;
			void options.call(call.method, call.args, current.signal)
				.then((result) => reply({ result }), (error: unknown) => reply(bridgeError(error)))
				.finally(() => { busy = false; });
		};
	};
	frame.addEventListener('load', connect);
	window.addEventListener('message', receive);
	const observer = new MutationObserver(() => port?.postMessage({ type: 'theme', theme: theme() }));
	observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	return {
		async load(entry = '') {
			const attempt = ++generation;
			ticket = undefined;
			challenge = undefined;
			handshakeUsed = false;
			disconnect();
			try {
				const view = await openAppPackage(id, entry);
				if (attempt !== generation) return;
				ticket = view.ticket;
				frame.src = view.url;
			} catch (error) {
				if (attempt === generation) options.error(error);
			}
		},
		dispose() {
			generation++;
			ticket = undefined;
			challenge = undefined;
			disconnect();
			observer.disconnect();
			frame.removeEventListener('load', connect);
			window.removeEventListener('message', receive);
		},
	};
}
