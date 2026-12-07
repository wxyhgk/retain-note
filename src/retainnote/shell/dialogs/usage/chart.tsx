// From Kettu: src/renderer/src/features/usage/chart.tsx (adapted)
//
// The tooltip of 用量's charts, over the point under the pointer, and its rows. Kettu anchors Base UI's tooltip to the
// point; Radix's tooltip has no such anchor, so this is a box of its own, fixed over the point in the layer the dialogs
// pop up in (ui-layer, where Tailwind's classes apply), never taking the pointer, kept inside the window.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { uiLayer } from '@retainnote/lib/utils';

/** The tooltip over `at` (a point or a cell, in the window's terms), above it, or below it when there is no room above. */
export function ChartTip({ at, children }: { at: DOMRect | null; children: ReactNode }) {
	const box = useRef<HTMLDivElement>(null);
	const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
	useLayoutEffect(() => {
		const element = box.current;
		if (!at || !element) return setPlace(null);
		const width = element.offsetWidth;
		const height = element.offsetHeight;
		const left = Math.min(Math.max(8, at.left + at.width / 2 - width / 2), window.innerWidth - width - 8);
		const above = at.top - height - 6;
		setPlace({ left, top: above >= 8 ? above : at.bottom + 6 });
	}, [at, children]);
	const layer = uiLayer();
	if (!at || !layer) return null;
	return createPortal(
		<div
			ref={box}
			role="presentation"
			className="rn-usage-tip pointer-events-none fixed z-[70] grid max-w-72 gap-0.5 rounded-sm bg-foreground px-2 py-1.5 text-(length:--retainnote-fs-caption) leading-[18px] text-background dark:bg-popover dark:text-foreground dark:shadow-(--retainnote-shadow-pop)"
			style={{ left: place?.left ?? -9999, top: place?.top ?? -9999 }}
		>
			{children}
		</div>,
		layer,
	);
}

/** A row of a chart's tooltip: a swatch, a name and its amount. */
export function TipRow({ color, label, value, strong = false }: { color?: string; label: ReactNode; value: ReactNode; strong?: boolean }) {
	return (
		<span className="flex min-w-0 items-center gap-1.5" data-strong={strong || undefined}>
			{color && <i aria-hidden className="size-2 flex-none rounded-[2px]" style={{ background: color }} />}
			<span className={strong ? 'min-w-0 flex-1 truncate font-medium' : 'min-w-0 flex-1 truncate opacity-80'}>{label}</span>
			<b className="ml-3 font-medium tabular-nums">{value}</b>
		</span>
	);
}

/** The title of a tooltip: the period or the day it is of. */
export function TipTitle({ children }: { children: ReactNode }) {
	return <span className="font-medium">{children}</span>;
}
