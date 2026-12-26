import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { EyeOff, SlidersHorizontal, type LucideIcon } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { showContextMenu } from '../common/context-menu';
import { openCustom, setPinned } from './sidebar-layout';

/**
 * A line of the left column, as Notion's: an icon, what it does, how many there are (`count`) or what is at its end
 * (`end`: a key, shown on hover); `href` makes it a link. A row of design.css's scale: 32px high, 6px round, its 14px
 * icon a quiet gray; hovered and chosen as every list's rows.
 */
/** A row's focus ring (the conversation and folder rows, 对话管理's lines): an inset hairline of the ink. */
export const FOCUS_RING = 'focus-visible:shadow-[inset_0_0_0_1px_rgb(var(--gray-dark)/0.35)]';

export const ROW = 'group/row h-[30px] w-full justify-start gap-2 rounded-sm px-2 has-[>svg]:px-2 text-(length:--retainnote-fs-ui) font-normal text-foreground hover:bg-(--retainnote-hover) aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-selected:bg-accent aria-selected:text-accent-foreground';

export function Item({ icon: Icon, href, count, end, children, className, ...props }: { icon: LucideIcon; href?: string; count?: number; end?: ReactNode; children: ReactNode } & ComponentProps<'button'>) {
	const look = cn(ROW, className);
	const inside = (
		<>
			<Icon aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
			<span className="min-w-0 flex-1 truncate text-left">{children}</span>
			{count !== undefined && count > 0 && <span className="text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{count}</span>}
			{end}
		</>
	);
	if (href)
		return (
			<Button asChild variant="ghost" className={look}>
				<a href={href}>{inside}</a>
			</Button>
		);
	return (
		<Button type="button" variant="ghost" className={look} {...props}>
			{inside}
		</Button>
	);
}

/** A button of the top row (新建页面) or the foot (⊞): 28px, 6px round (as the bar's: ui/button.tsx's icon-sm), no box until it is pointed at, filled while its popover is open. */
export const ICON_BUTTON =
	'group/icon relative grid size-7 flex-none place-items-center rounded-sm border-0 bg-transparent p-0 text-muted-foreground outline-none transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover) hover:text-foreground active:bg-(--retainnote-pressed) focus-visible:ring-2 focus-visible:ring-ring/40 aria-pressed:bg-accent data-menu-open:bg-accent data-menu-open:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground';

/**
 * How many, in a button's top-right corner: 16px high, a black dot with the number. `inline`: at the end of a row of
 * the left column (助手), in its line.
 */
export function CountBadge({ children, inline = false, ...props }: { children: ReactNode; inline?: boolean } & ComponentProps<'span'>) {
	return (
		<span {...props} aria-hidden className={cn('pointer-events-none grid h-4 min-w-4 place-items-center rounded-full bg-(--retainnote-fill-2) px-1 text-(length:--retainnote-fs-caption) leading-none font-normal text-muted-foreground tabular-nums', inline ? 'flex-none' : 'absolute -top-0.5 -right-0.5')}>
			{children}
		</span>
	);
}

/** A plugin command's icon: an SVG (the plugin's own code, as trusted as the rest of it), or a character. */
export function PluginIcon({ icon, className }: { icon?: string; className?: string }) {
	if (icon?.trimStart().startsWith('<svg')) return <span aria-hidden className={cn('grid place-items-center [&_svg]:size-full', className)} dangerouslySetInnerHTML={{ __html: icon }} />;
	return (
		<span aria-hidden className={cn('grid place-items-center leading-none', className)}>
			{icon || '•'}
		</span>
	);
}

/** The menu of a pinned row (the right button): 从侧栏移除, and the dialog to choose which are pinned. */
export function functionMenu(key: string, event: Pick<MouseEvent, 'preventDefault' | 'clientX' | 'clientY'>): void {
	event.preventDefault();
	showContextMenu(
		[
			{ label: t('从侧栏移除'), icon: EyeOff, action: () => setPinned(key, false) },
			{ label: t('自定义侧栏…'), icon: SlidersHorizontal, action: openCustom },
		],
		{ x: event.clientX, y: event.clientY },
	);
}
