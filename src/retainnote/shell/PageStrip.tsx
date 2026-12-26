import { useEffect, useRef, useState } from 'react';
import { Pin, PinOff, Plus, RotateCcw, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { showContextMenu, type MenuItem } from '../common/context-menu';
import { takeNewTab } from './new-tab';
import { useActions, useShell } from './shell-state';

type Tab = { key: string; pinned: boolean };
const limit = 24;
const flavor = 'application/x-retainnote-strip';

/**
 * The tabs of this window, as Notion's: a page opened takes the place of the one in the tab open, unless it has a tab
 * already (gone to), was asked for in its own (new-tab.ts), or the tab open is pinned. The live editor and its
 * navigation history stay independent of the strip.
 */
export function PageStrip() {
	const { slug, title, icon, view, pageIndex: pages } = useShell();
	const act = useActions();
	const [tabs, setTabs] = useState<Tab[]>([]);
	const [closed, setClosed] = useState<string[]>([]);
	const current = useRef<HTMLButtonElement>(null);
	/** The page of the tab open before this one was shown. */
	const last = useRef('');
	const dragged = useRef('');
	const [over, setOver] = useState('');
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
			const keep = old.filter(tab => pages.has(tab.key));
			if (keep.length >= limit) keep.splice(keep.findIndex(tab => !tab.pinned), 1);
			return [...keep, { key: slug, pinned: false }];
		});
	}, [slug, pages]);
	useEffect(() => {
		if (view === 'editor') current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [slug, tabs, view]);
	if (view !== 'editor') return null;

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
	function move(from: string, to: string) {
		if (from === to) return;
		setTabs(old => {
			const a = old.findIndex(tab => tab.key === from);
			const b = old.findIndex(tab => tab.key === to);
			if (a < 0 || b < 0 || old[a]!.pinned !== old[b]!.pinned) return old;
			const next = old.slice();
			next.splice(b, 0, ...next.splice(a, 1));
			return next;
		});
	}
	function menu(tab: Tab, index: number, at: HTMLElement | { x: number; y: number }) {
		const items: MenuItem[] = [];
		if (tab.pinned || visible.filter(item => item.pinned).length < limit - 1) {
			items.push({
				label: tab.pinned ? t('取消固定标签页') : t('固定标签页'), icon: tab.pinned ? PinOff : Pin,
				action: () => setTabs(old => {
					const rest = old.filter(item => item.key !== tab.key);
					return [...rest.filter(item => item.pinned), { ...tab, pinned: !tab.pinned }, ...rest.filter(item => !item.pinned)];
				}),
			});
		}
		if (visible.length > 1) items.push({ label: t('关闭标签页'), icon: X, action: () => void close([tab]) });
		const others = visible.filter(item => item !== tab && !item.pinned);
		if (others.length) items.push({ label: t('关闭其他标签页'), action: () => void close(others) });
		const right = visible.slice(index + 1).filter(item => !item.pinned);
		if (right.length) items.push({ label: t('关闭右侧标签页'), action: () => void close(right) });
		if (reopen) items.push({ label: t('重新打开关闭的标签页'), icon: RotateCcw, action: () => void act.openPage(reopen, true) });
		showContextMenu(items, at);
	}

	return (
		<nav className="page-strip" aria-label={t('已打开的页面')}>
			<div className="strip-items">
				{visible.map((tab, index) => {
					const active = tab.key === slug;
					const page = active ? { title, icon } : pages.get(tab.key);
					const name = page?.title || t('无标题');
					return <div key={tab.key} className="strip-item" data-active={active || undefined} data-pinned={tab.pinned || undefined} data-drop={over === tab.key || undefined}
						onContextMenu={event => { event.preventDefault(); menu(tab, index, { x: event.clientX, y: event.clientY }); }}
						onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
						onAuxClick={event => { if (event.button === 1) void close([tab]); }}
						onDragOver={event => {
							if (!dragged.current || !visible.some(item => item.key === dragged.current && item.pinned === tab.pinned)) return;
							event.preventDefault();
							setOver(tab.key);
						}}
						onDragLeave={() => setOver('')}
						onDrop={event => {
							if (!dragged.current) return;
							event.preventDefault();
							move(dragged.current, tab.key);
							setOver('');
						}}>
						<button type="button" ref={active ? current : null} className="strip-page" title={name} aria-current={active ? 'page' : undefined}
							draggable onDragStart={event => {
								dragged.current = tab.key;
								event.dataTransfer.effectAllowed = 'move';
								event.dataTransfer.setData(flavor, tab.key);
							}}
							onDragEnd={() => { dragged.current = ''; setOver(''); }}
							onClick={() => { if (!active) void act.openPage(tab.key); }}
							onKeyDown={event => {
								if (event.key === 'ArrowDown' || (event.key === 'F10' && event.shiftKey)) {
									event.preventDefault();
									menu(tab, index, event.currentTarget);
								} else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
									event.preventDefault();
									const at = index + (event.key === 'ArrowLeft' ? -1 : 1);
									if (event.shiftKey && visible[at]) move(tab.key, visible[at]!.key);
									else event.currentTarget.closest('.strip-items')?.querySelectorAll<HTMLButtonElement>('.strip-page')[at]?.focus();
								}
							}}>
							{tab.pinned ? <Pin aria-label={t('已固定')} /> : page?.icon && <span aria-hidden>{page.icon}</span>}
							<span className="truncate">{name}</span>
						</button>
						{visible.length > 1 && !tab.pinned && <button type="button" className="strip-close" title={t('关闭标签页')} aria-label={t('关闭标签页') + ' ' + name}
							onClick={() => void close([tab])}><X aria-hidden /></button>}
					</div>;
				})}
			</div>
			<button type="button" className="strip-add" title={t('在新标签页打开页面')} aria-label={t('在新标签页打开页面')} onClick={act.searchForTab}><Plus aria-hidden /></button>
		</nav>
	);
}
