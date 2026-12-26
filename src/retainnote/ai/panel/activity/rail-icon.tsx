import { useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from '../../../icons/index.ts';

import { cn } from '@retainnote/lib/utils';
import type { StepStatus } from './model';

/**
 * A step's icon at the head of its row, as OpenChamber draws a tool's (message/parts/toolPresentation.tsx getToolIcon,
 * in toolRow/ToolPartContent.tsx): its kind's glyph, 14px, in the rows' icon colour; a failure's red, a step waiting
 * on the author amber (RetainNote's), one cut off faded. A step going on is told by its words (they shine), not here.
 */
export function RailIcon({ icon: Icon, glyph, status, label, size = 'md', className }: { icon?: LucideIcon; glyph?: ReactNode; status: StepStatus; label?: string; size?: 'md' | 'sm'; className?: string }) {
	return (
		<span role={label === undefined ? undefined : 'img'} aria-label={label} aria-hidden={label === undefined ? true : undefined} className={cn('rail-icon', size === 'sm' && 'is-sm', className)} data-status={status}>
			{glyph ?? (Icon ? <Icon aria-hidden="true" className="rail-glyph" /> : null)}
		</span>
	);
}

// From OpenChamber: packages/ui/src/components/ui/busy-dots.tsx, busyDotPhase.ts (adapted)
/** The dots of something going on: one, two, three, then the first ones going, a step a second (OpenChamber's BusyDots). */
const PHASES = [
	[true, false, false],
	[true, true, false],
	[true, true, true],
	[false, true, true],
	[false, false, true],
] as const;

export function BusyDots({ className }: { className?: string }) {
	const [step, setStep] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => setStep((now) => now + 1), 1000);
		return () => clearInterval(timer);
	}, []);
	const phase = PHASES[step % PHASES.length]!;
	return (
		<span data-busy-dots="" className={cn('oc-busy-dots', className)} aria-hidden="true">
			{phase.map((shown, dot) => (
				<span key={dot} className={shown ? undefined : 'is-hidden'}>
					.
				</span>
			))}
		</span>
	);
}
