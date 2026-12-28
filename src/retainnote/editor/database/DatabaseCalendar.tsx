import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ChevronLeft, ChevronRight, Plus } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { calendarColumn, cn, dayAfter, dayIn, dayNumber, endColumn, freeColumnName, locale, movedDays, spanOf, monthAfter, monthDays, rowsByDay, shownDate, TITLE, today, typeName, weekday, weekdays, weekStart, type Column, type Row, CardValue, ROW_DRAG, carriedRows, RowMore, RowTitle, useCards, useDayWrites, useRowMenu } from './DatabaseCalendar.host';
import type { Database } from './DatabaseView';

/** The most rows a day shows; with more, one less and 还有 N 条. */
const MOST = 4;
/** Where a row with no day is dropped, among the days. */
const NONE = '';

/** The calendar: by a date column there is; none, said so, with a way to add one. */
export function DatabaseCalendar({ database, rows }: { database: Database; rows: Row[] }) {
	const column = calendarColumn(database.config);
	return column ? <Calendar key={column.name} database={database} rows={rows} column={column} /> : <NoDate database={database} />;
}

/**
 * The calendar, as Notion's: a month in whole weeks, each row on its day (with a column they end on, on every day from
 * its start to its end, moved whole); ‹ 今天 › to go through the months. A day's +
 * (on hover) makes a row of that day; a row dragged to another day takes it (撤销 in the message, or ⌘Z, puts it back);
 * a day with many shows a few and how many more. The rows with no day are counted at the top right and listed there.
 * Where there is no room for seven days beside each other, the days that have rows, one under another (database.css).
 */
function Calendar({ database, rows, column }: { database: Database; rows: Row[]; column: Column }) {
	const { config } = database;
	const end = endColumn(config);
	const spanOn = (row: Row) => spanOf(row, column.name, end?.name ?? null);
	const root = useRef<HTMLDivElement>(null);
	const now = today();
	const [month, setMonth] = useState(() => now.slice(0, 7));
	/** The days showing all their rows, and whether those with none are. */
	const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
	const [noneShown, setNoneShown] = useState(false);
	/** The day a row is held over (NONE: those with none). */
	const [over, setOver] = useState<string | null>(null);
	/** The day a row was taken from (it may be on several). */
	const taken = useRef<string | null>(null);
	/** What a row put beside `row` is given: its day. */
	const like = (row: Row): Record<string, unknown> => {
		const day = dayIn(row.props[column.name]);
		return day ? { [column.name]: day } : {};
	};
	const rowMenu = useRowMenu(database, like);
	const card = useCards(database, rowMenu.ask);
	const others = config.columns.filter((each) => each.name !== column.name && each.name !== end?.name && !each.hidden);
	const shownDays = monthDays(month, weekStart(locale()));
	const { days, none } = rowsByDay(rows, column.name, end?.name ?? null, shownDays);
	const names = weekdays(0);

	// A row whose title is being typed (one just made): where it is, shown.
	const typed = database.editing?.column === TITLE && !database.editing.inPeek ? database.editing.slug : null;
	const typedRow = typed ? rows.find((row) => row.slug === typed) : undefined;
	const typedOn = typedRow && spanOn(typedRow).from;
	useEffect(() => {
		if (!typedRow) return;
		if (!typedOn) setNoneShown(true);
		else if (!shownDays.includes(typedOn)) setMonth(typedOn.slice(0, 7));
	}, [typedRow?.slug, typedOn]);

	const toggle = (day: string, on: boolean) =>
		setWhole((before) => {
			const next = new Set(before);
			if (on) next.add(day);
			else next.delete(day);
			return next;
		});
	/** The keys on a row, once it is drawn where it is now (⌘Z then its, not the text's around the database). */
	const focusRow = (slug: string) =>
		requestAnimationFrame(() => (root.current?.querySelector<HTMLElement>(`[data-calendar-row="${CSS.escape(slug)}"]`) ?? root.current)?.focus({ preventScroll: true }));

	const writes = useDayWrites(database, focusRow);
	/** A row put on another day (null: on none; both its days moved as far), said so with a way back. */
	const put = (row: Row, day: string | null) => {
		const span = spanOn(row);
		const names = [column.name, ...(end ? [end.name] : [])];
		const by = day && span.from ? dayNumber(day) - dayNumber(taken.current ?? span.from) : 0;
		if (day && span.from && !by) return;
		const next = !day ? Object.fromEntries(names.map((name) => [name, null])) : span.from ? movedDays(row, column.name, end?.name ?? null, 'all', by) : { [column.name]: day };
		if (day) toggle(day, true);
		focusRow(row.slug);
		void writes.write(row, next, day ? t('已改到 {day}', { day: shownDate(span.from ? dayAfter(span.from, by) : day) }) : t('已去掉日期'));
	};
	const place = (day: string) => ({
		onDragOver: (event: DragEvent) => {
			if (!event.dataTransfer.types.includes(ROW_DRAG)) return;
			event.preventDefault();
			if (over !== day) setOver(day);
		},
		onDragLeave: (event: DragEvent) => !event.currentTarget.contains(event.relatedTarget as Node) && setOver((held) => (held === day ? null : held)),
		onDrop: (event: DragEvent) => {
			setOver(null);
			const slug = event.dataTransfer.getData(ROW_DRAG);
			if (!slug) return;
			event.preventDefault();
			const to = day === NONE ? null : day;
			// From another database: a row of this one, on this day.
			if (database.foreign(event)) return void database.takeRows(carriedRows(event.dataTransfer), {}, { column, value: to });
			const row = rows.find((each) => each.slug === slug);
			if (row) put(row, to);
		},
	});

	const event = (row: Row, day: string | null = null) => (
		<article
			key={row.slug}
			draggable
			data-calendar-row={row.slug}
			className={cn('db-event', day && spanOn(row).from! < day && 'is-before', day && spanOn(row).to! > day && 'is-after')}
			onDragStart={(drag) => {
				taken.current = day;
				database.dragRow(drag, row);
			}}
			onDragEnd={() => setOver(null)}
			{...card(row)}
		>
			<RowTitle row={row} database={database} still={day !== null && day !== (shownDays.includes(spanOn(row).from!) ? spanOn(row).from : shownDays[0])} />
			<div className="db-event-values">
				{others.map((each) => (
					<CardValue key={each.name} column={each} value={row.props[each.name]} />
				))}
			</div>
			<RowMore row={row} like={like(row)} database={database} />
		</article>
	);
	const dayCell = (day: string) => {
		const all = days.get(day) ?? [];
		const cut = all.length > MOST && !whole.has(day);
		const shown = cut ? all.filter((row, index) => index < MOST - 1 || row.slug === typed) : all;
		const label = t('{month}月{day}日', { month: Number(day.slice(5, 7)), day: Number(day.slice(8)) });
		return (
			<section
				key={day}
				data-calendar-day={day}
				aria-label={label}
				className={cn('db-day', !day.startsWith(month) && 'is-other', day === now && 'is-today', !all.length && 'is-empty', over === day && 'is-over')}
				{...place(day)}
			>
				<header className="db-day-head">
					<span className="db-day-number">{Number(day.slice(8))}</span>
					<span className="db-day-name">
						{label} {t('周{weekday}', { weekday: names[weekday(day)]! })}
					</span>
					<button type="button" className="db-icon-button db-day-add" aria-label={t('在 {day} 新建', { day: label })} title={t('在 {day} 新建', { day: label })} data-calendar-add={day} onClick={() => void database.addRow({ [column.name]: day })}>
						<Plus aria-hidden />
					</button>
				</header>
				{shown.map((row) => event(row, day))}
				{all.length > MOST && (
					<button type="button" className="db-day-more" aria-expanded={!cut} data-calendar-more={day} onClick={() => toggle(day, cut)}>
						{cut ? t('还有 {count} 条', { count: all.length - shown.length }) : t('收起')}
					</button>
				)}
			</section>
		);
	};

	const inMonth = shownDays.some((day) => day.startsWith(month) && (days.has(day) || day === now));
	return (
		<div ref={root} className="db-calendar" data-database-calendar={month} tabIndex={-1} onKeyDown={writes.undone}>
			{rowMenu.menu}
			<div className="db-calendar-head">
				<span className="db-calendar-month" aria-live="polite">
					{t('{year}年{month}月', { year: Number(month.slice(0, 4)), month: Number(month.slice(5)) })}
				</span>
				{none.length > 0 && (
					<button type="button" className={cn('db-icon-button', over === NONE && 'is-over')} aria-expanded={noneShown} data-calendar-none onClick={() => setNoneShown(!noneShown)} {...place(NONE)}>
						{t('没有日期 {count}', { count: none.length })}
					</button>
				)}
				<button type="button" className="db-icon-button" aria-label={t('上个月')} title={t('上个月')} data-calendar-go="before" onClick={() => setMonth(monthAfter(month, -1))}>
					<ChevronLeft aria-hidden />
				</button>
				<button type="button" className="db-icon-button" data-calendar-go="today" onClick={() => setMonth(now.slice(0, 7))}>
					{t('今天')}
				</button>
				<button type="button" className="db-icon-button" aria-label={t('下个月')} title={t('下个月')} data-calendar-go="after" onClick={() => setMonth(monthAfter(month, 1))}>
					<ChevronRight aria-hidden />
				</button>
			</div>
			{noneShown && none.length > 0 && (
				<section className={cn('db-undated', over === NONE && 'is-over')} aria-label={t('没有日期的行')} data-calendar-undated {...place(NONE)}>
					{none.map((row) => event(row))}
				</section>
			)}
			<div className="db-weekdays" aria-hidden>
				{weekdays().map((name) => (
					<span key={name}>{name}</span>
				))}
			</div>
			<div className="db-days">{shownDays.map(dayCell)}</div>
			{!inMonth && <p className="db-note db-month-empty">{t('这个月没有')}</p>}
		</div>
	);
}

/** A calendar with no column of days to go by: one added here. */
function NoDate({ database }: { database: Database }) {
	const { config, change } = database;
	return (
		<div className="db-empty" data-calendar-no-date>
			<p>{t('日历按一个日期属性把每一行放到那一天，这个数据库还没有日期属性。')}</p>
			<div className="db-empty-actions">
				<button
					type="button"
					className="db-chip is-on"
					data-calendar-make-date
					onClick={() => {
						const name = freeColumnName(config, typeName('date'));
						change({ ...config, calendarBy: name, columns: [...config.columns, { name, type: 'date' }] });
					}}
				>
					{t('加一个「日期」属性')}
				</button>
			</div>
		</div>
	);
}
