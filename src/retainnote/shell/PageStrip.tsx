import { useEffect, useRef, useState } from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Pin, PinOff, Plus, RotateCcw, X } from '@blog/icons/index.ts';
import { motion } from 'motion/react';

import { t } from '@blog/i18n/index.mjs';
import { menuGroups, showContextMenu } from '../common/context-menu';
import { shownKey } from '../common/shortcuts';
import { SETTLE } from '../ui/motion-tokens';
import { PathIcon } from './CurrentPage';
import { takeNewTab } from './new-tab';
import { useActions, useShell } from './shell-state';

type Tab = { key: string; pinned: boolean };
const limit = 24;
const flavor = 'application/x-retainnote-strip';
const stored = 'retainnote:tabs';

/** The tabs this window had (after a reload), else those of the window closed last (the app opened again). */
function restored(): Tab[] {
	try {
		const list: unknown = JSON.parse(sessionStorage.getItem(stored) ?? localStorage.getItem(stored) ?? '[]');
		if (!Array.isArray(list)) return [];
		return list.filter((tab): tab is Tab => typeof tab?.key === 'string' && typeof tab.pinned === 'boolean').slice(0, limit);
	} catch {
		return [];
	}
}

/**
 * The tabs of this window, as Notion's: a page opened takes the place of the one in the tab open, unless it has a tab
 * already (gone to), was asked for in its own (new-tab.ts), or the tab open is pinned. The live editor and its
 * navigation history stay independent of the strip. Its sizes, menu and keys are Notion's desktop app's, written anew.
 */
export function PageStrip() {
	const { slug, title, icon, view, pageIndex: pages } = useShell();
	const act = useActions();
	const [tabs, setTabs] = useState<Tab[]>(restored);
	const [closed, setClosed] = useState<string[]>([]);
	const current = useRef<HTMLButtonElement>(null);
	/** The page of the tab open before this one was shown. */
	const last = useRef('');
	const dragged = useRef('');
	const [over, setOver] = useState<{ key: string; after: boolean } | null>(null);
	const strip = useRef<HTMLElement>(null);
	const keys = useRef<(event: KeyboardEvent) => void>(() => {});
	const visible = tabs.filter(tab => tab.key === slug || pages.has(tab.key));
	const reopen = closed.find(key => pages.has(key) && !visible.some(tab => tab.key === key));

	useEffect(() => {
		if (!slug) return;
		const before = last.current;
		if (before === slug) return;
		last.current = slug;
		const own = takeNewTab(slug);
		setTabs(old => {
			if (old.some(tab => tab.key === slug)) return old;
			const at = old.findIndex(tab => tab.key === before);
			if (!own && at >= 0 && !old[at]!.pinned) return old.map((tab, index) => index === at ? { key: slug, pinned: false } : tab);
			// Not listed yet (just opened): the tabs restored are kept.
			const keep = pages.size ? old.filter(tab => pages.has(tab.key)) : old.slice();
			if (keep.length >= limit) keep.splice(keep.findIndex(tab => !tab.pinned), 1);
			return [...keep, { key: slug, pinned: false }];
		});
	}, [slug, pages]);
	useEffect(() => {
		if (view === 'editor') current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [slug, tabs, view]);
	useEffect(() => {
		if (!tabs.length) return;
		try {
			sessionStorage.setItem(stored, JSON.stringify(tabs));
			localStorage.setItem(stored, JSON.stringify(tabs));
		} catch {
			// No room or not allowed: the tabs last as long as the page.
		}
	}, [tabs]);
	// Before the editor and the app's menu, which has ⌘W close the window.
	useEffect(() => {
		const press = (event: KeyboardEvent) => keys.current(event);
		window.addEventListener('keydown', press, true);
		return () => window.removeEventListener('keydown', press, true);
	}, []);
	keys.current = pressed;
	if (view !== 'editor') return null;

	function pressed(event: KeyboardEvent) {
		if (event.defaultPrevented || event.isComposing || event.altKey || !strip.current?.checkVisibility()) return;
		// A dialog over the page, or a terminal (Ctrl+W, Ctrl+T are its own), has the keys.
		if (strip.current.closest('[aria-hidden="true"], [inert]') || document.querySelector('dialog:modal')) return;
		const mac = /Mac/u.test(navigator.platform);
		if (!mac && event.target instanceof Element && event.target.closest('.xterm')) return;
		const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
		const at = visible.findIndex(tab => tab.key === slug);
		const step = event.code === 'Tab' ? (event.ctrlKey && !event.metaKey ? (event.shiftKey ? -1 : 1) : 0)
			: command && event.shiftKey ? (event.code === 'BracketRight' ? 1 : event.code === 'BracketLeft' ? -1 : 0) : 0;
		const digit = command && !event.shiftKey ? Number(/^Digit([1-9])$/u.exec(event.code)?.[1] ?? 0) : 0;
		const key = event.key.toLowerCase();
		let run: (() => void) | undefined;
		if (step) run = () => goTo(visible[(at + step + visible.length) % visible.length]);
		else if (digit) run = () => goTo(digit === 9 ? visible.at(-1) : visible[digit - 1]);
		else if (command && key === 't') run = event.shiftKey ? () => { if (reopen) void act.openPage(reopen, true); } : act.searchForTab;
		// The last one: the window's to close.
		else if (command && !event.shiftKey && key === 'w' && visible.length > 1 && at >= 0) run = () => void close([visible[at]!]);
		if (!run) return;
		event.preventDefault();
		event.stopPropagation();
		if (!event.repeat || step) run();
	}
	function goTo(tab: Tab | undefined) {
		if (tab && tab.key !== slug) void act.openPage(tab.key);
	}

	async function close(remove: Tab[]) {
		const keys = new Set(remove.map(tab => tab.key));
		const rest = visible.filter(tab => !keys.has(tab.key));
		if (!rest.length) return;
		if (keys.has(slug)) {
			const at = visible.findIndex(tab => tab.key === slug);
			const next = visible.slice(at + 1).find(tab => !keys.has(tab.key)) ?? rest[rest.length - 1]!;
			// An unresolved review, save failure or failed fetch must leave the current tab in place.
			if (!await act.openPage(next.key)) return;
		}
		setClosed(old => [...new Set([...keys, ...old])].slice(0, limit));
		setTabs(old => old.filter(tab => !keys.has(tab.key)));
		requestAnimationFrame(() => current.current?.focus({ preventScroll: true }));
	}
	function move(from: string, to: string, after: boolean) {
		if (from === to) return;
		setTabs(old => {
			const a = old.findIndex(tab => tab.key === from);
			const b = old.findIndex(tab => tab.key === to);
			if (a < 0 || b < 0 || old[a]!.pinned !== old[b]!.pinned) return old;
			const next = old.filter(tab => tab.key !== from);
			next.splice(next.findIndex(tab => tab.key === to) + (after ? 1 : 0), 0, old[a]!);
			return next;
		});
	}
	function menu(tab: Tab, index: number, at: HTMLElement | { x: number; y: number }) {
		const page = act.pageActions(tab.key);
		const others = visible.filter(item => item !== tab && !item.pinned);
		const left = visible.slice(0, index).filter(item => !item.pinned);
		const right = visible.slice(index + 1).filter(item => !item.pinned);
		const closing = (label: string, tabs: Tab[], more = {}) => tabs.length > 0 && { label, ...more, action: () => void close(tabs) };
		const pinning = (tab.pinned || visible.filter(item => item.pinned).length < limit - 1) && {
			label: tab.pinned ? t('取消固定标签页') : t('固定标签页'), icon: tab.pinned ? PinOff : Pin,
			action: () => setTabs(old => {
				const rest = old.filter(item => item.key !== tab.key);
				return [...rest.filter(item => item.pinned), { ...tab, pinned: !tab.pinned }, ...rest.filter(item => !item.pinned)];
			}),
		};
		showContextMenu(menuGroups(
			[pinning, reopen !== undefined && { label: t('重新打开关闭的标签页'), icon: RotateCcw, hint: shownKey('Mod-Shift-t'), action: () => void act.openPage(reopen, true) }],
			// Its page's, as in the tree.
			[page?.favorite, page?.link, tab.key !== slug && page?.beside],
			[
				closing(t('关闭标签页'), visible.length > 1 ? [tab] : [], { icon: X, hint: tab.key === slug ? shownKey('Mod-w') : undefined }),
				closing(t('关闭其他标签页'), others),
				closing(t('关闭左侧标签页'), left, { icon: ArrowLeftToLine }),
				closing(t('关闭右侧标签页'), right, { icon: ArrowRightToLine }),
			],
		), at);
	}

	return (
		<nav ref={strip} className="page-strip" aria-label={t('已打开的页面')}>
			<motion.div className="strip-items" layoutScroll>
				{visible.map((tab, index) => {
					const active = tab.key === slug;
					const page = active ? { title, icon } : pages.get(tab.key);
					const name = page?.title || t('无标题');
					return <motion.div key={tab.key} layout="position" transition={SETTLE} className="strip-item" data-active={active || undefined} data-pinned={tab.pinned || undefined} data-drop={over?.key === tab.key ? (over.after ? 'after' : 'before') : undefined}
						onContextMenu={event => { event.preventDefault(); menu(tab, index, { x: event.clientX, y: event.clientY }); }}
						onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
						onAuxClick={event => { if (event.button === 1) void close([tab]); }}
						onDragOver={event => {
							if (!dragged.current || !visible.some(item => item.key === dragged.current && item.pinned === tab.pinned)) return;
							event.preventDefault();
							const box = event.currentTarget.getBoundingClientRect();
							const after = event.clientX > box.left + box.width / 2;
							setOver(old => old?.key === tab.key && old.after === after ? old : { key: tab.key, after });
						}}
						onDragLeave={() => setOver(null)}
						onDrop={event => {
							if (!dragged.current) return;
							event.preventDefault();
							const from = dragged.current;
							const box = event.currentTarget.getBoundingClientRect();
							move(from, tab.key, event.clientX > box.left + box.width / 2);
							setOver(null);
							// The tab dragged is the one gone to, as in Notion.
							goTo(visible.find(item => item.key === from));
						}}>
						<button type="button" ref={active ? current : null} className="strip-page" title={name} aria-label={tab.pinned ? name + ' ' + t('已固定') : undefined} aria-current={active ? 'page' : undefined}
							draggable onDragStart={event => {
								dragged.current = tab.key;
								event.dataTransfer.effectAllowed = 'move';
								event.dataTransfer.setData(flavor, tab.key);
							}}
							onDragEnd={() => { dragged.current = ''; setOver(null); }}
							onClick={() => { if (!active) void act.openPage(tab.key); }}
							onKeyDown={event => {
								if (event.key === 'ArrowDown' || (event.key === 'F10' && event.shiftKey)) {
									event.preventDefault();
									menu(tab, index, event.currentTarget);
								} else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
									event.preventDefault();
									const at = index + (event.key === 'ArrowLeft' ? -1 : 1);
									if (event.shiftKey && visible[at]) move(tab.key, visible[at]!.key, at > index);
									else event.currentTarget.closest('.strip-items')?.querySelectorAll<HTMLButtonElement>('.strip-page')[at]?.focus();
								}
							}}>
							<span className="strip-icon" aria-hidden><PathIcon icon={page?.icon} database={pages.get(tab.key)?.type === 'database'} /></span>
							<span className="strip-name">{name}</span>
						</button>
						{visible.length > 1 && !tab.pinned && <button type="button" className="strip-close" data-tip={t('关闭标签页')} data-tip-keys={active ? shownKey('Mod-w') : undefined} aria-label={t('关闭标签页') + ' ' + name}
							onClick={() => void close([tab])}><X aria-hidden /></button>}
					</motion.div>;
				})}
			</motion.div>
			<button type="button" className="strip-add" data-tip={t('在新标签页打开页面')} data-tip-keys={shownKey('Mod-t')} aria-label={t('在新标签页打开页面')} onClick={act.searchForTab}><Plus aria-hidden /></button>
		</nav>
	);
}
