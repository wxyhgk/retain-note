import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Search } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { contextMenu, type MenuAsk, type MenuIcon } from '../common/context-menu';
import { fuzzyFilter } from '../common/fuzzy-find';
import { useStore } from '../common/store';

/** A menu this long has a field over it to find an action by name, as Notion's page menu. */
const SEARCH_FROM = 15;
/** Fingers only: the field is there to be tapped, not opening the keyboard over the menu. */
const coarse = () => window.matchMedia('(pointer: coarse)').matches;

/** Closed, if it is still this one (another may have opened meanwhile). */
/** How long after it opens a scroll is the page settling, not the author scrolling away (ms). */
const OPENING = 400;

const closer = (round: number) => () => {
	if (contextMenu.get().ask?.round === round) contextMenu.set({ ask: null });
};

/** An item's icon (16px, as the other menus'); none, a space as wide, so the words of a menu with icons line up. */
function MenuMark({ icon: Icon }: { icon?: MenuIcon }) {
	if (!Icon) return <span aria-hidden className="size-4 flex-none" />;
	if (typeof Icon !== 'string') return <Icon aria-hidden className="size-4 text-muted-foreground" />;
	if (Icon.trimStart().startsWith('<svg')) return <span aria-hidden className="grid size-4 flex-none place-items-center text-muted-foreground [&_svg]:size-4" dangerouslySetInnerHTML={{ __html: Icon }} />;
	return (
		<span aria-hidden className="grid size-4 flex-none place-items-center text-(length:--retainnote-fs-ui) text-muted-foreground">
			{Icon}
		</span>
	);
}

function Menu({ ask }: { ask: MenuAsk }) {
	const close = closer(ask.round);
	const marked = ask.items.some((item) => item !== 'separator' && item.icon);
	const content = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const escaped = useRef(false);
	const [query, setQuery] = useState('');
	const searchable = ask.items.filter((item) => item !== 'separator').length >= SEARCH_FROM;
	const items = query.trim() ? fuzzyFilter(ask.items.filter((item) => item !== 'separator'), query, { title: (item) => item.label }) : ask.items;
	const firstItem = () => content.current?.querySelector<HTMLElement>('[role="menuitem"]');

	/** In the field: ↓ (or Tab) to the items, ↵ the first found; nothing of it is the menu's. */
	function fieldKeys(event: KeyboardEvent<HTMLInputElement>): void {
		if (event.key === 'Escape') return;
		event.stopPropagation();
		if (event.nativeEvent.isComposing) return;
		if (event.key === 'ArrowDown' || event.key === 'Tab') {
			event.preventDefault();
			firstItem()?.focus();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const found = items[0];
			if (!query.trim() || !found || found === 'separator') return;
			close();
			found.action();
		}
	}

	/** On an item (the pointer puts the keys there): what is typed goes in the field; ↑ on the first goes back to it. */
	function menuKeys(event: KeyboardEvent<HTMLDivElement>): void {
		if (!searchable || event.target === field.current) return;
		const typed = (event.key.length === 1 && event.key !== ' ') || event.key === 'Backspace';
		if ((typed && !event.metaKey && !event.ctrlKey && !event.altKey) || (event.key === 'ArrowUp' && event.target === firstItem())) {
			event.stopPropagation();
			if (!typed) event.preventDefault();
			field.current?.focus();
		}
	}

	// The keys on its first item, as the menu opens (Radix's on the menu itself), or in its field.
	useEffect(() => {
		const frame = requestAnimationFrame(() => (searchable && !coarse() ? field.current : firstItem())?.focus({ preventScroll: true }));
		return () => cancelAnimationFrame(frame);
	}, []);

	// A scroll elsewhere, or the window left: it goes. Not a scroll as it opens: what had the keys lets them go then (a
	// formula being typed, drawn again), and the page moves by itself, not by the author.
	useEffect(() => {
		const opened = performance.now();
		const onScroll = (event: Event) => {
			if (performance.now() - opened < OPENING) return;
			if (!(event.target instanceof Node && content.current?.contains(event.target))) close();
		};
		window.addEventListener('scroll', onScroll, true);
		window.addEventListener('blur', close);
		return () => {
			window.removeEventListener('scroll', onScroll, true);
			window.removeEventListener('blur', close);
		};
	}, []);

	return (
		// Not modal: a click elsewhere closes it and does what it does there (another row's menu, at once).
		<DropdownMenu open modal={false} onOpenChange={(open) => !open && close()}>
			<DropdownMenuTrigger asChild>
				<span aria-hidden className="pointer-events-none fixed size-0" style={{ left: ask.at.x, top: ask.at.y }} />
			</DropdownMenuTrigger>
			<DropdownMenuContent
				ref={content}
				align="start"
				sideOffset={0}
				collisionPadding={8}
				className="context-menu max-w-[280px] min-w-[190px] text-(length:--retainnote-fs-ui)"
				// What opened it may put the keys somewhere as it does (a file's row, chosen): not a reason to close.
				onKeyDownCapture={menuKeys}
				onFocusOutside={(event) => event.preventDefault()}
				onEscapeKeyDown={() => {
					escaped.current = true;
				}}
				onCloseAutoFocus={(event) => {
					// Taken (the item may put the keys somewhere) or clicked away: they stay; Escape: back where they were.
					event.preventDefault();
					if (escaped.current) ask.returnFocus?.focus();
				}}
			>
				{searchable && (
					<div className="context-menu-search min-w-[228px] sticky top-0 z-10 mb-1 bg-popover">
						<label className="flex h-7 items-center gap-2 rounded-sm border border-input bg-(--retainnote-fill) px-2 text-muted-foreground focus-within:border-(--retainnote-focus)">
							<Search aria-hidden className="size-(--retainnote-icon-sm) flex-none" />
							<input
								ref={field}
								type="text"
								autoComplete="off"
								spellCheck={false}
								aria-label={t('搜索操作')}
								placeholder={t('搜索操作…')}
								className="w-0 min-w-0 flex-1 bg-transparent text-(length:--retainnote-fs-body) text-foreground outline-none placeholder:text-muted-foreground"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								onKeyDown={fieldKeys}
							/>
						</label>
					</div>
				)}
				{!items.length && (
					<p role="status" className="context-menu-none px-2 py-1.5 text-(length:--retainnote-fs-ui) text-muted-foreground">
						{t('没有找到')}
					</p>
				)}
				{items.map((item, at) =>
					item === 'separator' ? (
						<DropdownMenuSeparator key={at} />
					) : (
						<DropdownMenuItem
							key={at}
							// ↵ in the field takes the first found.
							className={query.trim() && at === 0 ? 'bg-accent' : undefined}
							variant={item.danger ? 'destructive' : 'default'}
							// Taken by a click only: the right button let go over it, as the menu opens under the pointer, is not one
							// (Radix takes an item a press began elsewhere and let go over).
							onPointerUp={(event) => event.preventDefault()}
							onSelect={() => {
								close();
								item.action();
							}}
						>
							{marked && <MenuMark icon={item.icon} />}
							{item.label}
							{item.hint && <DropdownMenuShortcut className="pl-4 tracking-normal">{item.hint}</DropdownMenuShortcut>}
						</DropdownMenuItem>
					),
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The menu open (common/context-menu.ts opens it), one at a time. */
export function ContextMenu() {
	const { ask } = useStore(contextMenu);
	return ask ? <Menu key={ask.round} ask={ask} /> : null;
}
