import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { useStore } from '../../common/store';
import { composerSize, draggedHeight, fixedHeight, MAX_HEIGHT_SHARE, setComposerExpanded, setComposerHeight, steppedHeight, type HeightBounds } from './composer-size';

type Measure = HeightBounds & { height: number };

/** The input's height now, its height at rest (empty) and the most it may take, read from the box the grip is on. */
function measure(grip: HTMLElement | null): Measure | null {
	const editor = grip?.parentElement?.querySelector<HTMLElement>('.ai-input-editor');
	if (!editor) return null;
	const text = editor.querySelector<HTMLElement>('.ProseMirror');
	const style = text ? getComputedStyle(text) : null;
	const least = style ? (parseFloat(style.minHeight) || 0) + (style.boxSizing === 'border-box' ? 0 : (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)) : 48;
	return { height: editor.getBoundingClientRect().height, least, most: Math.max(least, Math.floor(window.innerHeight * MAX_HEIGHT_SHARE)) };
}

/**
 * The grip on the input box's top edge: dragged up or down, the input's height (kept in this browser); ↑ ↓ a step;
 * Home or a double-click, automatic again. Dragged while 展开 is on: from the height it has then, 展开 off.
 */
// From Kettu: src/renderer/src/features/session/composer/resize-grip.tsx (adapted).
export function ComposerGrip() {
	const grip = useRef<HTMLDivElement>(null);
	// Where a drag started: the pointer's height and the input's, with the bounds measured then.
	const drag = useRef<{ y: number; start: Measure; moved: boolean } | null>(null);
	const [dragging, setDragging] = useState(false);
	const { height } = useStore(composerSize);
	// A height kept at the resting height, or under it (the text made larger since), is automatic.
	useEffect(() => {
		if (height === null) return;
		const measured = measure(grip.current);
		if (measured && height <= measured.least) setComposerHeight(null);
	}, [height]);
	const reset = () => {
		setComposerHeight(null);
		setComposerExpanded(false);
	};
	const down = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		const start = measure(grip.current);
		if (!start) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { y: event.clientY, start, moved: false };
		setDragging(true);
	};
	const move = (event: PointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (!current) return;
		const up = current.y - event.clientY;
		const next = current.moved ? fixedHeight(current.start.height + up, current.start) : draggedHeight(current.start, up);
		if (next === undefined) return;
		if (!current.moved) setComposerExpanded(false);
		current.moved = true;
		setComposerHeight(next);
	};
	const up = () => {
		drag.current = null;
		setDragging(false);
	};
	const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const from = measure(grip.current);
		if (!from) return;
		const next = steppedHeight(from, event.key, event.shiftKey);
		if (next === undefined) return;
		event.preventDefault();
		if (next === null) return reset();
		setComposerExpanded(false);
		setComposerHeight(next);
	};
	return (
		<div
			ref={grip}
			role="separator"
			aria-orientation="horizontal"
			aria-label={t('拖动改输入框的高度')}
			// Only a height the author set has a value; an automatic one follows the text.
			aria-valuenow={height ?? undefined}
			title={t('拖动改高度，双击恢复')}
			tabIndex={0}
			className="ai-composer-grip"
			data-dragging={dragging || undefined}
			onPointerDown={down}
			onPointerMove={move}
			onPointerUp={up}
			onPointerCancel={up}
			onDoubleClick={reset}
			onKeyDown={keyDown}
		/>
	);
}
