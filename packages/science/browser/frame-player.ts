import { t } from '@blog/i18n/index.mjs';
import type { FastMolViewer } from './fast-mol.ts';

/** A frame is shown this long, less in a long trajectory: from its first frame to its last takes `LONGEST` at most. */
const FRAME_MS = 180;
const LONGEST_MS = 20_000;
/** The most one tick moves on by: a page hidden meanwhile goes on from where it was. */
const TICK_MS = 250;

export type FramePlayer = { readonly playing: boolean; play(): void; stop(): void };

/**
 * Plays `count` frames once, from the one shown now to the last. Frames are left out when they are due faster than
 * the page draws them, so a trajectory of thousands takes no longer. Stops by itself once `root` leaves the page.
 */
export function createFramePlayer(root: HTMLElement, count: number, frames: { shown(): number; show(index: number): void; changed(playing: boolean): void }): FramePlayer {
	const each = Math.min(FRAME_MS, LONGEST_MS / count);
	let request: number | null = null;
	const stop = () => {
		if (request === null) return;
		cancelAnimationFrame(request);
		request = null;
		frames.changed(false);
	};
	return {
		get playing() {
			return request !== null;
		},
		play() {
			if (request !== null) return;
			if (frames.shown() >= count - 1) frames.show(0);
			let last = performance.now();
			let due = 0;
			const tick = (now: number) => {
				if (!root.isConnected) return stop();
				due += Math.min(TICK_MS, Math.max(0, now - last));
				last = now;
				const steps = Math.floor(due / each);
				if (steps) {
					due -= steps * each;
					frames.show(Math.min(count - 1, frames.shown() + steps));
				}
				if (frames.shown() >= count - 1) return stop();
				request = requestAnimationFrame(tick);
			};
			request = requestAnimationFrame(tick);
			frames.changed(true);
		},
		stop,
	};
}

/** Under a trajectory: 播放, a slider over its frames, which one is shown and what the file says of it. Nothing for one structure. */
export function mountFrameControls(figure: HTMLElement, stage: HTMLElement, viewer: FastMolViewer): void {
	const { playback } = viewer;
	const count = playback.frameCount;
	if (count < 2) return;

	const controls = document.createElement('div');
	controls.className = 'chem-frames';
	const play = document.createElement('button');
	play.type = 'button';
	play.textContent = t('播放');
	const scrub = document.createElement('input');
	scrub.type = 'range';
	scrub.min = '1';
	scrub.max = String(count);
	scrub.step = '1';
	scrub.setAttribute('aria-label', t('结构帧'));
	const readout = document.createElement('span');
	readout.className = 'chem-frames-at';
	// As wide as its longest, so the slider keeps still.
	readout.style.minWidth = `${t('第 {frame} / {count} 帧', { frame: count, count }).length}ch`;
	controls.append(play, scrub, readout);
	// The energy, the step: many programs write it on the line before a frame's atoms.
	const says = playback.comments.some((comment) => comment.trim()) ? document.createElement('span') : null;
	if (says) {
		says.className = 'chem-frames-says';
		controls.append(says);
	}

	const tell = () => {
		const { frame } = playback;
		const at = t('第 {frame} / {count} 帧', { frame: frame + 1, count });
		const comment = playback.comments[frame]?.trim() ?? '';
		scrub.value = String(frame + 1);
		scrub.setAttribute('aria-valuetext', comment ? `${at} · ${comment}` : at);
		readout.textContent = at;
		if (says) {
			says.textContent = comment || '\u00a0';
			says.title = comment;
		}
	};
	const show = (index: number) => {
		playback.frame = index;
		tell();
	};
	const player = createFramePlayer(figure, count, {
		shown: () => playback.frame,
		show,
		changed: (playing) => {
			play.textContent = playing ? t('暂停') : t('播放');
		},
	});
	play.addEventListener('click', () => (player.playing ? player.stop() : player.play()));
	scrub.addEventListener('input', () => {
		player.stop();
		show(scrub.valueAsNumber - 1);
	});
	tell();
	stage.after(controls);
}
