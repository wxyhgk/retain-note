/**
 * A box floating over the RetainNote, moved by its bar and sized from any edge or corner, where it was left the next time:
 * the AI panel floating (ai/ai-float.ts), a 小程序's window (panels/mini-apps.ts), 问问 (ai/panel/Aside.tsx, through
 * use-floating-box.ts). Each keeps its own smallest size, room around it and way of being sized; the arithmetic and the
 * following of the pointer are here, once.
 */

import { kept, keep } from './kept.ts';

/** Where a box is, in the window's pixels. */
export type Place = { left: number; top: number; width: number; height: number };
/** A place whose height may be left to what is in it (null: as tall as its content). */
export type LoosePlace = Omit<Place, 'height'> & { height: number | null };
export type Size = { width: number; height: number };

/** Where a box is sized from: its edges and corners, each moving the sides it names. */
export const EDGES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] as const;
export type Edge = (typeof EDGES)[number];

/** How a box is fitted: no smaller than `smallest`, `margin` kept around it inside `room` (the window, unless given). */
export type Fit = { smallest: Size; margin: number; room?: Size };

/** A height left to the content counts as this tall when the box is kept on screen. */
const LOOSE_HEIGHT = 40;

const windowRoom = (): Size => ({ width: innerWidth, height: innerHeight });

/** `place` made to fit the room: no smaller than the least, no larger than the room less its margin, on it. */
export function fitted(place: Place, fit: Fit): Place;
export function fitted(place: LoosePlace, fit: Fit): LoosePlace;
export function fitted(place: LoosePlace, { smallest, margin, room = windowRoom() }: Fit): LoosePlace {
	const width = Math.min(Math.max(place.width, smallest.width), room.width - 2 * margin);
	const height = place.height === null ? null : Math.min(Math.max(place.height, smallest.height), room.height - 2 * margin);
	const left = Math.min(Math.max(place.left, margin), room.width - margin - width);
	const top = Math.min(Math.max(place.top, margin), room.height - margin - (height ?? LOOSE_HEIGHT));
	return { left, top, width, height };
}

/**
 * `start` sized from `edge`, the pointer gone `dx`, `dy`: the sides it names move, the opposite ones stay where they
 * are. Without `stopAt`, the sides go where the pointer does (no smaller than `smallest` from the west or north), the
 * box to be fitted afterwards (the AI panel's, 问问's way). With it (a 小程序's window), the sides moved stop at that
 * room's edges and at `smallest`, and nothing else is done to it.
 */
export function resized(start: Place, edge: Edge, dx: number, dy: number, { smallest, stopAt }: { smallest: Size; stopAt?: Size }): Place {
	let { left, top, width, height } = start;
	if (stopAt) {
		const right = start.left + start.width;
		const bottom = start.top + start.height;
		if (edge.includes('e')) width = Math.min(Math.max(start.width + dx, smallest.width), stopAt.width - left);
		if (edge.includes('s')) height = Math.min(Math.max(start.height + dy, smallest.height), stopAt.height - top);
		if (edge.includes('w')) {
			left = Math.min(Math.max(start.left + dx, 0), right - smallest.width);
			width = right - left;
		}
		if (edge.includes('n')) {
			top = Math.min(Math.max(start.top + dy, 0), bottom - smallest.height);
			height = bottom - top;
		}
		return { left, top, width, height };
	}
	if (edge.includes('e')) width = start.width + dx;
	if (edge.includes('s')) height = start.height + dy;
	if (edge.includes('w')) {
		width = Math.max(smallest.width, start.width - dx);
		left = start.left + start.width - width;
	}
	if (edge.includes('n')) {
		height = Math.max(smallest.height, start.height - dy);
		top = start.top + start.height - height;
	}
	return { left, top, width, height };
}

/** Whether `value` (read back from storage) is a place: four finite numbers. */
export function isPlace(value: unknown): value is Place {
	const place = value as Partial<Place> | null;
	return Boolean(place) && typeof place === 'object' && [place!.left, place!.top, place!.width, place!.height].every((number) => typeof number === 'number' && Number.isFinite(number));
}

/**
 * Follows the pointer pressed (`from`) on `target`, which captures it, until it is let go: `moved` told how far it has
 * gone at each move, `done` once it is up.
 */
export function followPointer(from: PointerEvent, target: HTMLElement, moved: (dx: number, dy: number) => void, done: () => void): void {
	from.preventDefault();
	target.setPointerCapture(from.pointerId);
	const move = (event: PointerEvent) => moved(event.clientX - from.clientX, event.clientY - from.clientY);
	const up = () => {
		target.removeEventListener('pointermove', move);
		done();
	};
	target.addEventListener('pointermove', move);
	target.addEventListener('pointerup', up, { once: true });
	target.addEventListener('pointercancel', up, { once: true });
}

export type FloatingBoxOptions = {
	/**
	 * Where its place is kept (localStorage): a key of its own (its place the value), or `[key, id]` for one of several
	 * kept under one key (an object of places by id).
	 */
	key: string | readonly [key: string, id: string];
	smallest: Size;
	margin: number;
	/** What it is moved by (its bar); a press on a button, field or link in it does not move it. */
	handle(): HTMLElement | null;
	/** The class of its grips, one put in it for each edge and corner (`data-edge` naming it). */
	grip: string;
	/** Sized from an edge, the sides stop at the window's edges (not fitted inside its margin afterwards). */
	stopAtWindow?: boolean;
	/** Whether it may be moved and sized now (a 小程序's window: only while it floats). */
	active?(): boolean;
	/** The class it has while it is moved or sized. */
	moving?: string;
	/** Told as a move or a sizing begins, goes on and ends (a 小程序's window: its frame let go of the pointer meanwhile). */
	onStart?(): void;
	onMove?(): void;
	onEnd?(): void;
};

export type FloatingBox = {
	/** Where it is now. */
	now(): Place;
	put(place: Place): void;
	/** Put where it was left (`start` when it never was), fitted to the window as it is now. */
	place(start: Place): void;
	/** Fitted to the window as it is now (the window resized). */
	fit(): void;
	/** Where it is now, kept for the next time. */
	keep(): void;
};

/** `box`, moved by its handle and sized from the grips put in it, kept where it was left (see FloatingBoxOptions). */
export function floatingBox(box: HTMLElement, options: FloatingBoxOptions): FloatingBox {
	const { smallest, margin } = options;
	const fit = { smallest, margin };
	const [key, id] = typeof options.key === 'string' ? [options.key, null] : options.key;
	const active = () => options.active?.() ?? true;
	const put = (place: Place) => Object.assign(box.style, { left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px`, height: `${place.height}px` });
	const now = (): Place => ({ left: box.offsetLeft, top: box.offsetTop, width: box.offsetWidth, height: box.offsetHeight });
	const all = (): Record<string, unknown> => kept(key, {}, (value) => typeof value === 'object' && !Array.isArray(value));
	const left = (): Place | null => {
		const place = id === null ? kept<unknown>(key, null) : all()[id];
		return isPlace(place) ? place : null;
	};
	const remember = () => keep(key, id === null ? now() : { ...all(), [id]: now() });
	/** Followed from where the pointer went down on `target`, its place given by `change` as it goes. */
	const drag = (from: PointerEvent, target: HTMLElement, change: (start: Place, dx: number, dy: number) => Place) => {
		const start = now();
		followPointer(
			from,
			target,
			(dx, dy) => {
				put(change(start, dx, dy));
				options.onMove?.();
			},
			() => {
				if (options.moving) box.classList.remove(options.moving);
				options.onEnd?.();
				remember();
			},
		);
		if (options.moving) box.classList.add(options.moving);
		options.onStart?.();
	};
	box.addEventListener('pointerdown', (event) => {
		const bar = options.handle();
		const target = event.target as HTMLElement;
		if (event.button !== 0 || !active() || !bar?.contains(target) || target.closest('button, input, select, a')) return;
		drag(event, bar, (start, dx, dy) => fitted({ ...start, left: start.left + dx, top: start.top + dy }, fit));
	});
	for (const edge of EDGES) {
		const grip = document.createElement('div');
		grip.className = options.grip;
		grip.dataset.edge = edge;
		grip.addEventListener('pointerdown', (event) => {
			if (!active()) return;
			drag(event, grip, (start, dx, dy) =>
				options.stopAtWindow ? resized(start, edge, dx, dy, { smallest, stopAt: { width: innerWidth, height: innerHeight } }) : fitted(resized(start, edge, dx, dy, { smallest }), fit),
			);
		});
		box.append(grip);
	}
	return {
		now,
		put,
		place: (start) => put(fitted(left() ?? start, fit)),
		fit: () => put(fitted(now(), fit)),
		keep: remember,
	};
}
