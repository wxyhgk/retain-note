import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { useStore } from '../../common/store';
import { applyColumnWidth, columnWidth, draggedWidth, MIN_WIDTH, setColumnWidth, steppedWidth } from './column-width';

type Size = {
	/** The column's width now. */
	width: number;
	/** The most it can take: all the room there is. */
	room: number;
};

/**
 * AI 问答's column (the conversation and the input under it, at a reading width in the middle): an edge on each side,
 * dragged, the column wider or narrower, the other edge going as far the other way (it stays in the middle). A
 * double-click or Home, the reading width again; kept in this browser.
 */
// From Kettu: src/renderer/src/features/session/thread-width-grips.tsx (adapted).
export function ColumnGrips({ pane }: { pane: HTMLElement }) {
	const { width } = useStore(columnWidth);
	useEffect(() => applyColumnWidth(pane, width), [pane, width]);
	const outer = useRef<HTMLDivElement>(null);
	const box = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState<Size | null>(null);
	// The pane's padding (a file looked at beside the conversation: FileView.tsx) and the conversation's scrollbar,
	// where there is one, left out: the box lies where the column does.
	const [inset, setInset] = useState({ left: 0, right: 0 });
	useLayoutEffect(() => {
		const room = outer.current;
		const column = box.current;
		if (!room || !column) return;
		const measure = () => {
			const scroller = pane.querySelector<HTMLElement>('.ai-transcript');
			const style = getComputedStyle(pane);
			const left = parseFloat(style.paddingLeft) || 0;
			const right = (parseFloat(style.paddingRight) || 0) + (scroller ? Math.max(0, scroller.offsetWidth - scroller.clientWidth) : 0);
			setInset((now) => (now.left === left && now.right === right ? now : { left, right }));
			const next = { width: Math.round(column.clientWidth), room: Math.round(room.clientWidth) };
			setSize((now) => (now && now.width === next.width && now.room === next.room ? now : next));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(pane);
		observer.observe(room);
		observer.observe(column);
		return () => observer.disconnect();
	}, [pane]);
	// The size as it is now, at a press (what was measured last may be a frame behind a change just made).
	const read = (): Size | null => (outer.current && box.current ? { width: Math.round(box.current.clientWidth), room: Math.round(outer.current.clientWidth) } : null);
	return (
		<div ref={outer} className="ai-column-grips" style={{ left: inset.left, right: inset.right }} aria-hidden={size && size.room > MIN_WIDTH ? undefined : true}>
			<div ref={box} className="ai-column-box">
				{size && size.room > MIN_WIDTH && (
					<>
						<WidthGrip side="left" size={size} read={read} />
						<WidthGrip side="right" size={size} read={read} />
					</>
				)}
			</div>
		</div>
	);
}

function WidthGrip({ side, size, read }: { side: 'left' | 'right'; size: Size; read(): Size | null }) {
	// Where a drag started: the pointer's x and the size then.
	const drag = useRef<{ x: number; from: Size } | null>(null);
	const [dragging, setDragging] = useState(false);
	const down = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { x: event.clientX, from: read() ?? size };
		setDragging(true);
	};
	const move = (event: PointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (current) setColumnWidth(draggedWidth(current.from.width, current.from.room, side, event.clientX - current.x));
	};
	const up = () => {
		drag.current = null;
		setDragging(false);
	};
	const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const now = read() ?? size;
		const next = steppedWidth(now.width, now.room, side, event.key, event.shiftKey);
		if (next === undefined) return;
		event.preventDefault();
		setColumnWidth(next);
	};
	return (
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label={side === 'left' ? t('拖动改对话的宽度（左边）') : t('拖动改对话的宽度（右边）')}
			title={t('拖动改宽窄，双击恢复')}
			aria-valuenow={size.width}
			aria-valuemin={Math.min(MIN_WIDTH, size.room)}
			aria-valuemax={size.room}
			tabIndex={0}
			className="ai-column-grip"
			data-side={side}
			data-dragging={dragging || undefined}
			onPointerDown={down}
			onPointerMove={move}
			onPointerUp={up}
			onPointerCancel={up}
			onDoubleClick={() => setColumnWidth(null)}
			onKeyDown={keyDown}
		/>
	);
}
