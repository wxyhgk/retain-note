import { useState } from 'react';
import Lightbox from 'yet-another-react-lightbox';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/counter.css';

import { t } from '@blog/i18n/index.mjs';
import { uiLayer } from '@retainnote/lib/utils';
import type { Gallery } from './picture-gallery';

/**
 * A picture of the conversation large, among the others of its answer (or of what holds it: picture-gallery.ts):
 * yet-another-react-lightbox (MIT), its Zoom and Counter. Fitted to the window; a trackpad's pinch (or ⌘ and the
 * wheel), + − (⌘= ⌘− ⌘0, as a browser's), a double-click zoom it; zoomed, dragged about. ← → the others, which of them it is at the top; Esc or
 * a click beside it closes it. How large, beside the buttons at the top right.
 */
export function PictureViewer({ gallery, onClose }: { gallery: Gallery; onClose(): void }) {
	const many = gallery.pictures.length > 1;
	const [zoom, setZoom] = useState(1);
	return (
		<Lightbox
			open
			close={onClose}
			className="ai-picture-viewer"
			portal={{ root: uiLayer() ?? undefined }}
			index={gallery.index}
			slides={gallery.pictures.map((picture) => ({ src: picture.src, alt: picture.alt }))}
			plugins={many ? [Zoom, Counter] : [Zoom]}
			carousel={{ finite: !many, preload: 1 }}
			controller={{ closeOnBackdropClick: true }}
			zoom={{ maxZoomPixelRatio: 4, zoomInMultiplier: 1.5, scrollToZoom: false }}
			on={{ zoom: ({ zoom: now }) => setZoom(now), view: () => setZoom(1) }}
			render={many ? undefined : { buttonPrev: () => null, buttonNext: () => null }}
			toolbar={{ buttons: [<span key="zoom" className="ai-picture-zoom" aria-live="polite">{`${Math.round(zoom * 100)}%`}</span>, 'close'] }}
			labels={{ Lightbox: t('看图'), Previous: t('上一张（←）'), Next: t('下一张（→）'), Close: t('关闭（Esc）'), 'Zoom in': t('放大（+）'), 'Zoom out': t('缩小（−）') }}
		/>
	);
}
