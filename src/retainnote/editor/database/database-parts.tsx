import { useEffect, useMemo, useRef, useState, type ComponentProps, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, GripVertical, PropertyAi, PropertyCheckbox, PropertyDate, PropertyMulti, PropertyNumber, PropertySelect, PropertyText, PropertyTitle, PropertyUrl, Trash2, X, type IconType } from '@blog/icons/index.ts';

import { locale, t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import { COLUMN_TYPES, OPTION_COLORS, shownDate, type Column, type ColumnType, type OptionColor } from '@blog/database/config.ts';
import { weekStart } from '@blog/database/calendar.ts';

/** The pieces the database's table and board are made of: a choice's chip, a menu's rows, the pickers (choices, a day), a cell's field. */

export const TYPE_ICONS: Record<ColumnType | 'title', IconType> = {
	title: PropertyTitle,
	text: PropertyText,
	number: PropertyNumber,
	select: PropertySelect,
	multi: PropertyMulti,
	date: PropertyDate,
	checkbox: PropertyCheckbox,
	url: PropertyUrl,
	ai: PropertyAi,
};

export function typeName(type: ColumnType): string {
	return {
		text: t('文字'),
		number: t('数字'),
		select: t('单选'),
		multi: t('多选'),
		date: t('日期'),
		checkbox: t('勾选'),
		url: t('网址'),
		ai: t('AI'),
	}[type];
}

/** A menu or popover closed: the keys not taken back to what opened it (a cell, a row's title, may have them by then). */
export const keepFocus = (event: Event) => event.preventDefault();

export const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * A choice's colour, as Notion gives each one its own: one of nine (0, gray; design.css's `--retainnote-tone-*`, by database.css
 * `[data-tone]`), worked out of its name alone, so that it is the same in every view and on its row's page, and nothing more
 * is kept in the file; another given to it by hand is (the column's `colors`: toneIn).
 */
export function toneOf(option: string): number {
	let hash = 2166136261;
	for (const char of option) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0;
	return ((hash ^ (hash >>> 15)) >>> 0) % 9;
}

/** A choice's colour in its column: the one given to it by hand, else its name's. */
export function toneIn(column: Pick<Column, 'colors'>, option: string): number {
	const given = column.colors?.[option];
	return given ? OPTION_COLORS.indexOf(given) : toneOf(option);
}

/** The nine as they are listed to pick one: gray, then round the wheel, as Notion's. */
const COLORS_LISTED: OptionColor[] = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const colorName = (color: OptionColor) => ({ gray: t('灰色'), brown: t('棕色'), orange: t('橙色'), yellow: t('黄色'), green: t('绿色'), blue: t('蓝色'), purple: t('紫色'), pink: t('粉色'), red: t('红色') })[color];

/** A choice, as Notion's: a chip of its colour. `tone`: another than its name's (0, gray, for what is no choice). */
export function Pill({ children, onRemove, tone = typeof children === 'string' ? toneOf(children) : 0 }: { children: ReactNode; onRemove?(): void; tone?: number }) {
	return (
		<span className="db-pill" data-tone={tone}>
			<span className="db-pill-text">{children}</span>
			{onRemove && (
				<button type="button" className="db-pill-x" aria-label={t('去掉')} onClick={onRemove}>
					<X aria-hidden />
				</button>
			)}
		</span>
	);
}

/**
 * ↑↓ through a menu's rows, as in Notion's menus (from its field too, where they do nothing else): not what is
 * already taken (the choices' own ↑↓), nor from a `<select>` or several lines of words, nor in one popped up from it.
 */
function throughRows(event: KeyboardEvent<HTMLElement>): void {
	if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.defaultPrevented || event.nativeEvent.isComposing) return;
	const from = event.target as HTMLElement;
	if (!event.currentTarget.contains(from) || from.matches('select, textarea')) return;
	const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('button.db-menu-row, button.db-layout')];
	if (!rows.length) return;
	event.preventDefault();
	const at = rows.indexOf(from.closest<HTMLElement>('button')!);
	const next = event.key === 'ArrowDown' ? (at + 1) % rows.length : at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length;
	rows[next]!.focus();
}

/** A popover of the database's (its look: database.css `.db-pop`). */
export function Pop({
	trigger,
	children,
	open,
	onOpenChange,
	align = 'start',
	width,
	className,
	side,
	offset = 4,
	restore,
}: {
	trigger: ReactNode;
	children: ReactNode;
	open?: boolean;
	onOpenChange?(open: boolean): void;
	align?: 'start' | 'center' | 'end';
	width?: number;
	className?: string;
	side?: 'bottom' | 'top' | 'right' | 'left';
	offset?: number;
	/** Closed with Esc and the keys nowhere: where they go (else back to what opened it). */
	restore?(): void;
}) {
	const opener = useRef<HTMLButtonElement>(null);
	const escaped = useRef(false);
	/** Closed: the keys not taken from what has them by then (a cell typed in); given up with Esc, not left nowhere. */
	const closed = (event: Event) => {
		event.preventDefault();
		const given = escaped.current;
		escaped.current = false;
		if (!given || (document.activeElement && document.activeElement !== document.body)) return;
		if (restore) restore();
		else opener.current?.focus({ preventScroll: true });
	};
	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger ref={opener} asChild>
				{trigger}
			</PopoverTrigger>
			<PopoverContent align={align} side={side} sideOffset={offset} collisionPadding={8} onEscapeKeyDown={() => void (escaped.current = true)} onCloseAutoFocus={closed} onKeyDown={throughRows} className={cn('db-pop', className)} style={width ? { width } : undefined}>
				{children}
			</PopoverContent>
		</Popover>
	);
}

/** A menu's row: an icon (or `lead`: a colour), what it does, a note at the end (what is chosen now). */
export function MenuRow({
	icon: Icon,
	lead,
	children,
	note,
	onClick,
	danger,
	active,
	...rest
}: {
	icon?: IconType;
	lead?: ReactNode;
	children: ReactNode;
	note?: ReactNode;
	onClick?(): void;
	danger?: boolean;
	active?: boolean;
} & Record<`data-${string}`, string | boolean | undefined>) {
	return (
		<button type="button" className={cn('db-menu-row', danger && 'is-danger', active && 'is-active')} onClick={onClick} {...rest}>
			{Icon ? <Icon aria-hidden className="db-menu-icon" /> : <span className="db-menu-icon">{lead}</span>}
			<span className="db-menu-label">{children}</span>
			{note !== undefined && <span className="db-menu-note">{note}</span>}
		</button>
	);
}

/** One of a few, picked from the system's list (a sort's column and way, how a filter compares). */
export function Choose({ className, ...rest }: ComponentProps<'select'>) {
	return (
		<span className={cn('db-choose', className)}>
			<select className="db-select" {...rest} />
			<ChevronDown aria-hidden />
		</span>
	);
}

export const MenuLine = () => <div className="db-menu-line" />;

/** The head of a menu's page gone to from another: ‹ back, its name. */
export function MenuHead({ title, back }: { title: ReactNode; back(): void }) {
	return (
		<div className="db-panel-head">
			<button type="button" className="db-icon-button" aria-label={t('返回')} data-database-menu-back onClick={back}>
				<ChevronLeft aria-hidden />
			</button>
			<span className="db-panel-title">{title}</span>
		</div>
	);
}

/** The kinds a column can be, to pick one (a column added, its kind changed); those typed for, only. */
export function TypeList({ pick, chosen }: { pick(type: ColumnType): void; chosen?: ColumnType }) {
	const [query, setQuery] = useState('');
	const shownTypes = COLUMN_TYPES.filter((type) => !query.trim() || typeName(type).includes(query.trim()) || type.includes(query.trim().toLowerCase()));
	return (
		<div className="db-menu">
			<input
				className="db-field"
				autoFocus
				placeholder={t('找一种属性')}
				value={query}
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => event.key === 'Enter' && shownTypes[0] && pick(shownTypes[0])}
				data-database-type-search
			/>
			<div className="db-menu-caption">{t('属性类型')}</div>
			{shownTypes.map((type) => (
				<MenuRow key={type} icon={TYPE_ICONS[type]} onClick={() => pick(type)} active={type === chosen} note={type === chosen ? <Check aria-hidden /> : undefined} data-database-column-type={type}>
					{typeName(type)}
				</MenuRow>
			))}
		</div>
	);
}

/** A field over a cell (words, a number, an address), as wide as the cell or wider: ↩ or leaving keeps it, Esc gives it up. */
/**
 * A cell's text being typed: Enter keeps it (⇧Enter a new line), Esc lets it go, Tab keeps it and goes on (`how`).
 * `initial`: what it starts with instead of its value (a key typed on the cell chosen, as in a spreadsheet).
 */
export function CellField({ value, numeric, initial, done }: { value: string; numeric?: boolean; initial?: string; done(value: string | null, how?: 'enter' | 'tab' | 'back-tab' | 'escape' | 'blur'): void }) {
	const field = useRef<HTMLTextAreaElement>(null);
	const finished = useRef(false);
	const finish = (next: string | null, how: 'enter' | 'tab' | 'back-tab' | 'escape' | 'blur') => {
		if (finished.current) return;
		finished.current = true;
		done(next, how);
	};
	const fit = () => {
		const area = field.current;
		if (!area) return;
		area.style.height = '0px';
		area.style.height = `${area.scrollHeight}px`;
	};
	useEffect(() => {
		const area = field.current;
		if (!area) return;
		area.focus();
		area.setSelectionRange(area.value.length, area.value.length);
		fit();
	}, []);
	return (
		<textarea
			ref={field}
			data-database-input
			rows={1}
			inputMode={numeric ? 'decimal' : undefined}
			className={cn('db-cell-field', numeric && 'is-number')}
			defaultValue={initial ?? value}
			onInput={fit}
			onBlur={(event) => finish(event.target.value, 'blur')}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing) return;
				if (event.key === 'Enter' && !event.shiftKey) {
					event.preventDefault();
					finish(event.currentTarget.value, 'enter');
				} else if (event.key === 'Tab') {
					event.preventDefault();
					finish(event.currentTarget.value, event.shiftKey ? 'back-tab' : 'tab');
				} else if (event.key === 'Escape') {
					event.preventDefault();
					finish(null, 'escape');
				}
			}}
		/>
	);
}

const OPTION_DRAG = 'text/x-retainnote-option';
/** Whether a drag over a line is over its lower half (to go after it, not before). */
export function belowMiddle(event: DragEvent): boolean {
	const box = event.currentTarget.getBoundingClientRect();
	return event.clientY > box.top + box.height / 2;
}

/**
 * Choosing (单选, 多选), as Notion's: those chosen at the top (× takes one away), a field to type in; below, the
 * choices there are (typed for, only), and「新建」the one typed when it is not among them. Each choice's ⋯: renamed, given
 * another colour, taken away (from the column, and the rows that have it).
 */
export function OptionPicker({
	column,
	chosen,
	set,
	addOption,
	renameOption,
	colorOption,
	removeOption,
	moveOption,
}: {
	column: Column;
	chosen: string[];
	set(next: string[]): void;
	addOption(option: string): void;
	/** Where the choices may be changed (the table, not a row's page): their ⋯. */
	renameOption?(from: string, to: string): void;
	colorOption?(option: string, color: OptionColor): void;
	removeOption?(option: string): void;
	/** Its ⋮⋮ dragged: put before or after another (the order they are sorted by, the board's lists too). */
	moveOption?(option: string, target: string, after: boolean): void;
}) {
	const [drop, setDrop] = useState<{ option: string; after: boolean } | null>(null);
	const over = (option: string) => (event: DragEvent) => {
		if (!event.dataTransfer.types.includes(OPTION_DRAG)) return;
		event.preventDefault();
		const after = belowMiddle(event);
		if (drop?.option !== option || drop.after !== after) setDrop({ option, after });
	};
	const [typed, setTyped] = useState('');
	const [at, setAt] = useState(0);
	const many = column.type === 'multi';
	const options = column.options ?? [];
	const query = typed.trim();
	const matching = options.filter((option) => !query || option.toLocaleLowerCase('zh-CN').includes(query.toLocaleLowerCase('zh-CN')));
	const creating = query && !options.includes(query);
	const choices = [...matching, ...(creating ? [query] : [])];
	useEffect(() => setAt(0), [typed]);
	const pick = (option: string) => {
		if (!options.includes(option)) addOption(option);
		if (many) set(chosen.includes(option) ? chosen.filter((each) => each !== option) : [...chosen, option]);
		else set(chosen[0] === option ? [] : [option]);
		setTyped('');
	};
	return (
		<div className="db-options">
			<div className="db-options-top">
				{chosen.map((option) => (
					<Pill key={option} tone={toneIn(column, option)} onRemove={() => set(chosen.filter((each) => each !== option))}>
						{option}
					</Pill>
				))}
				<input
					data-database-new-option
					autoFocus
					className="db-options-input"
					placeholder={chosen.length ? '' : t('选一个，或写一个新的')}
					value={typed}
					onChange={(event) => setTyped(event.target.value)}
					onKeyDown={(event) => {
						if (event.nativeEvent.isComposing) return;
						if (event.key === 'ArrowDown') {
							event.preventDefault();
							setAt((now) => Math.min(now + 1, choices.length - 1));
						} else if (event.key === 'ArrowUp') {
							event.preventDefault();
							setAt((now) => Math.max(now - 1, 0));
						} else if (event.key === 'Enter') {
							event.preventDefault();
							const option = choices[at];
							if (option) pick(option);
						} else if (event.key === 'Backspace' && !typed && chosen.length) {
							set(chosen.slice(0, -1));
						}
					}}
				/>
			</div>
			<div className="db-menu">
				<div className="db-menu-caption">{options.length ? (many ? t('选几个，或新建一个') : t('选一个，或新建一个')) : t('写一个，按 ↩ 新建')}</div>
				{matching.map((option, index) => (
					<div
						key={option}
						className={cn('db-option-row', index === at && 'is-at', drop?.option === option && (drop.after ? 'is-drop-after' : 'is-drop-before'))}
						onMouseEnter={() => setAt(index)}
						draggable={Boolean(moveOption)}
						onDragStart={(event) => {
							event.dataTransfer.setData(OPTION_DRAG, option);
							event.dataTransfer.effectAllowed = 'move';
						}}
						onDragOver={over(option)}
						onDragLeave={() => setDrop(null)}
						onDragEnd={() => setDrop(null)}
						onDrop={(event) => {
							const moved = event.dataTransfer.getData(OPTION_DRAG);
							setDrop(null);
							if (!moved) return;
							event.preventDefault();
							moveOption?.(moved, option, belowMiddle(event));
						}}
					>
						<button type="button" className="db-option-pick" data-database-option={option} onClick={() => pick(option)}>
							{moveOption && <GripVertical aria-hidden className="db-option-grip" />}
							<Pill tone={toneIn(column, option)}>{option}</Pill>
							<span className="db-grow" />
							{chosen.includes(option) && <Check aria-hidden className="db-option-check" />}
						</button>
						{renameOption && colorOption && removeOption && <OptionMenu className="db-option-more" option={option} column={column} rename={(to) => renameOption(option, to)} color={(color) => colorOption(option, color)} remove={() => removeOption(option)} />}
					</div>
				))}
				{creating && (
					<button
						type="button"
						className={cn('db-option-row db-option-create', at === matching.length && 'is-at')}
						onMouseEnter={() => setAt(matching.length)}
						onClick={() => pick(query)}
						data-database-create-option
					>
						<span className="db-menu-note">{t('新建')}</span>
						<Pill>{query}</Pill>
					</button>
				)}
			</div>
		</div>
	);
}

/**
 * A choice's ⋯ (in the list to choose from, on its list of the board, on its group in the table), as Notion's: its name
 * typed at the top, taken away (asked first: the rows lose it), its colour.
 */
export function OptionMenu({ className, side = 'right', ...editor }: { className?: string; side?: 'right' | 'bottom' } & Omit<OptionEditing, 'close'>) {
	const [open, setOpen] = useState(false);
	return (
		<Pop
			open={open}
			onOpenChange={setOpen}
			side={side}
			width={220}
			trigger={
				<button type="button" className={cn('db-icon-button', className)} aria-label={t('这个选项…')} data-database-option-menu={editor.option}>
					<Ellipsis aria-hidden />
				</button>
			}
		>
			<OptionEditor {...editor} close={() => setOpen(false)} />
		</Pop>
	);
}

type OptionEditing = { option: string; column: Column; rename(to: string): void; color(color: OptionColor): void; remove(): void; close(): void };

function OptionEditor({ option, column, rename, color, remove, close }: OptionEditing) {
	const [asking, setAsking] = useState(false);
	const [name, setName] = useState(option);
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.select(), []);
	// Its name, kept as the menu closes (however it does); not of one taken away.
	const gone = useRef(false);
	const latest = useRef({ name, rename, taken: column.options ?? [] });
	latest.current = { name, rename, taken: column.options ?? [] };
	useEffect(
		() => () => {
			const { name, rename, taken } = latest.current;
			const to = name.trim();
			if (!gone.current && to && to !== option && !taken.includes(to)) rename(to);
		},
		[],
	);
	if (asking) {
		return (
			<div className="db-menu">
				<p className="db-menu-text">{t('删除选项「{name}」？有它的行里也会去掉（各页改之前都存了历史版本）。', { name: option })}</p>
				<MenuRow
					icon={Trash2}
					danger
					onClick={() => {
						gone.current = true;
						close();
						remove();
					}}
					data-database-confirm-delete-option
				>
					{t('删除')}
				</MenuRow>
				<MenuRow onClick={() => setAsking(false)}>{t('取消')}</MenuRow>
			</div>
		);
	}
	const tone = toneIn(column, option);
	return (
		<div className="db-menu">
			<input
				ref={field}
				className="db-field"
				aria-label={t('选项的名字')}
				value={name}
				autoFocus
				onChange={(event) => setName(event.target.value)}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing || event.key !== 'Enter') return;
					event.preventDefault();
					close();
				}}
				data-database-option-name
			/>
			<MenuRow icon={Trash2} danger onClick={() => setAsking(true)} data-database-delete-option>
				{t('删除')}
			</MenuRow>
			<MenuLine />
			<div className="db-menu-caption">{t('颜色')}</div>
			{COLORS_LISTED.map((each) => {
				const index = OPTION_COLORS.indexOf(each);
				return (
					<MenuRow key={each} lead={<span className="db-swatch" data-tone={index} />} note={index === tone ? <Check aria-hidden /> : null} onClick={() => color(each)} data-database-option-color={each}>
						{colorName(each)}
					</MenuRow>
				);
			})}
		</div>
	);
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** The days of the week, from the one it starts with in the language spoken. */
export const weekdays = (first = weekStart(locale())) => {
	const names = [t('日'), t('一'), t('二'), t('三'), t('四'), t('五'), t('六')];
	return [...names.slice(first), ...names.slice(0, first)];
};

/** A day picked: typed (2026-10-20), or on a month's calendar (Monday first in Chinese: weekStart); 清除 leaves none. */
export function DatePicker({ value, set }: { value: string; set(next: string | null): void }) {
	const today = dayOf(new Date());
	const initial = /^\d{4}-\d{2}-\d{2}$/u.test(value) ? value : today;
	const [month, setMonth] = useState(() => new Date(Number(initial.slice(0, 4)), Number(initial.slice(5, 7)) - 1, 1));
	const [typed, setTyped] = useState(value);
	const days = useMemo(() => {
		const first = new Date(month.getFullYear(), month.getMonth(), 1);
		const start = new Date(first);
		start.setDate(1 - ((first.getDay() - weekStart(locale()) + 7) % 7));
		return Array.from({ length: 42 }, (_, index) => {
			const day = new Date(start);
			day.setDate(start.getDate() + index);
			return day;
		});
	}, [month]);
	const move = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));
	return (
		<div className="db-date">
			<input
				className="db-field"
				data-database-date-input
				placeholder="2026-10-20"
				value={typed}
				onChange={(event) => setTyped(event.target.value)}
				onKeyDown={(event) => {
					if (event.key !== 'Enter') return;
					const text = typed.trim();
					if (!text) set(null);
					else if (/^\d{4}-\d{2}-\d{2}$/u.test(text)) set(text);
				}}
			/>
			<div className="db-date-head">
				<span className="db-date-month">
					{t('{year}年{month}月', {
						year: month.getFullYear(),
						month: month.getMonth() + 1,
					})}
				</span>
				<button type="button" className="db-icon-button" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
					{t('今天')}
				</button>
				<button type="button" className="db-icon-button" aria-label={t('上个月')} onClick={() => move(-1)}>
					<ChevronLeft aria-hidden />
				</button>
				<button type="button" className="db-icon-button" aria-label={t('下个月')} onClick={() => move(1)}>
					<ChevronRight aria-hidden />
				</button>
			</div>
			<div className="db-date-grid">
				{weekdays().map((day) => (
					<span key={day} className="db-date-weekday">
						{day}
					</span>
				))}
				{days.map((day) => {
					const key = dayOf(day);
					return (
						<button
							key={key}
							type="button"
							data-day={key}
							className={cn('db-date-day', day.getMonth() !== month.getMonth() && 'is-other', key === today && 'is-today', key === value && 'is-chosen')}
							onClick={() => set(key)}
						>
							{day.getDate()}
						</button>
					);
				})}
			</div>
			<MenuLine />
			<MenuRow icon={X} onClick={() => set(null)}>
				{t('清除')}
			</MenuRow>
		</div>
	);
}

/** A day as a cell shows it. */
export const DateText = ({ value }: { value: unknown }) => <span className="db-date-text">{shownDate(value)}</span>;
