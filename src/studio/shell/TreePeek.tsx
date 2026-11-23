import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { locale, t } from '@blog/i18n/index.mjs';
import { uiLayer } from '@studio/lib/utils';
import { timeAgo } from '../common/time-ago';
import { useActions, type PagePeekInfo } from './shell-state';

/**
 * A page of the left column pointed at for a while: a small card of it beside the row (the pages above it, its title,
 * its 简介, when it was edited), after ArcMD's hover preview (preview.go; MIT, Copyright (c) 2026 ArcMD contributors):
 * after 450ms, 240px wide, round 10, fading in from a little smaller (90ms) and out (80ms). Not while a button is held
 * (a page dragged), nor for the pointer only passing over the rows.
 */
const SHOW_AFTER = 450;
const WIDTH = 240;

export function TreePeek({ root }: { root: () => HTMLElement | null }) {
	const act = useActions();
	const [shown, setShown] = useState<{ page: PagePeekInfo; top: number; left: number } | null>(null);
	const [leaving, setLeaving] = useState(false);
	const timer = useRef(0);
	const pointed = useRef<string | null>(null);

	useEffect(() => {
		const list = root();
		if (!list) return;
		const rowOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('.page-item') : null);
		const hide = () => {
			window.clearTimeout(timer.current);
			pointed.current = null;
			setLeaving(true);
			timer.current = window.setTimeout(() => {
				setShown(null);
				setLeaving(false);
			}, 80);
		};
		const over = (event: PointerEvent) => {
			const item = rowOf(event.target);
			const slug = item?.dataset.slug ?? null;
			if (event.pointerType !== 'mouse' || event.buttons) return;
			if (slug === pointed.current) return;
			if (!item || !slug) return hide();
			pointed.current = slug;
			window.clearTimeout(timer.current);
			timer.current = window.setTimeout(() => {
				const page = act.pagePeek(slug);
				const row = item.querySelector<HTMLElement>('.page-row') ?? item;
				if (!page || !row.isConnected) return;
				const box = row.getBoundingClientRect();
				const bounds = list.closest<HTMLElement>('.article-sidebar')?.getBoundingClientRect() ?? box;
				setLeaving(false);
				setShown({ page, top: Math.max(8, Math.min(box.top - 6, window.innerHeight - 180)), left: Math.min(bounds.right + 6, window.innerWidth - WIDTH - 8) });
			}, shown ? 120 : SHOW_AFTER);
		};
		const away = (event: PointerEvent) => {
			if (!rowOf(event.relatedTarget) || !list.contains(event.relatedTarget as Node)) hide();
		};
		const gone = () => {
			window.clearTimeout(timer.current);
			pointed.current = null;
			setShown(null);
		};
		list.addEventListener('pointerover', over);
		list.addEventListener('pointerout', away);
		list.addEventListener('pointerdown', gone);
		list.addEventListener('dragstart', gone);
		window.addEventListener('blur', gone);
		return () => {
			window.clearTimeout(timer.current);
			list.removeEventListener('pointerover', over);
			list.removeEventListener('pointerout', away);
			list.removeEventListener('pointerdown', gone);
			list.removeEventListener('dragstart', gone);
			window.removeEventListener('blur', gone);
		};
	}, [act, root, shown]);

	const layer = uiLayer();
	if (!shown || !layer) return null;
	const { page } = shown;
	return createPortal(
		<div className="tree-peek page-peek" data-leaving={leaving || undefined} role="tooltip" style={{ top: shown.top, left: shown.left, width: WIDTH }}>
			{page.above.length > 0 && <div className="page-peek-path">{page.above.join(' / ')}</div>}
			<div className="flex min-w-0 items-center gap-1.5">
				{page.icon && <span className="text-[15px] leading-none">{page.icon}</span>}
				<span className="page-peek-title min-w-0 truncate">{page.title}</span>
			</div>
			{page.description && <div className="page-peek-description">{page.description}</div>}
			<div className="page-peek-facts">
				{[page.modified ? t('编辑于{time}', { time: timeAgo(page.modified) }) : '', page.children ? t('{count} 个子页面', { count: page.children }) : '', page.draft ? t('草稿') : ''].filter(Boolean).join(' · ') ||
					(page.modified ? new Date(page.modified).toLocaleDateString(locale()) : '')}
			</div>
		</div>,
		layer,
	);
}
