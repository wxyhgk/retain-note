import { t } from '@blog/i18n/index.mjs';
import type { CropBox } from '@blog/markdown/figures/figures.mjs';

import { isWhole, movedBox, pulledBox, roundedBox, wholeOf, type Edge, type Size } from './crop-box.ts';

/**
 * 裁剪, in the picture's place: the whole picture, what goes dimmed, what stays in a box moved and pulled by its edges
 * (dragged, or with the arrows: the box, and each edge, are stops of Tab), and a bar under it (figure-block.ts). It only
 * says what was chosen: cutting it (`cutPicture`) and putting it in the page are the figure's.
 */

/** Smallest a box is pulled to, on the screen. */
const LEAST = 20;
/** An arrow's step on the screen, and with ⇧. */
const STEP = 1;
const LONG_STEP = 10;

const SIDES: readonly Edge[] = ['left', 'top', 'right', 'bottom'];
const CORNERS: readonly (readonly Edge[])[] = [['left', 'top'], ['right', 'top'], ['left', 'bottom'], ['right', 'bottom']];

export type CropStage = { stage: HTMLElement; bar: HTMLElement; focus(): void; busy(on: boolean): void };

export function cropStage(picture: HTMLImageElement, start: CropBox | null, chosen: { done(box: CropBox): void; cancel(): void }): CropStage {
	const size: Size = { width: picture.naturalWidth, height: picture.naturalHeight };
	let box = roundedBox(start ?? wholeOf(size), size);
	let waiting = false;

	const stage = document.createElement('div');
	stage.className = 'pm-figure-crop';
	stage.style.aspectRatio = `${size.width} / ${size.height}`;
	picture.className = 'pm-figure-crop-picture';
	picture.draggable = false;
	picture.alt = '';
	const veil = Object.assign(document.createElement('div'), { className: 'pm-figure-crop-veil' });
	const kept = Object.assign(document.createElement('div'), { className: 'pm-figure-crop-box', tabIndex: 0 });
	kept.setAttribute('role', 'group');
	kept.setAttribute('aria-label', t('裁剪范围，方向键移动'));
	const names: Record<Edge, string> = { left: t('左边'), top: t('上边'), right: t('右边'), bottom: t('下边') };
	const edges = new Map<Edge, HTMLElement>();
	for (const pulled of [...SIDES.map((side) => [side]), ...CORNERS]) {
		const grip = document.createElement('span');
		grip.className = `pm-figure-crop-grip ${pulled.map((edge) => `is-${edge}`).join(' ')}`;
		grip.dataset.edges = pulled.join(' ');
		if (pulled.length === 1) {
			const [edge] = pulled as [Edge];
			grip.tabIndex = 0;
			grip.setAttribute('role', 'slider');
			grip.setAttribute('aria-label', names[edge]);
			grip.setAttribute('aria-orientation', edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical');
			grip.setAttribute('aria-valuemin', '0');
			grip.setAttribute('aria-valuemax', String(edge === 'left' || edge === 'right' ? size.width : size.height));
			edges.set(edge, grip);
		} else grip.setAttribute('aria-hidden', 'true');
		kept.append(grip);
	}
	stage.append(picture, veil, kept);

	const bar = document.createElement('div');
	bar.className = 'pm-figure-crop-bar';
	bar.setAttribute('role', 'toolbar');
	bar.setAttribute('aria-label', t('裁剪'));
	const says = Object.assign(document.createElement('span'), { className: 'pm-figure-crop-size' });
	const button = (label: string, act: () => void, name: string) => {
		const made = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
		made.dataset.crop = name;
		made.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			if (!waiting) act();
		});
		return made;
	};
	const whole = button(t('还原'), () => set(wholeOf(size)), 'whole');
	whole.title = t('回到整张原图');
	const done = button(t('完成'), () => chosen.done(roundedBox(box, size)), 'done');
	bar.append(says, whole, button(t('取消'), chosen.cancel, 'cancel'), done);

	function set(next: CropBox): void {
		box = next;
		const [left, top, right, bottom] = [box.x / size.width, box.y / size.height, (box.x + box.width) / size.width, (box.y + box.height) / size.height].map((part) => `${part * 100}%`) as [string, string, string, string];
		Object.assign(kept.style, { left, top, width: `${(box.width / size.width) * 100}%`, height: `${(box.height / size.height) * 100}%` });
		veil.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left} ${top}, ${right} ${top}, ${right} ${bottom}, ${left} ${bottom}, ${left} ${top})`;
		const shown = roundedBox(box, size);
		says.textContent = `${shown.width} × ${shown.height}`;
		const at: Record<Edge, number> = { left: shown.x, top: shown.y, right: shown.x + shown.width, bottom: shown.y + shown.height };
		for (const [edge, grip] of edges) grip.setAttribute('aria-valuenow', String(at[edge]));
		// (Not disabled as it is pressed: the focus would be lost, and the keys with it.)
		whole.setAttribute('aria-disabled', String(isWhole(shown, size)));
	}
	set(box);

	/** Pixels of the picture to one of the screen. */
	const scale = () => size.width / (stage.getBoundingClientRect().width || size.width);
	const edgesOf = (target: EventTarget | null) => ((target as Element | null)?.closest<HTMLElement>('[data-edges]')?.dataset.edges?.split(' ') ?? []) as Edge[];
	const change = (pulled: readonly Edge[], from: CropBox, dx: number, dy: number) => {
		const by = scale();
		set(pulled.length ? pulledBox(from, pulled, dx * by, dy * by, size, LEAST * by) : movedBox(from, dx * by, dy * by, size));
	};

	kept.addEventListener('pointerdown', (down) => {
		if (down.button !== 0 || waiting) return;
		down.preventDefault();
		down.stopPropagation();
		const pulled = edgesOf(down.target);
		const from = box;
		(pulled.length === 1 ? edges.get(pulled[0]!)! : kept).focus({ preventScroll: true });
		// The pointer the box's till it is let go, wherever it goes.
		kept.setPointerCapture(down.pointerId);
		stage.classList.add('is-dragging');
		const move = (event: PointerEvent) => {
			if (event.pointerId === down.pointerId) change(pulled, from, event.clientX - down.clientX, event.clientY - down.clientY);
		};
		const end = (event: PointerEvent) => {
			if (event.pointerId !== down.pointerId) return;
			stage.classList.remove('is-dragging');
			kept.removeEventListener('pointermove', move);
			kept.removeEventListener('pointerup', end);
			kept.removeEventListener('pointercancel', end);
		};
		kept.addEventListener('pointermove', move);
		kept.addEventListener('pointerup', end);
		kept.addEventListener('pointercancel', end);
	});

	const onKey = (event: KeyboardEvent) => {
		// To the next edge, or the bar: the browser's, not the editor's to indent with.
		if (event.key === 'Tab') return event.stopPropagation();
		if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key === 'Escape') {
			if (!waiting) chosen.cancel();
		} else if (event.key === 'Enter' && !(event.target as Element).closest('button')) {
			if (!waiting && !event.repeat) chosen.done(roundedBox(box, size));
		} else if (event.key.startsWith('Arrow') && !(event.target as Element).closest('button')) {
			const step = event.shiftKey ? LONG_STEP : STEP;
			if (!waiting) change(edgesOf(event.target), box, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
		} else return;
		event.preventDefault();
		event.stopPropagation();
	};
	stage.addEventListener('keydown', onKey);
	bar.addEventListener('keydown', onKey);

	return {
		stage,
		bar,
		focus: () => kept.focus({ preventScroll: true }),
		busy(on) {
			waiting = on;
			bar.setAttribute('aria-busy', String(on));
			done.textContent = on ? t('正在保存…') : t('完成');
		},
	};
}

/** The kinds a browser reads and writes as they were; another (BMP, AVIF) is written as PNG, which loses nothing. */
const WRITTEN: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const QUALITY = 0.92;

/** This part of `picture` as a file of its own, of the kind it was (`type`); the picture itself is not touched. */
export async function cutPicture(picture: HTMLImageElement, box: CropBox, type: string, name: string): Promise<File> {
	const canvas = Object.assign(document.createElement('canvas'), { width: box.width, height: box.height });
	const pen = canvas.getContext('2d');
	if (!pen) throw new Error('No canvas');
	pen.drawImage(picture, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type in WRITTEN ? type : 'image/png', QUALITY));
	// (A browser that cannot write a kind writes PNG, and says so: named as it is.)
	if (!blob) throw new Error('Picture too large to cut');
	return new File([blob], `${name}.${WRITTEN[blob.type] ?? 'png'}`, { type: blob.type });
}

/** Whether a PNG or WebP moves (APNG's `acTL`, WebP's `ANIM`, both near the start): cut, it would stand still. */
export async function isAnimated(blob: Blob): Promise<boolean> {
	const head = new TextDecoder('latin1').decode(await blob.slice(0, 4096).arrayBuffer());
	return blob.type === 'image/png' ? /acTL/u.test(head) : blob.type === 'image/webp' ? /^RIFF.{4}WEBPVP8X[\s\S]*ANIM/su.test(head) : blob.type === 'image/gif';
}
