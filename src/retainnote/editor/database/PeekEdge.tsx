import { useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { MotionStyle } from 'motion/react';

import { t } from '@blog/i18n/index.mjs';
import { forget, keep, kept } from '../../common/kept';

const KEY = 'retainnote.database-peek-width';
/** The least it is dragged to (database.css has it never narrower either). */
const LEAST = 564;
/** An arrow key moves the edge this far, with Shift four times as far. */
const STEP = 24;

/** Within the window: at most two thirds of it, or all of it where there is no room for that. */
const within = (width: number) => Math.round(Math.max(LEAST, Math.min(width, window.innerWidth > 2 * LEAST ? (window.innerWidth * 2) / 3 : window.innerWidth)));

/** The side peek's width as dragged, kept in this browser; null: as wide as the CSS has it. */
export function usePeekWidth() {
	const [width, setWidth] = useState<number | null>(() => kept<number | null>(KEY, null, (value) => typeof value === 'number' && value >= LEAST));
	return {
		style: width === null ? undefined : ({ '--db-peek-width': `${within(width)}px` } as MotionStyle),
		show: (next: number) => setWidth(within(next)),
		keep: (next: number | null) => {
			setWidth(next === null ? null : within(next));
			if (next === null) forget(KEY);
			else keep(KEY, within(next));
		},
	};
}

/** The side peek's left edge: dragged, or ← → on it, wider or narrower; pressed twice, back as at first. */
export function PeekEdge({ width }: { width: ReturnType<typeof usePeekWidth> }) {
	const now = (edge: HTMLElement) => edge.parentElement!.getBoundingClientRect().width;
	const start = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const edge = event.currentTarget;
		edge.setPointerCapture(event.pointerId);
		const from = event.clientX;
		const before = now(edge);
		let next: number | null = null;
		const move = (moved: PointerEvent) => {
			next = before + from - moved.clientX;
			width.show(next);
		};
		const end = () => {
			edge.removeEventListener('pointermove', move);
			edge.removeEventListener('pointerup', end);
			edge.removeEventListener('pointercancel', end);
			if (next !== null) width.keep(next);
		};
		edge.addEventListener('pointermove', move);
		edge.addEventListener('pointerup', end);
		edge.addEventListener('pointercancel', end);
	};
	const step = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		width.keep(now(event.currentTarget) + (event.key === 'ArrowLeft' ? 1 : -1) * STEP * (event.shiftKey ? 4 : 1));
	};
	return (
		<div
			className="db-peek-edge"
			role="separator"
			aria-orientation="vertical"
			aria-label={t('调整面板宽度')}
			title={t('拖动调整宽度，双击恢复')}
			tabIndex={0}
			data-database-peek-edge
			onPointerDown={start}
			onDoubleClick={() => width.keep(null)}
			onKeyDown={step}
		/>
	);
}
