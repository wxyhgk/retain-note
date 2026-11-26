import type { ComponentProps, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@studio/lib/utils';
import { Tip } from '@studio/ui/tooltip';

/**
 * A tile of the row under the search, as Arc's pinned ones: a square-ish button with only its icon, its name shown
 * on hover. 40px high, 10px round, a quiet gray fill; darker while it is on (`aria-pressed`) or its popover is open.
 * plugin-ui.ts's buttons take the same look from sidebar-hosts.css.
 */
export const TILE =
	'group/tile relative grid h-10 min-w-0 flex-none place-items-center rounded-[10px] border-0 bg-[var(--studio-fill)] p-0 text-muted-foreground outline-none transition-colors hover:bg-[var(--studio-fill-2)] focus-visible:ring-2 focus-visible:ring-ring/40 aria-pressed:bg-[var(--studio-fill-3)] data-[state=open]:bg-[var(--studio-fill-3)]';

/** A tile's icon: gray, black while the tile is on. */
export const TILE_ICON = 'size-[18px] text-muted-foreground transition-colors group-aria-pressed/tile:text-[rgb(var(--black))] group-data-[state=open]/tile:text-[rgb(var(--black))]';

/** How many, in a tile's top-right corner: 16px high, a black dot with the number. */
export function TileBadge({ children, ...props }: { children: ReactNode } & ComponentProps<'span'>) {
	return (
		<span {...props} className="pointer-events-none absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[11px] leading-none font-medium text-background tabular-nums">
			{children}
		</span>
	);
}

/** A tile that is a plain button: `name` is its accessible name and its tooltip (or `tip`, more than its name); `count` its badge. */
export function Tile({ icon: Icon, name, tip, count, className, ...props }: { icon: LucideIcon; name: string; tip?: string; count?: number } & ComponentProps<'button'>) {
	return (
		<Tip label={tip ?? name} side="bottom">
			<button type="button" aria-label={name} className={cn(TILE, className)} {...props}>
				<Icon aria-hidden className={TILE_ICON} strokeWidth={1.75} />
				{count !== undefined && count > 0 && <TileBadge>{count > 99 ? '99+' : count}</TileBadge>}
			</button>
		</Tip>
	);
}
