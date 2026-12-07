import { useEffect, useRef, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { OFFICE_PREVIEW_LIMIT, type DocumentFailure } from '@blog/office/bytes.ts';
import { officeBytes } from '@blog/office/render.ts';
import { drawWord } from '@blog/office/word.ts';

/**
 * A Word document in the AI panel's file view: its pages one under another (@blog/office/word.ts draws them into a shadow
 * root), fitted to the view's width, never enlarged; ⌘ or Ctrl with the wheel (a pinch) zooms, the point under the
 * view's middle kept there.
 */

// From Kettu: src/renderer/src/features/files/word-viewer.tsx (AGPL-3.0, THIRD_PARTY_NOTICES.md): its fit and zoom;
// its zoom buttons in the header left out.

/** The room a fitted page leaves on each side. */
const FIT_MARGIN = 24;
/** A zoom that ends this close to the fit snaps back to it. */
const SNAP = 0.05;
/** A wheel or pinch of this many pixels doubles the zoom by `e`. */
const WHEEL_ZOOM = 0.01;
const MAX_ZOOM = 4;

/** Where each document was left, at a zoom of 1. */
const positions = new Map<string, { top: number; left: number }>();

export function WordView({ url, name, onFailed }: { url: string; name: string; onFailed(reason: DocumentFailure, message?: string): void }) {
	const scroll = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
	const [ready, setReady] = useState(false);
	const failed = useRef(onFailed);
	failed.current = onFailed;

	useEffect(() => {
		const container = scroll.current;
		const element = host.current;
		if (!container || !element) return;
		let disposed = false;
		let teardown = () => {};
		setReady(false);
		const start = async () => {
			let bytes: Uint8Array;
			try {
				bytes = new Uint8Array(await officeBytes(url));
			} catch (error) {
				if (!disposed) failed.current('unreadable', error instanceof Error ? error.message : undefined);
				return;
			}
			if (disposed) return;
			if (bytes.length > OFFICE_PREVIEW_LIMIT) return failed.current('unreadable');
			const drawn = await drawWord(bytes, element);
			if (disposed) return drawn.stop();
			const natural = drawn.widest + 2 * FIT_MARGIN;
			let fit = 1;
			let zoom = 1;
			let atFit = true;
			const widthFit = () => Math.max(0.1, Math.min(1, container.clientWidth / natural));
			// The point at the view's middle stays there while the zoom changes.
			const apply = (next: number) => {
				const x = (container.scrollLeft + container.clientWidth / 2) / zoom;
				const y = (container.scrollTop + container.clientHeight / 2) / zoom;
				zoom = next;
				element.style.zoom = String(next);
				container.scrollLeft = x * zoom - container.clientWidth / 2;
				container.scrollTop = y * zoom - container.clientHeight / 2;
			};
			const zoomTo = (target: number) => {
				const z = Math.min(MAX_ZOOM, Math.max(fit, target));
				atFit = z / fit - 1 < SNAP;
				apply(atFit ? fit : z);
			};
			fit = widthFit();
			zoom = fit;
			element.style.zoom = String(fit);
			const saved = positions.get(url);
			container.scrollTop = saved ? saved.top * zoom : 0;
			container.scrollLeft = saved ? saved.left * zoom : 0;
			setReady(true);

			const resized = new ResizeObserver(() => {
				fit = widthFit();
				if (atFit || zoom < fit) zoomTo(fit);
			});
			resized.observe(container);
			const onScroll = () => positions.set(url, { top: container.scrollTop / zoom, left: container.scrollLeft / zoom });
			container.addEventListener('scroll', onScroll, { passive: true });
			const onWheel = (event: WheelEvent) => {
				if (!event.ctrlKey && !event.metaKey) return;
				event.preventDefault();
				zoomTo(zoom * Math.exp(-event.deltaY * WHEEL_ZOOM));
			};
			container.addEventListener('wheel', onWheel, { passive: false });
			teardown = () => {
				resized.disconnect();
				container.removeEventListener('scroll', onScroll);
				container.removeEventListener('wheel', onWheel);
				element.style.zoom = '';
				drawn.stop();
			};
		};
		start().catch((reason: unknown) => {
			if (!disposed) failed.current(reason === 'encrypted' || reason === 'invalid' ? reason : 'invalid');
		});
		return () => {
			disposed = true;
			teardown();
		};
	}, [url]);

	return (
		<div className="ai-word">
			<div ref={scroll} tabIndex={0} role="group" aria-label={name} className="ai-word-scroll">
				<div ref={host} className="ai-word-host" />
			</div>
			{!ready && <p className="ai-file-note ai-word-wait">{t('正在读…')}</p>}
		</div>
	);
}
