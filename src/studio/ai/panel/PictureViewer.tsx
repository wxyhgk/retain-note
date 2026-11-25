import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@studio/ui/dialog';
import { anchoredScroll, clampZoom, stepIn, wheelZoom, ZOOM_STEP, type Gallery } from './picture-gallery';

/** The room the picture is fitted in: the window's, less the bar and the arrows. */
function roomFor(): { width: number; height: number } {
	return { width: window.innerWidth * 0.92 - (window.innerWidth >= 640 ? 96 : 0), height: window.innerHeight - 120 };
}

/**
 * A picture of the conversation large (after t3code's ZoomableImage and its gallery, MIT, THIRD_PARTY_NOTICES.md):
 * fitted to the window; a trackpad's pinch (or ⌘ and the wheel) zooms where the pointer is, + − 0 too; zoomed, dragged
 * (or scrolled) about; a double-click zooms in there, or back to fitted. ← → the other pictures of its answer (or of
 * what holds it), Esc or a click beside it to close.
 */
export function PictureViewer({ gallery: given, onClose }: { gallery: Gallery; onClose(): void }) {
	const [gallery, setGallery] = useState(given);
	const picture = gallery.pictures[gallery.index]!;
	const many = gallery.pictures.length > 1;
	const viewport = useRef<HTMLDivElement>(null);
	const [natural, setNatural] = useState({ width: 0, height: 0 });
	const [room, setRoom] = useState(roomFor);
	const [zoom, setZoom] = useState(1);
	const drag = useRef<{ pointer: number; x: number; y: number; left: number; top: number } | null>(null);
	const [dragging, setDragging] = useState(false);
	const zoomNow = useRef(zoom);
	zoomNow.current = zoom;

	useEffect(() => {
		const resized = () => {
			setRoom(roomFor());
			setZoom(1);
		};
		window.addEventListener('resize', resized);
		return () => window.removeEventListener('resize', resized);
	}, []);
	// Another picture: fitted, its size not known till it loads.
	useLayoutEffect(() => {
		setZoom(1);
		setNatural({ width: 0, height: 0 });
	}, [gallery.index]);

	// A vector picture scales without loss (and says a small size of its own): fitted, not kept at it.
	const vector = /\.svg(?:$|[?#])/iu.test(picture.src) || picture.src.startsWith('data:image/svg');
	const fit = Math.min(vector ? Infinity : 1, room.width / (natural.width || 1), room.height / (natural.height || 1));
	const width = natural.width * fit * zoom;
	const height = natural.height * fit * zoom;

	/** Zoomed to `next`, the point `at` (else the middle) kept where it is. */
	function zoomTo(next: number, at?: { x: number; y: number }): void {
		const box = viewport.current;
		const now = zoomNow.current;
		const to = clampZoom(next);
		if (!box || to === now) return;
		const bounds = box.getBoundingClientRect();
		const x = at ? at.x - bounds.left : box.clientWidth / 2;
		const y = at ? at.y - bounds.top : box.clientHeight / 2;
		const left = box.scrollLeft;
		const top = box.scrollTop;
		// The new size laid out first, for the scroll to keep the point.
		flushSync(() => setZoom(to));
		const moved = box.getBoundingClientRect();
		box.scrollLeft = anchoredScroll(left, x, now, to) - (moved.left - bounds.left);
		box.scrollTop = anchoredScroll(top, y, now, to) - (moved.top - bounds.top);
	}

	// A pinch (a wheel with Ctrl, as the trackpad sends it) or ⌘ and the wheel: zoomed, not the page (React's wheel
	// listener cannot keep the browser from zooming the page).
	useEffect(() => {
		const box = viewport.current;
		if (!box) return;
		const wheel = (event: WheelEvent) => {
			if (!(event.ctrlKey || event.metaKey) || event.deltaY === 0) return;
			event.preventDefault();
			zoomTo(wheelZoom(zoomNow.current, event.deltaY, event.deltaMode, box.clientHeight), { x: event.clientX, y: event.clientY });
		};
		box.addEventListener('wheel', wheel, { passive: false });
		return () => box.removeEventListener('wheel', wheel);
	}, [gallery.index]);

	const go = (by: number) => many && setGallery((now) => ({ ...now, index: stepIn(now, by) }));

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				showCloseButton={false}
				className="ai-picture-viewer"
				onKeyDown={(event) => {
					if (event.metaKey || event.ctrlKey || event.altKey) return;
					const box = viewport.current;
					// Zoomed, the arrows move about in it (← → the next picture once it can go no further that way).
					if (zoom > 1 && box && event.key.startsWith('Arrow')) {
						const across = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
						const room = across ? box.scrollWidth - box.clientWidth : box.scrollHeight - box.clientHeight;
						if (room > 0) {
							event.preventDefault();
							if (event.key === 'ArrowLeft') box.scrollLeft -= 40;
							else if (event.key === 'ArrowRight') box.scrollLeft += 40;
							else if (event.key === 'ArrowUp') box.scrollTop -= 40;
							else box.scrollTop += 40;
							return;
						}
					}
					if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
						event.preventDefault();
						go(event.key === 'ArrowLeft' ? -1 : 1);
					} else if (event.key === '+' || event.key === '=') {
						event.preventDefault();
						zoomTo(zoom * ZOOM_STEP);
					} else if (event.key === '-') {
						event.preventDefault();
						zoomTo(zoom / ZOOM_STEP);
					} else if (event.key === '0') {
						event.preventDefault();
						zoomTo(1);
					}
				}}
				// A click beside the picture closes it.
				onClick={(event) => {
					if (event.target === event.currentTarget || (event.target as Element).classList.contains('ai-picture-stage')) onClose();
				}}
			>
				<DialogTitle className="sr-only">{picture.alt || t('图片')}</DialogTitle>
				<DialogDescription className="sr-only">{t('双指或 ⌘ 加滚轮缩放，拖动移动，双击放大或回到合适大小；← → 看这一处的其他图片')}</DialogDescription>
				<div className="ai-picture-stage">
					<div
						ref={viewport}
						className="ai-picture-frame"
						tabIndex={0}
						role="region"
						aria-label={picture.alt || t('图片')}
						// As large as the picture, at most the room: zoomed past it, scrolled in.
						style={{ width: width || undefined, height: height || undefined, maxWidth: room.width, maxHeight: room.height, cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in' }}
						onDoubleClick={(event) => zoomTo(zoom > 1 ? 1 : 2, { x: event.clientX, y: event.clientY })}
						onPointerDown={(event) => {
							if (event.pointerType !== 'mouse' || event.button !== 0 || zoom <= 1) return;
							const box = event.currentTarget;
							drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop };
							box.setPointerCapture(event.pointerId);
							setDragging(true);
						}}
						onPointerMove={(event) => {
							const now = drag.current;
							if (!now || now.pointer !== event.pointerId) return;
							event.currentTarget.scrollLeft = now.left - (event.clientX - now.x);
							event.currentTarget.scrollTop = now.top - (event.clientY - now.y);
						}}
						onPointerUp={(event) => {
							if (drag.current?.pointer !== event.pointerId) return;
							if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
							drag.current = null;
							setDragging(false);
						}}
						onLostPointerCapture={() => {
							drag.current = null;
							setDragging(false);
						}}
					>
						<img
							key={picture.src}
							src={picture.src}
							alt={picture.alt}
							draggable={false}
							style={natural.width ? { width, height } : { maxWidth: room.width, maxHeight: room.height }}
							onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
						/>
					</div>
				</div>
				{many && (
					<>
						<button type="button" className="ai-picture-step is-before" aria-label={t('上一张（←）')} title={t('上一张（←）')} onClick={() => go(-1)}>
							<ChevronLeft aria-hidden />
						</button>
						<button type="button" className="ai-picture-step is-after" aria-label={t('下一张（→）')} title={t('下一张（→）')} onClick={() => go(1)}>
							<ChevronRight aria-hidden />
						</button>
					</>
				)}
				<div className="ai-picture-bar">
					{many && <span className="ai-picture-count">{`${gallery.index + 1} / ${gallery.pictures.length}`}</span>}
					<span className="ai-picture-zoom" aria-live="polite">{`${Math.round(zoom * 100)}%`}</span>
					<button type="button" className="ai-picture-close" aria-label={t('关闭（Esc）')} title={t('关闭（Esc）')} onClick={onClose}>
						<X aria-hidden />
					</button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
