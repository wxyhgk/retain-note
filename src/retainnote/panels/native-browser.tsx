import { ArrowLeft, ArrowRight, ExternalLink, MessageSquarePlus, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { RetainNotePanel } from '@blog/kernel/ui.ts';
import { retainnoteRoot } from '../common/page-errors';
import './native-browser.css';

type Bounds = { x: number; y: number; width: number; height: number };
type Action =
	| { kind: 'status' | 'back' | 'forward' | 'reload' | 'openOutside' }
	| { kind: 'place'; bounds: Bounds | null }
	| { kind: 'navigate'; url: string; bounds: Bounds };
type BrowserState = { url: string | null; selection_available?: boolean };
type Invoke = {
	(command: 'sidebar_browser', args: { action: Action }): Promise<BrowserState>;
	(command: 'sidebar_browser_selection'): Promise<string>;
};

const URL_CHANGED = 'retainnote-browser-url';

/** A child Webview is above the HTML document. Hide it while our own overlays need that space. */
function boundsOf(surface: HTMLElement): Bounds | null {
	if (document.hidden || surface.closest('[hidden], [inert]') || document.querySelector('dialog[open], [data-slot="dialog-overlay"][data-state="open"]')) return null;
	const { x, y, width, height } = surface.getBoundingClientRect();
	if (width < 1 || height < 1) return null;
	const overlays = document.querySelectorAll<HTMLElement>('#ui-layer [data-state="open"], #ai-float:not([hidden]), #mini-app-layer .mini-app-window:not([hidden]), .task-tray:not([hidden]), .pm-figure-large');
	for (const overlay of overlays) {
		const rect = overlay.getBoundingClientRect();
		if (rect.width && rect.height && rect.left < x + width && rect.right > x && rect.top < y + height && rect.bottom > y) return null;
	}
	return { x, y, width, height };
}

function Browser({ send, shareSelection, pane }: { send(action: Action): Promise<BrowserState>; shareSelection?: () => Promise<boolean>; pane: HTMLElement }) {
	const surface = useRef<HTMLDivElement>(null);
	const address = useRef<HTMLInputElement>(null);
	const [url, setUrl] = useState<string | null>(null);
	const [error, setError] = useState('');
	const [sharing, setSharing] = useState(false);

	useEffect(() => {
		const host = surface.current!;
		let frame = 0;
		let last = '';
		function sync() {
			frame = 0;
			const bounds = boundsOf(host);
			const key = JSON.stringify(bounds);
			if (key === last) return;
			last = key;
			void send({ kind: 'place', bounds }).catch(() => {
				last = '';
			});
		}
		const schedule = () => { frame ||= requestAnimationFrame(sync); };
		const changeUrl = (value: string) => {
			setUrl(value);
			if (address.current && (document.activeElement !== address.current || !address.current.value)) address.current.value = value;
			schedule();
		};
		const changed = (event: Event) => changeUrl((event as CustomEvent<string>).detail);
		const hide = () => {
			last = '';
			void send({ kind: 'place', bounds: null }).catch(() => {});
		};
		window.addEventListener(URL_CHANGED, changed);
		window.addEventListener('resize', schedule);
		window.addEventListener('pagehide', hide);
		window.addEventListener('pageshow', schedule);
		document.addEventListener('visibilitychange', schedule);
		const resize = new ResizeObserver(schedule);
		resize.observe(host);
		const attributes = new MutationObserver(schedule);
		attributes.observe(pane, { attributes: true, attributeFilter: ['hidden'] });
		attributes.observe(pane.parentElement!, { attributes: true, attributeFilter: ['inert'] });
		// The native view also needs to yield to drawers and windows that move without resizing the sidebar.
		const overlays = new MutationObserver(schedule);
		for (const selector of ['#ui-layer', '#ai-float', '#mini-app-layer', '.task-tray']) {
			const node = document.querySelector(selector);
			if (node) overlays.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'data-state', 'style'] });
		}
		// Native HTML dialogs are inserted by block-sheet.ts outside the shell.
		const dialogs = new MutationObserver(schedule);
		dialogs.observe(document.body, { childList: true });
		document.addEventListener('toggle', schedule, true);
		void send({ kind: 'status' }).then((state) => {
			if (host.isConnected && state.url) changeUrl(state.url);
		}, () => {});
		schedule();
		return () => {
			cancelAnimationFrame(frame);
			resize.disconnect();
			attributes.disconnect();
			overlays.disconnect();
			dialogs.disconnect();
			window.removeEventListener(URL_CHANGED, changed);
			window.removeEventListener('resize', schedule);
			window.removeEventListener('pagehide', hide);
			window.removeEventListener('pageshow', schedule);
			document.removeEventListener('visibilitychange', schedule);
			document.removeEventListener('toggle', schedule, true);
			hide();
		};
	}, [pane, send]);

	function run(action: Action) {
		setError('');
		void send(action).catch((reason: unknown) => {
			setError(reason === 'unsupported-url' ? t('请输入可公开访问的 HTTP 或 HTTPS 网址') : t('没能操作浏览器，请重试'));
		});
	}

	function navigate(event: FormEvent) {
		event.preventDefault();
		const typed = address.current!.value.trim();
		if (!typed) return;
		const bounds = boundsOf(surface.current!);
		if (!bounds) return;
		address.current?.blur();
		const target = /^(?:[a-z][a-z\d+.-]*:\/\/|file:|data:|javascript:)/iu.test(typed) ? typed : `https://${typed}`;
		run({ kind: 'navigate', url: target, bounds });
	}

	async function share() {
		if (!shareSelection) return;
		setError('');
		setSharing(true);
		try {
			if (!(await shareSelection())) setError(t('请先在网页中选中文字'));
		} catch {
			setError(t('没能附上网页选区，请重试'));
		} finally {
			setSharing(false);
		}
	}

	return <>
		<form className="native-browser-bar" onSubmit={navigate}>
			<button type="button" disabled={!url} title={t('后退')} aria-label={t('后退')} onClick={() => run({ kind: 'back' })}><ArrowLeft aria-hidden /></button>
			<button type="button" disabled={!url} title={t('前进')} aria-label={t('前进')} onClick={() => run({ kind: 'forward' })}><ArrowRight aria-hidden /></button>
			<button type="button" disabled={!url} title={t('重新加载')} aria-label={t('重新加载')} onClick={() => run({ kind: 'reload' })}><RotateCw aria-hidden /></button>
			<input ref={address} aria-label={t('网址')} placeholder={t('输入网址')} spellCheck={false} autoComplete="off" onFocus={(event) => event.currentTarget.select()} />
			{shareSelection && <button type="button" disabled={!url || sharing} title={t('把网页选区附到 AI 草稿')} aria-label={t('把网页选区附到 AI 草稿')} onClick={() => void share()}><MessageSquarePlus aria-hidden /></button>}
			<button type="button" disabled={!url} title={t('在系统浏览器中打开')} aria-label={t('在系统浏览器中打开')} onClick={() => run({ kind: 'openOutside' })}><ExternalLink aria-hidden /></button>
		</form>
		{error && <p className="native-browser-error" role="alert">{error}</p>}
		<div className="native-browser-surface" ref={surface}>
			{!url && <p>{t('输入网址，按回车打开网页')}</p>}
		</div>
	</>;
}

export function registerNativeBrowser(register: (panel: RetainNotePanel) => void, attach: (text: string) => void): void {
	const { __TAURI_INTERNALS__: desktop } = window as Window & { __TAURI_INTERNALS__?: { invoke: Invoke } };
	if (!desktop?.invoke) return;
	const send = (action: Action) => desktop.invoke('sidebar_browser', { action });
	// An older desktop build has no command for the native view.
	const shareSelection = async () => {
		const text = await desktop.invoke('sidebar_browser_selection');
		if (!text.trim()) return false;
		attach(text);
		return true;
	};
	void send({ kind: 'status' }).then((state) => register({
		key: 'web-browser',
		label: t('浏览器'),
		draw(pane) {
			const root = retainnoteRoot(pane, 'native-browser');
			root.render(<Browser send={send} pane={pane} shareSelection={state.selection_available ? shareSelection : undefined} />);
			return () => root.unmount();
		},
	}), () => {});
}
