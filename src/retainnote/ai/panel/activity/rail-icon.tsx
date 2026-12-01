import type { ReactNode } from 'react';
import { FilePen, ListTodo, type LucideIcon } from 'lucide-react';

import { cn } from '@retainnote/lib/utils';
import type { StepStatus } from './model';

/**
 * The status ring at the head of a step's row, on the timeline's rail: a thin ring, the step's glyph in it (its kind,
 * never swapped for how it went: that is the ring's). Quiet by default: a finished step's ring fades to a faint grey;
 * only a failure (red) or a step waiting on the author (amber) takes a colour; a step going on is told by motion, an
 * arc turning on a light track; one not begun has a dashed ring turning slowly.
 *
 * After codeg's src/components/message/activity/rail-icon.tsx (Apache-2.0; THIRD_PARTY_NOTICES.md): `RailIcon`,
 * `TurningRing`, `RailDot`, the glyph's viewBox padding and the turn kept in step with the clock.
 */

/** The glyph drawn over the whole ring, its 24-unit drawing scaled to the middle by its viewBox (12px of 20, 10 of 16). */
const GLYPH_PAD = { md: 8, sm: 7.2 } as const;
/** Glyphs whose drawing is off the middle of their box, by how far. */
const GLYPH_OFFSET = new Map<LucideIcon, readonly [number, number]>([
	[FilePen, [1, 0]],
	[ListTodo, [0, -0.5]],
]);

function glyphViewBox(icon: LucideIcon, size: 'md' | 'sm'): string {
	const pad = GLYPH_PAD[size];
	const [dx, dy] = GLYPH_OFFSET.get(icon) ?? [0, 0];
	const side = 24 + pad * 2;
	return `${dx - pad} ${dy - pad} ${side} ${side}`;
}

/** Each turning element set to the clock's turn: all at the same angle, however long each has been on the page. */
function turnInStep(periodMs: number) {
	return (element: HTMLElement | null) => {
		if (element && typeof performance !== 'undefined') element.style.animationDelay = `${-(performance.now() % periodMs)}ms`;
	};
}
const turningRingInStep = turnInStep(1000);
const runningArcInStep = turnInStep(1500);

export function RailIcon({ icon: Icon, glyph, status, label, size = 'md', className }: { icon?: LucideIcon; glyph?: ReactNode; status: StepStatus; label?: string; size?: 'md' | 'sm'; className?: string }) {
	return (
		<span role={label === undefined ? undefined : 'img'} aria-label={label} aria-hidden={label === undefined ? true : undefined} className={cn('rail-icon', size === 'sm' && 'is-sm', className)} data-status={status}>
			<span aria-hidden="true" className="rail-ring" />
			{status === 'running' ? <span aria-hidden="true" ref={runningArcInStep} className="rail-arc" /> : null}
			{glyph ?? (Icon ? <Icon aria-hidden="true" viewBox={glyphViewBox(Icon, size)} className="rail-glyph" /> : null)}
		</span>
	);
}

/** The turning mark of an agent at work: a ring with a quarter of it turning (at the foot of a list going on). */
export function TurningRing({ className }: { className?: string }) {
	return (
		<span aria-hidden="true" className={cn('turning-ring', className)}>
			<span className="turning-ring-track" />
			<span ref={turningRingInStep} className="turning-ring-arc" />
		</span>
	);
}

/** The small dot that marks words between the steps, and the members of a group of reads. */
export function RailDot({ className }: { className?: string }) {
	return <span aria-hidden="true" className={cn('rail-dot', className)} />;
}
