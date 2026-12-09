import type { ReactNode } from 'react';

import { cn } from '@retainnote/lib/utils';

/**
 * A phrase that grows (a time ticking, a count) in a seat of at least `width` (motion.css `.rn-seat`): the end of a pill,
 * or what follows it in a row, stays where it is as the phrase grows a digit, and the seat gives way once it outgrows it.
 * After Claude's TurnStatus.Phrases seat (docs/v5.11492.5/19-引导暂存与短语.md); its spacer's idea, not its markup.
 */
export function PhraseSeat({ children, width = '0ch', className }: { children: ReactNode; width?: string; className?: string }) {
	return (
		<span className={cn('rn-seat', className)} style={{ minWidth: width }}>
			{children}
		</span>
	);
}
