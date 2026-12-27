import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Check, Search } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuNote,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuSwitchItem,
	DropdownMenuTrigger,
} from '@retainnote/ui/dropdown-menu';
import { contextMenu, isAction, isBranch, menuActions, type MenuAction, type MenuAsk, type MenuBranch, type MenuIcon, type MenuItem } from '../common/context-menu';
import { fuzzyFilter } from '../common/fuzzy-find';
import { useStore } from '../common/store';

/** A menu this long has a field over it to find an action by name, as Notion's page menu. */
const SEARCH_FROM = 15;
/** Fingers only: the field is there to be tapped, not opening the keyboard over the menu. */
const coarse = () => window.matchMedia('(pointer: coarse)').matches;

/** How long after it opens a scroll is the page settling, not the author scrolling away (ms). */
const OPENING = 400;

/** Closed, if it is still this one (another may have opened meanwhile). */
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

const ITEM = '[role^="menuitem"]:not([data-disabled])';
const WIDTH = 'context-menu max-w-[280px] min-w-[190px] text-(length:--retainnote-fs-ui)';

/** An item's words, and at its end its key or value, its tick. */
function Words({ item, marked }: { item: MenuAction | MenuBranch; marked: boolean }) {
	return (
		<>
			{marked && <MenuMark icon={item.icon} />}
			<span className="context-menu-label min-w-0 truncate">{item.label}</span>
			{item.hint && <DropdownMenuShortcut className="max-w-[60%] flex-none pl-4 tracking-normal">{item.hint}</DropdownMenuShortcut>}
		</>
	);
}

/** An item with a menu of its own beside it. */
function Branch({ item, marked, close, escaped }: { item: MenuBranch; marked: boolean; close(): void; escaped(): void }) {
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger disabled={item.disabled} textValue={item.label}>
				<Words item={item} marked={marked} />
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className={WIDTH} onEscapeKeyDown={escaped}>
				<BranchRows items={item.items} close={close} escaped={escaped} />
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}

/** Drawn only while it is open: what it holds is made then. */
function BranchRows({ items, ...rest }: { items: MenuBranch['items']; close(): void; escaped(): void }) {
	const [made] = useState(() => (typeof items === 'function' ? items() : items));
	return <Rows items={made} {...rest} />;
}

/** The items of a menu, or of one beside it. `first`: marked as the one ↵ takes in the field. */
function Rows({ items, first = false, close, escaped }: { items: readonly MenuItem[]; first?: boolean; close(): void; escaped(): void }) {
	const [, redraw] = useState(0);
	const marked = items.some((item) => (isAction(item) || isBranch(item)) && item.icon);
	return items.map((item, at) => {
		if (item === 'separator') return <DropdownMenuSeparator key={at} />;
		if ('heading' in item) return <DropdownMenuLabel key={at}>{item.heading}</DropdownMenuLabel>;
		if ('note' in item) return <DropdownMenuNote key={at}>{[item.note].flat().map((line, index) => <div key={index}>{line}</div>)}</DropdownMenuNote>;
		if (isBranch(item)) return <Branch key={at} item={item} marked={marked} close={close} escaped={escaped} />;
		const { on } = item;
		const common = {
			disabled: item.disabled,
			textValue: item.label,
			// ↵ in the field takes the first found.
			className: first && at === 0 ? 'bg-accent' : undefined,
			// Taken by a click only: the right button let go over it, as the menu opens under the pointer, is not one
			// (Radix takes an item a press began elsewhere and let go over).
			onPointerUp: (event: PointerEvent) => event.preventDefault(),
		};
		if (on) {
			return (
				<DropdownMenuSwitchItem
					key={at}
					{...common}
					checked={on()}
					onSelect={() => {
						const again = () => redraw((round) => round + 1);
						void Promise.resolve(item.action()).finally(again);
						again();
					}}
				>
					<Words item={item} marked={marked} />
				</DropdownMenuSwitchItem>
			);
		}
		return (
			<DropdownMenuItem
				key={at}
				{...common}
				{...(item.checked === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': item.checked })}
				variant={item.danger ? 'destructive' : 'default'}
				onSelect={() => {
					close();
					item.action();
				}}
			>
				<Words item={item} marked={marked} />
				{item.checked && <Check aria-hidden className={item.hint ? 'flex-none text-foreground' : 'ml-auto flex-none text-foreground'} />}
			</DropdownMenuItem>
		);
	});
}

function Menu({ ask }: { ask: MenuAsk }) {
	const close = closer(ask.round);
	const content = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const escaped = useRef(false);
	const escape = () => {
		escaped.current = true;
	};
	const [query, setQuery] = useState('');
	const searchable = ask.options.search ?? ask.items.filter((item) => isAction(item) || isBranch(item)).length >= SEARCH_FROM;
	const found = query.trim() ? fuzzyFilter(menuActions(ask.items), query, { title: (item) => item.label }) : null;
	const firstItem = () => content.current?.querySelector<HTMLElement>(ITEM);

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
			const first = found?.[0];
			if (!first) return;
			close();
			first.action();
		}
	}

	/** On an item (the pointer puts the keys there): what is typed goes in the field; ↑ on the first goes back to it. */
	function menuKeys(event: KeyboardEvent<HTMLDivElement>): void {
		// The keys of a menu beside one come here too (React's events go up the tree, not the page).
		if (!searchable || event.target === field.current || !content.current?.contains(event.target as Node)) return;
		const typed = (event.key.length === 1 && event.key !== ' ') || event.key === 'Backspace';
		if ((typed && !event.metaKey && !event.ctrlKey && !event.altKey) || (event.key === 'ArrowUp' && event.target === firstItem())) {
			event.stopPropagation();
			if (!typed) event.preventDefault();
			field.current?.focus();
		}
	}

	// The button it is of looks pressed while it is open, and its row keeps its buttons (`data-menu-open`).
	useEffect(() => {
		ask.anchor?.setAttribute('data-menu-open', '');
		return () => ask.anchor?.removeAttribute('data-menu-open');
	}, []);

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
			// Its own, or a menu's beside it.
			if (!(event.target instanceof Element && event.target.closest('.context-menu'))) close();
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
				className={WIDTH}
				// What opened it may put the keys somewhere as it does (a file's row, chosen): not a reason to close.
				onKeyDownCapture={menuKeys}
				onFocusOutside={(event) => event.preventDefault()}
				onEscapeKeyDown={escape}
				onCloseAutoFocus={(event) => {
					// Taken (the item may put the keys somewhere) or clicked away: they stay; Escape: back where they were.
					event.preventDefault();
					if (escaped.current) ask.returnFocus?.focus();
				}}
			>
				{searchable && (
					<div className="context-menu-search min-w-[228px] sticky top-0 z-10 mb-1 bg-popover">
						<label className="flex h-7 items-center gap-2 rounded-sm border border-input bg-(--retainnote-hover) px-2 text-muted-foreground focus-within:border-(--retainnote-focus)">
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
				{found && !found.length && (
					<p role="status" className="context-menu-none px-2 py-1.5 text-(length:--retainnote-fs-ui) text-muted-foreground">
						{t('没有找到')}
					</p>
				)}
				<Rows key={found ? 'found' : 'all'} items={found ?? ask.items} first={Boolean(found)} close={close} escaped={escape} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The menu open (common/context-menu.ts opens it), one at a time. */
export function ContextMenu() {
	const { ask } = useStore(contextMenu);
	return ask ? <Menu key={ask.round} ask={ask} /> : null;
}
