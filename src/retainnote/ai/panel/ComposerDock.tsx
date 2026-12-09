import type { ReactNode } from 'react';

import { cn } from '@retainnote/lib/utils';
import { dockHostFade } from './composer-dock';

/**
 * The rows over the input as one dock (composer.css `.ai-composer-dock`): the status, the conversation's goal, what is
 * queued, what goes with what is said. The dock's blank space does not take the pointer, its rows do; `content` says
 * whether anything there takes room (a static row is seen but does not count); `masked` is for a dock laid over what
 * scrolls under it, which draws an opaque ground and a fade above instead (our input is in the column's flow, so it is
 * off; the fade is the host's unless told otherwise).
 */
export function ComposerDock({ content = false, masked = false, fade = true, className, children }: {
	content?: boolean;
	masked?: boolean;
	fade?: boolean;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<div
			className={cn('ai-composer-dock', className)}
			data-dock-group=""
			data-dock-content={content ? '' : undefined}
			data-dock-masked={masked ? '' : undefined}
			data-dock-host-fade={dockHostFade(masked, fade) ? '' : undefined}
		>
			{children}
		</div>
	);
}
