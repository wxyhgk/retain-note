import { animate, motionValue, type AnimationPlaybackControls } from 'motion';

import { COLUMNS, EASE_OUT, OUT } from '../ui/motion-tokens';

/**
 * The shell's side columns (the left column, the right panel) opened and shut with motion (ui/motion-tokens.ts): each
 * a width springing from where it is to where it is to be, kept going from where it is if turned back on the way (the
 * spring's speed kept), the column's contents fading in or out with it. What it changes is said by `change` (a class
 * toggled: sidebar-collapsed, panel-collapsed); the widths before and after are read from the grid, and the grid's
 * columns written as they go, then left to the classes again. Not on a narrow window (the panels lie over the page
 * there), nor while the panel is dragged wider.
 */
export type ColumnsMotion = { change(apply: () => void, fading?: { element: HTMLElement; shown: boolean }): void };

const motions = new WeakMap<HTMLElement, ColumnsMotion>();

export function columnsMotion(shell: HTMLElement): ColumnsMotion {
	const known = motions.get(shell);
	if (known) return known;
	const left = motionValue(0);
	const right = motionValue(0);
	let running: AnimationPlaybackControls[] = [];
	const draw = () => {
		shell.style.gridTemplateColumns = `${left.get()}px minmax(0, 1fr) ${right.get()}px`;
	};
	left.on('change', draw);
	right.on('change', draw);
	/** The grid's three columns, in px (or null: not three, a narrow window). */
	const widths = (): [number, number, number] | null => {
		const parts = getComputedStyle(shell).gridTemplateColumns.split(' ').map(Number.parseFloat);
		return parts.length === 3 && parts.every(Number.isFinite) ? (parts as [number, number, number]) : null;
	};
	const motion: ColumnsMotion = {
		change(apply, fading) {
			if (shell.classList.contains('is-resizing') || !shell.isConnected) return apply();
			const moving = running.length > 0;
			const before = moving ? null : widths();
			const shownBefore = fading ? getComputedStyle(fading.element).opacity : '';
			apply();
			// Where it is to be: the classes' columns, read without what is written while it moves.
			const written = shell.style.gridTemplateColumns;
			shell.style.gridTemplateColumns = '';
			const after = widths();
			shell.style.gridTemplateColumns = written;
			if (!after || (!moving && (!before || (before[0] === after[0] && before[2] === after[2])))) return;
			if (before) {
				left.jump(before[0]);
				right.jump(before[2]);
			}
			draw();
			for (const each of running) each.stop();
			running = [animate(left, after[0], COLUMNS), animate(right, after[2], COLUMNS)];
			if (fading) {
				const { element, shown } = fading;
				// From how it was (its class has it shown or not at once).
				element.style.opacity = shownBefore;
				const fade = animate(element, { opacity: shown ? 1 : 0 }, shown ? { duration: 0.2, ease: EASE_OUT } : OUT);
				void fade.finished.then(() => {
					element.style.opacity = '';
				});
			}
			const these = running;
			void Promise.all(these.map((each) => each.finished)).then(() => {
				if (running !== these) return;
				running = [];
				shell.style.gridTemplateColumns = '';
			});
		},
	};
	motions.set(shell, motion);
	return motion;
}
