/**
 * The page moved smoothly and interruptibly, as ArcMD's scroll glide (internal/editor/scrollmotion.go; MIT, Copyright
 * (c) 2026 ArcMD contributors): each frame a share of the way left, by an exponential time constant `tau`, a first
 * step at once so the keys feel immediate; a wheel, a drag or a scroll of the author's own stops it. With reduced
 * motion, there at once.
 */

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The glide of each scrolling box, to take over or stop. */
const glides = new WeakMap<HTMLElement, { to: number; last: number; at: number; tau: number; frame: number }>();

/** One frame's share of the way left, after `dt` seconds (ArcMD's `1 - exp(-dt/tau)`). */
export const glideShare = (dt: number, tau: number): number => 1 - Math.exp(-Math.min(dt, 0.25) / Math.max(tau, 0.001));

/** Whether the box is gliding now. */
export const gliding = (scroller: HTMLElement): boolean => glides.has(scroller);

export function stopGlide(scroller: HTMLElement): void {
	const glide = glides.get(scroller);
	if (glide) cancelAnimationFrame(glide.frame);
	glides.delete(scroller);
}

/** `scroller` taken to `top` (its scrollTop), gliding with time constant `tau` (seconds). */
export function glideTo(scroller: HTMLElement, top: number, tau = 0.045): void {
	const to = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
	const going = glides.get(scroller);
	if (reducedMotion() || Math.abs(to - scroller.scrollTop) < 0.75) {
		stopGlide(scroller);
		scroller.scrollTop = to;
		return;
	}
	if (going) {
		going.to = to;
		going.tau = tau;
		return;
	}
	// The first step at once (ArcMD's 0.28), the rest eased.
	scroller.scrollTop += (to - scroller.scrollTop) * 0.28;
	const glide = { to, last: scroller.scrollTop, at: performance.now(), tau, frame: 0 };
	glides.set(scroller, glide);
	const stop = () => {
		stopGlide(scroller);
		scroller.removeEventListener('wheel', stop);
		scroller.removeEventListener('pointerdown', stop);
	};
	scroller.addEventListener('wheel', stop, { passive: true, once: true });
	scroller.addEventListener('pointerdown', stop, { passive: true, once: true });
	const step = (now: number) => {
		if (glides.get(scroller) !== glide) return;
		// Scrolled by something else meanwhile (the author's keys, the page keeping its place): theirs.
		if (Math.abs(scroller.scrollTop - glide.last) > 1.5) return stop();
		const dt = (now - glide.at) / 1000;
		glide.at = now;
		const next = scroller.scrollTop + (glide.to - scroller.scrollTop) * glideShare(dt, glide.tau);
		if (Math.abs(glide.to - next) < 1) {
			scroller.scrollTop = glide.to;
			return stop();
		}
		scroller.scrollTop = next;
		glide.last = scroller.scrollTop;
		glide.frame = requestAnimationFrame(step);
	};
	glide.frame = requestAnimationFrame(step);
}
