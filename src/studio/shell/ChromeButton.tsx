import type { ComponentProps } from 'react';

import { cn } from '@studio/lib/utils';

/** A quiet square button on the chrome, as ArcMD's: 30×30, its icon 16px at 72%. */
export function ChromeButton({ className, ...props }: ComponentProps<'button'>) {
	return (
		<button
			type="button"
			className={cn(
				'grid size-[30px] flex-none place-items-center rounded-[8px] text-foreground/70 outline-none transition-colors hover:bg-[var(--studio-chrome-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-foreground/25 aria-pressed:bg-[var(--studio-glass)] aria-pressed:text-foreground [&_svg]:size-4',
				className,
			)}
			{...props}
		/>
	);
}
