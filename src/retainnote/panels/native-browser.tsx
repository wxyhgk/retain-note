import { ArrowLeft, ArrowRight, ExternalLink, MessageSquarePlus, Plus, RotateCw, X } from '@blog/icons/index.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { RetainNotePanel } from '@blog/kernel/ui.ts';
import { desktopBridge, type BrowserTab } from '../common/desktop-bridge';
import { retainnoteRoot } from '../common/page-errors';
import './native-browser.css';

type Bounds = { x: number; y: number; width: number; height: number };
type Action =
	| { kind: 'status' | 'back' | 'forward' | 'reload' | 'openOutside' }
	| { kind: 'place'; bounds: Bounds | null }
	| { kind: 'navigate'; url: string; bounds: Bounds };
type BrowserState = { url: string | null; selection_available?: boolean };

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

function ElectronBrowser({ attach, pane }: { attach(text: string): void; pane: HTMLElement }) {
	const surface = useRef<HTMLDivElement>(null);
	const address = useRef<HTMLInputElement>(null);
	const selectedRef = useRef('');
	const [tabs, setTabs] = useState<BrowserTab[]>([]);
	const [selected, setSelected] = useState('');
	const [addressValue, setAddressValue] = useState('');
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);
	const initialTab = useRef<Promise<void> | null>(null);
	const bridge = desktopBridge();
	if (bridge?.platform !== 'electron') return null;
	const browser = bridge.electron.browser;
	const current = tabs.find(({ id }) => id === selected) ?? tabs.find(({ active }) => active);

	async function refresh() {
		try {
			if (!initialTab.current) {
				initialTab.current = (async () => {
					if ((await browser.listTabs()).length === 0) await browser.createTab();
				})();
			}
			try { await initialTab.current; }
			catch (reason) { initialTab.current = null; throw reason; }
			const next = await browser.listTabs();
			setTabs(next);
			const active = next.find(({ active }) => active);
			const chosen = next.some(({ id }) => id === selectedRef.current) ? selectedRef.current : active?.id ?? '';
			selectedRef.current = chosen;
			setSelected(chosen);
			if (document.activeElement !== address.current) setAddressValue(next.find(({ id }) => id === chosen)?.url ?? '');
			setError('');
		} catch (reason) { setError(reason instanceof Error ? reason.message : t('没能读取浏览器标签')); }
	}

	useEffect(() => {
		void refresh();
		const timer = window.setInterval(() => void refresh(), 1000);
		return () => window.clearInterval(timer);
	}, []);

	const tabKey = tabs.map(({ id }) => id).join('|');
	useEffect(() => {
		const host = surface.current;
		if (!host) return;
		let frame = 0;
		let last = '';
		function sync() {
			frame = 0;
			const bounds = boundsOf(host!);
			const key = JSON.stringify([selected, bounds]);
			if (key === last) return;
			last = key;
			for (const tab of tabs) void browser.setBounds(tab.id, tab.id === selected ? bounds : null).catch(() => { last = ''; });
		}
		const schedule = () => { frame ||= requestAnimationFrame(sync); };
		const resize = new ResizeObserver(schedule);
		resize.observe(host);
		const mutations = new MutationObserver(schedule);
		for (const target of [pane, pane.parentElement, document.querySelector('#ui-layer'), document.querySelector('#ai-float'), document.querySelector('#mini-app-layer'), document.querySelector('.task-tray')]) {
			if (target) mutations.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'open', 'data-state', 'style'] });
		}
		const dialogs = new MutationObserver(schedule);
		dialogs.observe(document.body, { childList: true });
		window.addEventListener('resize', schedule);
		document.addEventListener('visibilitychange', schedule);
		void refresh();
		schedule();
		return () => {
			cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect(); dialogs.disconnect();
			window.removeEventListener('resize', schedule); document.removeEventListener('visibilitychange', schedule);
			for (const tab of tabs) void browser.setBounds(tab.id, null).catch(() => {});
		};
	}, [browser, pane, selected, tabKey]);

	async function run(work: () => Promise<unknown>) {
		setBusy(true); setError('');
		try { await work(); await refresh(); }
		catch (reason) { setError(reason instanceof Error ? reason.message : t('没能操作浏览器，请重试')); }
		finally { setBusy(false); }
	}

	function navigate(event: FormEvent) {
		event.preventDefault();
		const value = addressValue.trim();
		if (!value || !selected) return;
		const url = /^(?:https?:\/\/)/iu.test(value) ? value : 'https://' + value;
		address.current?.blur();
		void run(() => browser.navigate(selected, url));
	}

	function changeTab(id: string) {
		selectedRef.current = id;
		setSelected(id);
		void run(() => browser.selectTab(id));
	}

	async function addTab() {
		await run(async () => { const id = await browser.createTab(); selectedRef.current = id; setSelected(id); });
	}

	async function shareSelection() {
		if (!selected) return;
		await run(async () => {
			const text = await browser.selection(selected);
			if (!text.trim()) throw new Error(t('请先在网页中选中文字'));
			attach(text);
		});
	}

	return <>
		<div className="native-browser-tabs">
			<select aria-label={t('浏览器标签')} value={current?.id ?? ''} onChange={(event) => changeTab(event.target.value)}>
				{!tabs.length && <option value="">{t('新建标签以打开网页')}</option>}
				{tabs.map((tab) => <option key={tab.id} value={tab.id}>{tab.title || tab.url || t('新标签')}</option>)}
			</select>
			<button type="button" title={t('新建标签')} aria-label={t('新建标签')} onClick={() => void addTab()}><Plus aria-hidden /></button>
			<button type="button" title={t('关闭标签')} aria-label={t('关闭标签')} disabled={!current} onClick={() => current && void run(async () => { await browser.closeTab(current.id); selectedRef.current = ''; setSelected(''); })}><X aria-hidden /></button>
		</div>
		<form className="native-browser-bar" onSubmit={navigate}>
			<button type="button" disabled={!current || busy} title={t('后退')} aria-label={t('后退')} onClick={() => current && void run(() => browser.history(current.id, 'back'))}><ArrowLeft aria-hidden /></button>
			<button type="button" disabled={!current || busy} title={t('前进')} aria-label={t('前进')} onClick={() => current && void run(() => browser.history(current.id, 'forward'))}><ArrowRight aria-hidden /></button>
			<button type="button" disabled={!current || busy} title={t('重新加载')} aria-label={t('重新加载')} onClick={() => current && void run(() => browser.history(current.id, 'reload'))}><RotateCw aria-hidden /></button>
			<input ref={address} key={current?.id ?? ''} aria-label={t('网址')} value={addressValue} onChange={(event) => setAddressValue(event.target.value)} placeholder={t('输入网址')} spellCheck={false} autoComplete="off" onFocus={(event) => event.currentTarget.select()} />
			<button type="button" disabled={!current || busy} title={t('把网页选区附到 AI 草稿')} aria-label={t('把网页选区附到 AI 草稿')} onClick={() => void shareSelection()}><MessageSquarePlus aria-hidden /></button>
			<a className="native-browser-external" href={current?.url || undefined} target="_blank" rel="noreferrer" aria-label={t('在新标签页打开网页')} title={t('在新标签页打开网页')}><ExternalLink aria-hidden /></a>
		</form>
		{error && <p className="native-browser-error" role="alert">{error}</p>}
		<div className="native-browser-surface" ref={surface}>{!current?.url && <p>{t('输入网址打开网页。登录状态保存在这台电脑的浏览器配置中。')}</p>}</div>
	</>;
}

type TauriAction =
	| { kind: 'status' | 'back' | 'forward' | 'reload' | 'openOutside' }
	| { kind: 'place'; bounds: Bounds | null }
	| { kind: 'navigate'; url: string; bounds: Bounds };
type TauriBrowserState = { url: string | null; selection_available?: boolean };

function TauriBrowser({ send, shareSelection, pane }: { send(action: TauriAction): Promise<TauriBrowserState>; shareSelection: () => Promise<boolean>; pane: HTMLElement }) {
	const surface = useRef<HTMLDivElement>(null);
	const address = useRef<HTMLInputElement>(null);
	const [url, setUrl] = useState<string | null>(null);
	const [error, setError] = useState('');
	const [sharing, setSharing] = useState(false);
	useEffect(() => {
		const host = surface.current!; let frame = 0; let last = '';
		function sync() {
			frame = 0; const bounds = boundsOf(host); const key = JSON.stringify(bounds);
			if (key === last) return; last = key;
			void send({ kind: 'place', bounds }).catch(() => { last = ''; });
		}
		const schedule = () => { frame ||= requestAnimationFrame(sync); };
		const changeUrl = (value: string) => {
			setUrl(value);
			if (address.current && (document.activeElement !== address.current || !address.current.value)) address.current.value = value;
			schedule();
		};
		const changed = (event: Event) => changeUrl((event as CustomEvent<string>).detail);
		const hide = () => { last = ''; void send({ kind: 'place', bounds: null }).catch(() => {}); };
		window.addEventListener('retainnote-browser-url', changed); window.addEventListener('resize', schedule);
		window.addEventListener('pagehide', hide); window.addEventListener('pageshow', schedule); document.addEventListener('visibilitychange', schedule);
		const resize = new ResizeObserver(schedule); resize.observe(host);
		const overlays = new MutationObserver(schedule);
		for (const selector of ['#ui-layer', '#ai-float', '#mini-app-layer', '.task-tray']) {
			const node = document.querySelector(selector);
			if (node) overlays.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'data-state', 'style'] });
		}
		const dialogs = new MutationObserver(schedule); dialogs.observe(document.body, { childList: true }); document.addEventListener('toggle', schedule, true);
		void send({ kind: 'status' }).then((state) => { if (host.isConnected && state.url) changeUrl(state.url); }, () => {});
		schedule();
		return () => {
			cancelAnimationFrame(frame); resize.disconnect(); overlays.disconnect(); dialogs.disconnect();
			window.removeEventListener('retainnote-browser-url', changed); window.removeEventListener('resize', schedule);
			window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', schedule);
			document.removeEventListener('visibilitychange', schedule); document.removeEventListener('toggle', schedule, true); hide();
		};
	}, [pane, send]);
	function run(action: TauriAction) {
		setError('');
		void send(action).catch((reason: unknown) => setError(reason === 'unsupported-url' ? t('请输入可公开访问的 HTTP 或 HTTPS 网址') : t('没能操作浏览器，请重试')));
	}
	function navigate(event: FormEvent) {
		event.preventDefault(); const typed = address.current!.value.trim(); if (!typed) return;
		const bounds = boundsOf(surface.current!); if (!bounds) return; address.current?.blur();
		const target = /^(?:[a-z][a-z\d+.-]*:\/\/|file:|data:|javascript:)/iu.test(typed) ? typed : 'https://' + typed;
		run({ kind: 'navigate', url: target, bounds });
	}
	async function share() {
		setError(''); setSharing(true);
		try { if (!(await shareSelection())) setError(t('请先在网页中选中文字')); }
		catch { setError(t('没能附上网页选区，请重试')); }
		finally { setSharing(false); }
	}
	return <>
		<form className="native-browser-bar" onSubmit={navigate}>
			<button type="button" disabled={!url} title={t('后退')} aria-label={t('后退')} onClick={() => run({ kind: 'back' })}><ArrowLeft aria-hidden /></button>
			<button type="button" disabled={!url} title={t('前进')} aria-label={t('前进')} onClick={() => run({ kind: 'forward' })}><ArrowRight aria-hidden /></button>
			<button type="button" disabled={!url} title={t('重新加载')} aria-label={t('重新加载')} onClick={() => run({ kind: 'reload' })}><RotateCw aria-hidden /></button>
			<input ref={address} aria-label={t('网址')} placeholder={t('输入网址')} spellCheck={false} autoComplete="off" onFocus={(event) => event.currentTarget.select()} />
			<button type="button" disabled={!url || sharing} title={t('把网页选区附到 AI 草稿')} aria-label={t('把网页选区附到 AI 草稿')} onClick={() => void share()}><MessageSquarePlus aria-hidden /></button>
			<button type="button" disabled={!url} title={t('在系统浏览器中打开')} aria-label={t('在系统浏览器中打开')} onClick={() => run({ kind: 'openOutside' })}><ExternalLink aria-hidden /></button>
		</form>
		{error && <p className="native-browser-error" role="alert">{error}</p>}
		<div className="native-browser-surface" ref={surface}>{!url && <p>{t('输入网址，按回车打开网页')}</p>}</div>
	</>;
}

export function registerNativeBrowser(register: (panel: RetainNotePanel) => void, attach: (text: string) => void, open?: (panel: RetainNotePanel) => void): void {
	// 内置浏览器面板先下线（2026-12-14）：不注册「浏览器」标签；实现保留，恢复时改成 false 即可。
	const browserPanelOff = true;
	const bridge = desktopBridge();
	if (!bridge || browserPanelOff) return;
	if (bridge.platform === 'electron') {
		const panel: RetainNotePanel = {
			key: 'web-browser', label: t('浏览器'),
			draw(pane) {
				const root = retainnoteRoot(pane, 'native-browser');
				root.render(<ElectronBrowser attach={attach} pane={pane} />);
				return () => root.unmount();
			},
		};
		(open ?? register)(panel);
		return;
	}
	const { invoke } = bridge;
	if (!invoke) return;
	const send = (action: TauriAction) => invoke('sidebar_browser', { action }) as Promise<TauriBrowserState>;
	const shareSelection = async () => {
		const text = await invoke('sidebar_browser_selection') as string;
		if (!text.trim()) return false;
		attach(text);
		return true;
	};
	void send({ kind: 'status' }).then(() => register({
		key: 'web-browser', label: t('浏览器'),
		draw(pane) {
			const root = retainnoteRoot(pane, 'native-browser');
			root.render(<TauriBrowser send={send} pane={pane} shareSelection={shareSelection} />);
			return () => root.unmount();
		},
	}), () => {});
}
