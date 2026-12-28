import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, PanelLeft, Plus, TriangleAlert } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import {
	askedFor, boardLists, calendarColumn, cn, dayAt, dayIn, DAY_WIDTH, dayNumber, endColumn, FIRST_DAY, freeColumnName, LAST_DAY, locale, movedDays, shown, shownDate, spanOf, stretches,
	TIMELINE_SCALES, TITLE, today, weekday, weekdays, weekStart, type Column, type Row, type Span, type TimelineScale,
	CardValue, carriedRows, EndChoices, GroupName, MenuRow, Pop, ROW_DRAG, RowMore, RowTitle, useCards, useDayWrites, useRowMenu,
} from './DatabaseTimeline.host';
import type { Database } from './DatabaseView';

/** How wide what is scrolled is (px): far from the end of it, its days are begun anew around those seen (so there is no end). */
const CANVAS = 1_200_000;
const NEAR_END = 6000;
/** What is drawn beside what is seen: days by the chunk (px), lines by a few at once, and more each way (each time something is put in the page costs a look at all its styles). */
const CHUNK = 800;
const LINES = 8;
const MORE_LINES = 8;
const TITLES_WIDTH = 220;
const TITLES_WIDTH_NARROW = 150;
const NARROW = 560;
/** Held this near an edge, a bar dragged scrolls (px). */
const EDGE = 44;
/** The keys' changes of a row, one after another, written together after this long (ms). */
const KEYS_REST = 500;

const scaleName = (scale: TimelineScale) => ({ week: t('周'), month: t('月'), quarter: t('季'), year: t('年') })[scale];
const shortDay = (day: string) => t('{month}月{day}日', { month: Number(day.slice(5, 7)), day: Number(day.slice(8)) });
const matches = (query: string) => window.matchMedia(query).matches;

/** The timeline: by the date columns there are; none, said so, with a way to add both. */
export function DatabaseTimeline({ database, rows }: { database: Database; rows: Row[] }) {
	const start = calendarColumn(database.config);
	return start ? <Timeline key={start.name} database={database} rows={rows} start={start} end={endColumn(database.config)} /> : <NoDates database={database} />;
}

/** A line across: a row's, a group's head, or the one a new row is made on. All of one height. */
type Line = { key: string; kind: 'row'; row: Row } | { key: string; kind: 'group'; value: string | null; count: number; shut: boolean } | { key: string; kind: 'new'; given: Record<string, unknown> };
/** Days being given to a line (dragged, by the keys), not written yet: what its columns would have. */
type Draft = { key: string; days: Record<string, string> };

/**
 * The timeline, as Notion's: the days along the top, a line for each row, its bar from its start to its end. A bar
 * dragged moves (both days), by an end changes that one; the keys the same (← →, with ⇧ its end); 撤销 or ⌘Z puts it
 * back. On a line with no days, a press or a drag gives it some. What is out of sight has an arrow to it; what is not
 * right with a row's days is said on its line, and counted at the top.
 *
 * Only the lines and days in sight are drawn. A day's place is reckoned from `origin`, the first day of what is
 * scrolled; near the end of that, `anchor` moves and the scrolling with it (the layout effect), the days seen staying.
 */
function Timeline({ database, rows, start, end }: { database: Database; rows: Row[]; start: Column; end: Column | null }) {
	const { config, change } = database;
	const scale = config.timelineScale ?? 'month';
	const px = DAY_WIDTH[scale];
	const now = today();
	const root = useRef<HTMLDivElement>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const lineHeight = useMemo(() => (matches('(pointer: coarse)') ? 44 : 36), []);

	const [box, setBox] = useState({ width: 0, height: 0 });
	const narrow = box.width > 0 && box.width < NARROW;
	/** Where there is little room, the titles are folded till asked for (here only, not kept). */
	const [asked, setAsked] = useState(false);
	const titles = narrow ? asked : config.timelineTitles !== false;
	const side = titles ? (narrow ? TITLES_WIDTH_NARROW : TITLES_WIDTH) : 0;

	// The days: which one is at the left of what is scrolled.
	const [anchor, setAnchor] = useState(() => dayNumber(now));
	const count = Math.floor(CANVAS / px);
	const originFor = (day: number) => Math.max(FIRST_DAY, Math.min(LAST_DAY + 1 - count, Math.floor(day - count / 2)));
	const origin = originFor(anchor);
	const placed = useRef<{ origin: number; px: number; side: number } | null>(null);
	/** The day to be at the left of what is seen once drawn (null: the one there is now). */
	const aim = useRef<number | null>(null);
	const leftDay = () => (placed.current && scroller.current ? placed.current.origin + scroller.current.scrollLeft / placed.current.px : dayNumber(now));
	useLayoutEffect(() => {
		const at = scroller.current!;
		const was = placed.current;
		const wide = at.clientWidth - side;
		let left = aim.current ?? (was ? leftDay() : dayNumber(now) - (wide * 0.3) / px);
		// At another scale: the day in the middle stays there.
		if (aim.current === null && was && was.px !== px) left += (at.clientWidth - was.side) / was.px / 2 - wide / px / 2;
		aim.current = null;
		placed.current = { origin, px, side };
		if ((left < origin || left + wide / px > origin + count) && originFor(Math.round(left)) !== origin) {
			aim.current = left;
			return setAnchor(Math.round(left));
		}
		at.scrollLeft = (left - origin) * px;
	}, [origin, px, side]);

	useLayoutEffect(() => {
		const at = scroller.current!;
		const measure = () => setBox((before) => (before.width === at.clientWidth && before.height === at.clientHeight ? before : { width: at.clientWidth, height: at.clientHeight }));
		measure();
		const sizes = new ResizeObserver(measure);
		sizes.observe(at);
		return () => sizes.disconnect();
	}, []);

	// The lines: the rows, or (grouped) each group's under its head, and one more to make a row on.
	const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
	const groupColumn = config.tableGroup ? (config.columns.find((column) => column.name === config.tableGroup) ?? null) : null;
	const lines = useMemo((): Line[] => {
		const line = (row: Row): Line => ({ key: row.slug, kind: 'row', row });
		if (!groupColumn) return [...rows.map(line), { key: '+', kind: 'new', given: {} }];
		return boardLists(rows, { ...config, group: groupColumn.name })
			.filter((group) => group.value !== null || group.rows.length)
			.flatMap((group): Line[] => {
				const key = `:${group.value ?? ''}`;
				const shut = folded.has(key);
				const given = group.value === null ? {} : { [groupColumn.name]: groupColumn.type === 'checkbox' ? group.value === 'true' : group.value };
				return [{ key, kind: 'group', value: group.value, count: group.rows.length, shut }, ...(shut ? [] : [...group.rows.map(line), { key: `+${key}`, kind: 'new' as const, given }])];
			});
	}, [rows, folded, groupColumn, config]);
	const spans = useMemo(() => new Map(rows.map((row) => [row.slug, spanOf(row, start.name, end?.name ?? null)])), [rows, start.name, end?.name]);

	const [draft, setDraft] = useState<Draft | null>(null);
	const [dragging, setDragging] = useState(false);
	const drawings = useRef(new Map<string, { from: unknown[]; drawing: ReactNode }>());
	/** Where a line would get a day, pointed at; where a row dragged would go. */
	const [ghost, setGhost] = useState<{ key: string; day: string } | null>(null);
	const [over, setOver] = useState<{ row: string; after: boolean; day: string | null } | null>(null);
	/** A line drawn though out of sight: the one with the keys. */
	const [held, setHeld] = useState<string | null>(null);
	const spanNow = (line: Line): Span | null => {
		if (line.kind === 'group') return null;
		const props = line.kind === 'row' ? line.row.props : {};
		if (draft?.key === line.key) return spanOf({ props: { ...props, ...draft.days } }, start.name, end?.name ?? null);
		return line.kind === 'row' ? spans.get(line.key)! : null;
	};

	// What is drawn: the chunks of days, and the lines, in sight and a little more.
	const [seen, setSeen] = useState({ x: 0, y: 0 });
	const typed = database.editing?.column === TITLE && !database.editing.inPeek ? database.editing.slug : null;
	const first = Math.max(0, seen.y - MORE_LINES);
	const last = seen.y + Math.ceil(box.height / lineHeight) + LINES + MORE_LINES;
	const drawn = lines.flatMap((line, index) => ((index >= first && index <= last) || line.key === held || line.key === typed || line.key === draft?.key ? [{ line, index }] : []));
	/** The bars out of sight, each to which side: found as it is scrolled, drawn again only when it changes. */
	const [away, setAway] = useState('[]');
	const awayTo = useMemo(() => new Map(JSON.parse(away) as Array<[string, 'before' | 'after']>), [away]);
	const measure = () => {
		const at = scroller.current;
		if (!at || !placed.current) return;
		const next = { x: Math.floor(at.scrollLeft / CHUNK), y: Math.floor(at.scrollTop / lineHeight / LINES) * LINES };
		setSeen((before) => (before.x === next.x && before.y === next.y ? before : next));
		const left = leftDay();
		const right = left + (at.clientWidth - placed.current.side) / placed.current.px;
		const found: Array<[string, string]> = [];
		for (const { line } of drawn) {
			const span = spanNow(line);
			if (!span?.from) continue;
			if (dayNumber(span.to) + 1 <= left + 0.05) found.push([line.key, 'before']);
			else if (dayNumber(span.from) >= right - 0.05) found.push([line.key, 'after']);
		}
		setAway(JSON.stringify(found));
	};
	useLayoutEffect(measure);
	const scrolled = () => {
		const at = scroller.current!;
		if ((at.scrollLeft < NEAR_END || at.scrollLeft > at.scrollWidth - at.clientWidth - NEAR_END) && originFor(Math.round(leftDay())) !== placed.current?.origin) setAnchor(Math.round(leftDay()));
		measure();
	};

	/** What is scrolled brought to where `left` is the day at its left; there at once when it is far, or motion is not wanted. */
	const goTo = (left: number) => {
		const at = scroller.current!;
		const wide = (at.clientWidth - side) / px;
		const day = Math.max(FIRST_DAY, Math.min(LAST_DAY + 1 - wide, left));
		if (day < origin || day + wide > origin + count) {
			aim.current = day;
			return setAnchor(Math.round(day));
		}
		const to = (day - origin) * px;
		at.scrollTo({ left: to, behavior: Math.abs(to - at.scrollLeft) > 4 * at.clientWidth || matches('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth' });
	};
	const wideDays = () => (scroller.current!.clientWidth - side) / px;
	/** A bar brought in sight, if none of it is. */
	const reveal = (span: Span | null | undefined) => {
		if (!span?.from) return;
		const left = leftDay();
		if (dayNumber(span.to) + 1 > left && dayNumber(span.from) < left + wideDays()) return;
		goTo(dayNumber(span.from) - wideDays() * 0.2);
	};
	const revealLine = (key: string) => {
		const at = scroller.current!;
		const top = lines.findIndex((line) => line.key === key) * lineHeight;
		const room = at.clientHeight - headHeight - lineHeight;
		if (top >= 0 && top < at.scrollTop) at.scrollTop = top;
		else if (top > at.scrollTop + room) at.scrollTop = top - room;
	};
	/** The keys on a row's bar (or, it has none, on what says so), once it is drawn. */
	const focusRow = (slug: string) => {
		setHeld(slug);
		revealLine(slug);
		const put = (tries: number) => {
			const at = root.current?.querySelector<HTMLElement>(`[data-timeline-row="${CSS.escape(slug)}"] [data-timeline-keys]`);
			if (at) at.focus({ preventScroll: true });
			else if (tries > 0) requestAnimationFrame(() => put(tries - 1));
		};
		requestAnimationFrame(() => put(5));
	};

	// A row just made, its title being typed: in sight.
	useEffect(() => {
		if (!typed || !lines.some((line) => line.key === typed)) return;
		revealLine(typed);
		reveal(spans.get(typed));
	}, [typed, typed !== null && spans.has(typed)]);

	const writes = useDayWrites(database, focusRow);
	const latest = useRef({ rows, end });
	latest.current = { rows, end };
	const save = (slug: string, days: Record<string, string>) => {
		setDraft(null);
		const row = latest.current.rows.find((each) => each.slug === slug);
		if (!row) return;
		const span = spanOf({ props: { ...row.props, ...days } }, start.name, latest.current.end?.name ?? null);
		void writes.write(row, days, span.from ? (span.from === span.to ? t('已改到 {day}', { day: shownDate(span.from) }) : t('已改到 {from} – {to}', { from: shownDate(span.from), to: shownDate(span.to) })) : '');
	};

	// By the keys: shown at once, written together once they rest.
	const keyed = useRef<{ slug: string; days: Record<string, string>; timer: number } | null>(null);
	const settle = useRef(() => {});
	settle.current = () => {
		const waiting = keyed.current;
		if (!waiting) return;
		window.clearTimeout(waiting.timer);
		keyed.current = null;
		save(waiting.slug, waiting.days);
	};
	useEffect(() => () => settle.current(), []);
	const moveBy = (row: Row, part: 'all' | 'to', by: number) => {
		if (keyed.current && keyed.current.slug !== row.slug) settle.current();
		const had = keyed.current?.days ?? {};
		if (keyed.current) window.clearTimeout(keyed.current.timer);
		const as = { props: { ...row.props, ...had } };
		const none = !spanOf(as, start.name, end?.name ?? null).from;
		const moved = !none ? movedDays(as, start.name, end?.name ?? null, part, by) : { [start.name]: now };
		const days = { ...had, ...moved };
		if (!Object.keys(days).length) return;
		keyed.current = { slug: row.slug, days, timer: window.setTimeout(() => settle.current(), KEYS_REST) };
		setDraft({ key: row.slug, days });
		// (A bar now, where what said there was none had the keys.)
		if (none) focusRow(row.slug);
		reveal(spanOf({ props: { ...row.props, ...days } }, start.name, end?.name ?? null));
	};

	/** What a row put beside `row` is given: its days, its group's choice. */
	const like = (row: Row): Record<string, unknown> => {
		const names = [start.name, ...(end ? [end.name] : [])];
		return {
			...Object.fromEntries(names.flatMap((name) => (dayIn(row.props[name]) ? [[name, dayIn(row.props[name])]] : []))),
			...(groupColumn && row.props[groupColumn.name] !== undefined ? { [groupColumn.name]: row.props[groupColumn.name] } : {}),
		};
	};
	const rowMenu = useRowMenu(database, like);
	const card = useCards(database, rowMenu.ask);
	const keysOf = (row: Row) => {
		const common = card(row);
		return {
			...common,
			onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
				if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
				const [by, down] = [{ ArrowLeft: -1, ArrowRight: 1 }[event.key], { ArrowUp: -1, ArrowDown: 1 }[event.key]];
				if (by) {
					event.preventDefault();
					return moveBy(row, event.shiftKey ? 'to' : 'all', by);
				}
				if (down) {
					event.preventDefault();
					const all = lines.filter((line) => line.kind === 'row');
					const next = all[all.findIndex((line) => line.key === row.slug) + down];
					if (next) focusRow(next.key);
					return;
				}
				if (event.key === 'Enter') settle.current();
				common.onKeyDown(event);
			},
		};
	};

	const add = (days: Record<string, string> | null, given: Record<string, unknown>) => void database.addRow({ ...(days ?? { [start.name]: now, ...askedFor(config) }), ...given });

	/** The day under `x` on the screen; null: over the titles. */
	const dayUnder = (x: number): string | null => {
		const at = scroller.current!.getBoundingClientRect();
		return x < at.left + side ? null : dayAt(leftDay() + (x - at.left - side) / px);
	};
	const swallow = useRef(false);
	const letGo = useRef<(() => void) | null>(null);
	useEffect(() => () => letGo.current?.(), []);
	/**
	 * A press with the mouse (or a pen; a finger scrolls): let go of without moving, a line with no days gets that one;
	 * dragged, `daysTo` the day under the pointer (and how many from the one pressed) says what its columns have.
	 */
	const press = (event: ReactPointerEvent, line: Line, daysTo: (from: string, to: string, by: number) => Record<string, string>, clicked?: (days: Record<string, string>) => void) => {
		if (event.button !== 0 || event.pointerType === 'touch' || (event.target as Element).closest('button, input, textarea, .db-card-more')) return;
		event.stopPropagation();
		settle.current();
		setGhost(null);
		const from = { x: event.clientX, left: leftDay(), day: dayUnder(event.clientX) ?? dayAt(leftDay()) };
		let x = event.clientX;
		let moving = false;
		let days: Record<string, string> = {};
		let frame = 0;
		const follow = () => {
			const by = Math.round((x - from.x) / px + leftDay() - from.left);
			const next = daysTo(from.day, dayUnder(x) ?? dayAt(leftDay()), by);
			if (JSON.stringify(next) === JSON.stringify(days)) return;
			days = next;
			setDraft({ key: line.key, days });
		};
		const pull = () => {
			const at = scroller.current;
			if (!at) return;
			const edges = at.getBoundingClientRect();
			const [before, after] = [edges.left + side + EDGE - x, x - (edges.left + at.clientWidth - EDGE)];
			const speed = before > 0 ? -Math.min(before, EDGE) : after > 0 ? Math.min(after, EDGE) : 0;
			if (speed) {
				at.scrollLeft += speed / 3;
				follow();
			}
			frame = requestAnimationFrame(pull);
		};
		const move = (moved: PointerEvent) => {
			x = moved.clientX;
			if (!moving) {
				if (Math.abs(x - from.x) < 4) return;
				moving = true;
				setDragging(true);
				frame = requestAnimationFrame(pull);
			}
			follow();
		};
		const done = (kept: boolean) => {
			letGo.current = null;
			cancelAnimationFrame(frame);
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', cancel);
			window.removeEventListener('blur', cancel);
			window.removeEventListener('keydown', escape, true);
			window.removeEventListener('dragstart', still, true);
			setDragging(false);
			if (moving) {
				// (The click that comes of it is not one on the bar.)
				swallow.current = true;
				window.setTimeout(() => (swallow.current = false));
			}
			if (!kept || (!moving && !clicked)) return setDraft(null);
			const given = moving ? days : daysTo(from.day, from.day, 0);
			if (clicked) {
				setDraft(null);
				clicked(given);
			} else save(line.key, given);
		};
		const up = () => done(true);
		const cancel = () => done(false);
		// (A picture or a link on the bar is not taken out of it.)
		const still = (drag: globalThis.DragEvent) => drag.preventDefault();
		const escape = (key: globalThis.KeyboardEvent) => {
			if (key.key !== 'Escape') return;
			key.preventDefault();
			key.stopPropagation();
			done(false);
		};
		letGo.current = cancel;
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', cancel);
		window.addEventListener('blur', cancel);
		window.addEventListener('keydown', escape, true);
		window.addEventListener('dragstart', still, true);
	};

	// A row dragged by its title: its place among the others; one of another database, on a day too.
	const placeOf = (event: DragEvent) => {
		const row = (event.target as Element).closest<HTMLElement>('[data-timeline-row]');
		if (!row) return null;
		const at = row.getBoundingClientRect();
		return { row: row.dataset.timelineRow!, after: event.clientY > at.top + at.height / 2 };
	};
	const dropped = (event: DragEvent) => {
		const slug = event.dataTransfer.getData(ROW_DRAG);
		const at = placeOf(event);
		setOver(null);
		if (!slug) return;
		const place = at ? (at.after ? { after: at.row } : { before: at.row }) : {};
		if (database.foreign(event)) {
			event.preventDefault();
			const day = dayUnder(event.clientX);
			void database.takeRows(carriedRows(event.dataTransfer), place, day ? { column: start, value: day } : undefined);
		} else if (at && at.row !== slug) {
			event.preventDefault();
			void database.moveRow(slug, place);
		}
	};

	// What is counted at the top, each press going to the next of them.
	const wrong = (row: Row) => {
		const { problem } = spans.get(row.slug)!;
		return problem === null ? null : problem === 'none' ? 'none' : 'wrong';
	};
	const visited = useRef<string | null>(null);
	const next = (kind: 'none' | 'wrong') => {
		const all = rows.filter((row) => wrong(row) === kind);
		const row = all[(all.findIndex((each) => each.slug === visited.current) + 1) % all.length];
		if (!row) return;
		visited.current = row.slug;
		setFolded(new Set());
		reveal(spans.get(row.slug));
		// (Once its group is unfolded.)
		requestAnimationFrame(() => goToRow.current(row.slug));
	};
	const goToRow = useRef(focusRow);
	goToRow.current = focusRow;
	const counted = (kind: 'none' | 'wrong', text: (count: number) => string) => {
		const found = rows.filter((row) => wrong(row) === kind).length;
		return found > 0 && (
			<button type="button" className="db-icon-button" title={t('去下一个')} data-timeline-count={kind} onClick={() => next(kind)}>
				{text(found)}
			</button>
		);
	};
	const problemText = (row: Row, { problem }: Span): string => {
		const written = (column: Column | null) => (column && !dayIn(row.props[column.name]) ? shown(row.props[column.name]) : '');
		const said = written(start) || written(end);
		if (problem === 'backwards') return t('结束（{day}）早于开始', { day: shortDay(dayIn(row.props[end!.name])!) });
		if (said) return t('「{value}」不是日期', { value: said });
		return problem === 'no-start' ? t('没有开始日期') : problem === 'none' ? t('没有日期') : '';
	};

	const xOf = (day: number) => side + (day - origin) * px;
	const others = config.columns.filter((column) => !column.hidden && column.name !== start.name && column.name !== end?.name && column.name !== groupColumn?.name);

	const drawBar = (line: Line, row: Row | null, span: Span & { from: string }) => {
		const from = Math.max(origin, Math.min(origin + count - 1, dayNumber(span.from)));
		const to = Math.max(from, Math.min(origin + count - 1, dayNumber(span.to)));
		const width = (to - from + 1) * px - 2;
		const style = { left: xOf(from) + 1, width };
		if (!row) return <div className="db-tl-bar is-ghost" style={style} />;
		const said = span.problem ? problemText(row, span) : '';
		const editing = typed === row.slug && !titles;
		const inside = !editing && width >= roomFor(row.title || t('无标题')) + (said ? roomFor(said) : 0);
		const days = span.from === span.to ? shownDate(span.from) : `${shownDate(span.from)} – ${shownDate(span.to)}`;
		const { onClick, ...keys } = keysOf(row);
		const handle = (part: 'from' | 'to') =>
			end && <span className={`db-tl-end is-${part}`} data-timeline-end={part} onPointerDown={(event) => press(event, line, (_, __, by) => movedDays(row, start.name, end.name, part, by))} />;
		return (
			<div
				role="button"
				data-timeline-bar={row.slug}
				data-timeline-keys
				data-from={span.from}
				data-to={span.to}
				aria-label={[row.title || t('无标题'), days, said].filter(Boolean).join(t('，'))}
				aria-keyshortcuts="ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight"
				title={`${row.title || t('无标题')}\n${days}${said ? `\n${said}` : ''}`}
				className={cn('db-tl-bar', width < 28 && 'is-thin', width < 8 && 'is-sliver', said && 'is-wrong', draft?.key === line.key && 'is-moving')}
				style={style}
				{...keys}
				onClick={onClick}
				onFocus={(event) => event.target === event.currentTarget && !draft && reveal(span)}
				onPointerDown={(event) => press(event, line, (_, __, by) => movedDays(row, start.name, end?.name ?? null, 'all', by))}
			>
				{handle('from')}
				<div className={cn('db-tl-label', !inside && 'is-out')}>
					<div className="db-tl-words" style={inside ? { left: side + 8 } : undefined}>
						<RowTitle row={row} database={database} still={titles} />
						{said && <Problem>{said}</Problem>}
						<div className="db-event-values">
							{others.map((each) => (
								<CardValue key={each.name} column={each} value={row.props[each.name]} />
							))}
						</div>
						{!titles && <RowMore row={row} like={like(row)} database={database} />}
					</div>
				</div>
				{handle('to')}
			</div>
		);
	};

	/** Where a line with no days is given some: pointed at, the day; pressed, that day; dragged, from there to there. */
	const track = (line: Line, clicked?: (days: Record<string, string>) => void, touched?: (day: string) => void) => (
		<div
			className="db-tl-track"
			data-timeline-track
			style={{ left: side }}
			onPointerMove={(event) => {
				const day = event.pointerType === 'touch' || dragging ? null : dayUnder(event.clientX);
				if (day && (ghost?.key !== line.key || ghost.day !== day)) setGhost({ key: line.key, day });
			}}
			onPointerLeave={() => setGhost(null)}
			onPointerDown={(event) =>
				press(
					event,
					line,
					(from, to) => {
						const [a, b] = from < to ? [from, to] : [to, from];
						return end && a !== b ? { [start.name]: a, [end.name]: b } : { [start.name]: end ? a : to };
					},
					clicked ?? ((days) => save(line.key, days)),
				)
			}
			onClick={(event: ReactMouseEvent) => {
				const day = (event.nativeEvent as PointerEvent).pointerType === 'touch' ? dayUnder(event.clientX) : null;
				if (day) touched?.(day);
			}}
		/>
	);

	const drawLine = (line: Line, index: number) => {
		const style = { top: index * lineHeight, height: lineHeight };
		if (line.kind === 'group')
			return (
				<div key={line.key} className="db-tl-line is-group" style={style} data-database-group={line.value ?? ''}>
					<div className="db-tl-stays" style={titles ? { width: side } : undefined}>
						<button
							type="button"
							className="db-group-toggle"
							aria-expanded={!line.shut}
							aria-label={line.shut ? t('展开') : t('收起')}
							data-database-group-toggle={line.value ?? ''}
							onClick={() =>
								setFolded((before) => {
									const after = new Set(before);
									if (!after.delete(line.key)) after.add(line.key);
									return after;
								})
							}
						>
							<ChevronRight aria-hidden />
						</button>
						<GroupName column={groupColumn!} value={line.value} />
						<span className="db-group-count">{line.count}</span>
					</div>
				</div>
			);
		const span = spanNow(line);
		const pointed = ghost?.key === line.key && !draft ? ghost.day : over?.row === line.key ? over.day : null;
		const ghostBar = pointed && <div className="db-tl-bar is-ghost" style={{ left: xOf(dayNumber(pointed)) + 1, width: px - 2 }} />;
		if (line.kind === 'new')
			return (
				<div key={line.key} className="db-tl-line is-new" style={style}>
					{track(line, (days) => add(days, line.given), (day) => add({ [start.name]: day }, line.given))}
					{span?.from ? drawBar(line, null, span) : ghostBar}
					<div className="db-tl-stays" style={titles ? { width: side } : undefined}>
						<button type="button" className="db-add-row" data-timeline-new={line.key.slice(2)} onClick={() => add(null, line.given)}>
							<Plus aria-hidden />
							{t('新建')}
						</button>
					</div>
				</div>
			);
		const { row } = line;
		const to = awayTo.get(line.key);
		return (
			<div
				key={line.key}
				className={cn('db-tl-line', over?.row === line.key && (over.after ? 'is-drop-after' : 'is-drop-before'))}
				style={style}
				data-timeline-row={row.slug}
				onFocus={() => held !== line.key && setHeld(line.key)}
			>
				{titles && (
					<div className={cn('db-tl-title', typed === row.slug && 'is-typed')} style={{ width: side }} draggable data-timeline-title={row.slug} onDragStart={(event) => database.dragRow(event, row)} onDragEnd={() => setOver(null)} {...keysOf(row)} tabIndex={-1}>
						<RowTitle row={row} database={database} />
						<RowMore row={row} like={like(row)} database={database} />
					</div>
				)}
				{span?.from ? (
					drawBar(line, row, span)
				) : (
					<>
						{track(line, undefined, () => database.openRow(row.slug))}
						{ghostBar}
						<div role="button" className="db-tl-none" data-timeline-none={row.slug} data-timeline-keys aria-keyshortcuts="ArrowRight" title={t('点一下右边的某一天，或拖出一段；按 → 放到今天')} style={{ left: side + 6 }} {...keysOf(row)}>
							{!titles && <RowTitle row={row} database={database} />}
							{span?.problem === 'unread' ? <Problem>{problemText(row, span)}</Problem> : <span className="db-faint">{t('没有日期')}</span>}
							{!titles && <RowMore row={row} like={like(row)} database={database} />}
						</div>
					</>
				)}
				{to && span?.from && (
					<button
						type="button"
						className={cn('db-icon-button db-tl-away', to === 'after' && 'is-after', !titles && 'is-named')}
						style={to === 'before' ? { left: side + 4 } : undefined}
						aria-label={t('去「{title}」的 {day}', { title: row.title || t('无标题'), day: shownDate(span.from) })}
						title={`${row.title || t('无标题')}\n${shownDate(span.from)}`}
						data-timeline-away={to}
						tabIndex={-1}
						onClick={() => goTo((to === 'before' && dayNumber(span.to) - dayNumber(span.from) > wideDays() * 0.6 ? dayNumber(span.to) - wideDays() * 0.6 : dayNumber(span.from) - wideDays() * 0.2))}
					>
						{to === 'before' && <ChevronLeft aria-hidden />}
						{!titles && <span>{row.title || t('无标题')}</span>}
						{to === 'after' && <ChevronRight aria-hidden />}
					</button>
				)}
			</div>
		);
	};

	/** A line as it was drawn last, if nothing in it has changed: scrolled or one bar dragged, the others are not gone through again. */
	const drawnLine = (line: Line, index: number): ReactNode => {
		const at = draft?.key === line.key ? draft : null;
		const from = [line, index, at, ghost?.key === line.key && !draft ? ghost.day : null, over?.row === line.key ? over : null, awayTo.get(line.key), typed === line.key, held === line.key, dragging, titles, origin, px, side, now, lines, spans, database];
		const had = drawings.current.get(line.key);
		if (had && from.every((each, n) => each === had.from[n])) return had.drawing;
		const drawing = drawLine(line, index);
		drawings.current.set(line.key, { from, drawing });
		return drawing;
	};

	// The days drawn along the top, and the lines under them.
	const [fromDay, toDay] = [Math.max(FIRST_DAY, origin + Math.floor(((seen.x - 1) * CHUNK) / px)), Math.min(LAST_DAY + 1, origin + Math.ceil(((seen.x + 2) * CHUNK + box.width) / px))];
	const spoken = locale();
	const { over: overs, under: unders } = useMemo(() => stretches(scale, fromDay, toDay, weekStart(spoken)), [scale, fromDay, toDay, spoken]);
	const nowAt = dayNumber(now);
	const names = weekdays(0);
	const byDay = scale === 'week' || scale === 'month';
	const drafted = draft ? spanNow(lines.find((line) => line.key === draft.key) ?? { key: draft.key, kind: 'new', given: {} }) : null;
	return (
		<div
			ref={root}
			className={cn('db-timeline', dragging && 'is-dragging', titles && 'has-titles')}
			data-database-timeline={scale}
			tabIndex={-1}
			onKeyDown={(event) => {
				// (What the keys have changed and is not written yet: only that taken back.)
				if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey) && keyed.current) {
					event.preventDefault();
					event.stopPropagation();
					window.clearTimeout(keyed.current.timer);
					keyed.current = null;
					return setDraft(null);
				}
				writes.undone(event);
			}}
			onClickCapture={(event) => {
				if (!swallow.current) return;
				swallow.current = false;
				event.stopPropagation();
				event.preventDefault();
			}}
		>
			{rowMenu.menu}
			<div className="db-tl-bar-tools">
				<button
					type="button"
					className="db-icon-button"
					aria-pressed={titles}
					aria-label={titles ? t('收起标题栏') : t('展开标题栏')}
					title={titles ? t('收起标题栏') : t('展开标题栏')}
					data-timeline-titles
					onClick={() => (narrow ? setAsked(!asked) : change({ ...config, timelineTitles: titles ? false : undefined }))}
				>
					<PanelLeft aria-hidden />
				</button>
				{!end && <SetEnd database={database} />}
				<span className="db-tl-space" />
				{counted('none', (found) => t('没有日期 {count}', { count: found }))}
				{counted('wrong', (found) => t('日期有误 {count}', { count: found }))}
				<ScalePicker scale={scale} pick={(picked) => change({ ...config, timelineScale: picked })} />
				<button type="button" className="db-icon-button" aria-label={t('往前')} title={t('往前')} data-timeline-go="before" onClick={() => goTo(leftDay() - wideDays() * 0.8)}>
					<ChevronLeft aria-hidden />
				</button>
				<button type="button" className="db-icon-button" data-timeline-go="today" onClick={() => goTo(nowAt - wideDays() * 0.3)}>
					{t('今天')}
				</button>
				<button type="button" className="db-icon-button" aria-label={t('往后')} title={t('往后')} data-timeline-go="after" onClick={() => goTo(leftDay() + wideDays() * 0.8)}>
					<ChevronRight aria-hidden />
				</button>
			</div>
			<div
				ref={scroller}
				className="db-tl-scroll"
				data-timeline-scroll
				style={{ scrollPaddingLeft: side + 8, scrollPaddingTop: headHeight }}
				onScroll={scrolled}
				onDragOver={(event) => {
					if (!event.dataTransfer.types.includes(ROW_DRAG)) return;
					event.preventDefault();
					const at = placeOf(event);
					const day = at && database.foreign(event) ? dayUnder(event.clientX) : null;
					if (at?.row !== over?.row || at?.after !== over?.after || day !== (over?.day ?? null)) setOver(at && { ...at, day });
				}}
				onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setOver(null)}
				onDrop={dropped}
			>
				<div className="db-tl-canvas" style={{ width: side + count * px }}>
					<div className="db-tl-head" style={{ height: headHeight }} aria-hidden>
						{titles && (
							<div className="db-tl-corner" style={{ width: side }}>
								{TITLE}
							</div>
						)}
						{overs.map(({ from, to }) => (
							<div key={from} className="db-tl-over" style={{ left: xOf(from), width: (to - from) * px }}>
								<span style={{ left: side + 8 }}>{scale === 'year' ? t('{year}年', { year: Number(dayAt(from).slice(0, 4)) }) : t('{year}年{month}月', { year: Number(dayAt(from).slice(0, 4)), month: Number(dayAt(from).slice(5, 7)) })}</span>
							</div>
						))}
						{unders.map(({ from, to }) => (
							<div key={from} className={cn('db-tl-under', scale === 'quarter' && 'is-week', byDay && from === nowAt && 'is-today')} style={{ left: xOf(from), width: (to - from) * px }}>
								<span>{scale === 'year' ? t('{month}月', { month: Number(dayAt(from).slice(5, 7)) }) : Number(dayAt(from).slice(8))}</span>
								{scale === 'week' && t('周{weekday}', { weekday: names[weekday(dayAt(from))]! })}
							</div>
						))}
						{drafted?.from && (
							<div className="db-tl-tip" style={{ left: xOf(dayNumber(drafted.from)), width: (dayNumber(drafted.to) - dayNumber(drafted.from) + 1) * px }}>
								<span style={{ left: side + 4 }} data-timeline-tip>
									{drafted.from === drafted.to ? shortDay(drafted.from) : t('{from} – {to}，{count} 天', { from: shortDay(drafted.from), to: shortDay(drafted.to), count: dayNumber(drafted.to) - dayNumber(drafted.from) + 1 })}
								</span>
							</div>
						)}
					</div>
					<div className="db-tl-body" style={{ height: lines.length * lineHeight }}>
						<div className="db-tl-grid" aria-hidden>
							{unders.map(({ from, to }) => (
								<i key={from} className={cn(byDay && [0, 6].includes(weekday(dayAt(from))) && 'is-weekend')} style={{ left: xOf(from), width: (to - from) * px }} />
							))}
							<b data-timeline-today style={{ left: xOf(nowAt) + px / 2 }} />
						</div>
						{drawn.map(({ line, index }) => drawnLine(line, index))}
					</div>
				</div>
			</div>
		</div>
	);
}

/** The top's height: the months over the days. */
const headHeight = 52;

/** How wide a title is, about (its icon and the room at its ends among it): whether it goes in its bar or after it. */
function roomFor(title: string): number {
	let width = 40;
	for (const letter of title) width += letter > '\u2e7f' ? 13 : 7.5;
	return width;
}

const Problem = ({ children }: { children: ReactNode }) => (
	<span className="db-tl-problem">
		<TriangleAlert aria-hidden />
		{children}
	</span>
);

/** How much of the time is seen at once: 周, 月, 季, 年. */
function ScalePicker({ scale, pick }: { scale: TimelineScale; pick(scale: TimelineScale): void }) {
	const [open, setOpen] = useState(false);
	return (
		<Pop
			open={open}
			onOpenChange={setOpen}
			align="end"
			width={140}
			trigger={
				<button type="button" className="db-icon-button db-tl-pick" aria-label={t('刻度：{scale}', { scale: scaleName(scale) })} title={t('刻度')} data-timeline-scale-menu>
					{scaleName(scale)}
					<ChevronDown aria-hidden />
				</button>
			}
		>
			<div className="db-menu">
				{TIMELINE_SCALES.map((each) => (
					<MenuRow
						key={each}
						active={each === scale}
						note={each === scale ? <Check aria-hidden /> : null}
						data-timeline-scale={each}
						onClick={() => {
							setOpen(false);
							pick(each);
						}}
					>
						{scaleName(each)}
					</MenuRow>
				))}
			</div>
		</Pop>
	);
}

/** With no column for the ends (each bar one day): one chosen, or added, here. */
function SetEnd({ database }: { database: Database }) {
	const [open, setOpen] = useState(false);
	return (
		<Pop
			open={open}
			onOpenChange={setOpen}
			width={220}
			trigger={
				<button type="button" className="db-icon-button db-tl-pick" data-timeline-set-end>
					{t('设结束日期')}
					<ChevronDown aria-hidden />
				</button>
			}
		>
			<div className="db-menu">
				<EndChoices config={database.config} change={database.change} done={() => setOpen(false)} />
			</div>
		</Pop>
	);
}

/** A timeline with no column of days to go by: a start and an end added here, together. */
function NoDates({ database }: { database: Database }) {
	const { config, change } = database;
	return (
		<div className="db-empty" data-timeline-no-date>
			<p>{t('时间线按开始和结束日期给每一行画一条，这个数据库还没有日期属性。')}</p>
			<div className="db-empty-actions">
				<button
					type="button"
					className="db-chip is-on"
					data-timeline-make-dates
					onClick={() => {
						const start = { name: freeColumnName(config, t('开始')), type: 'date' as const };
						const columns = [...config.columns, start];
						const end = { name: freeColumnName({ ...config, columns }, t('结束')), type: 'date' as const };
						change({ ...config, calendarBy: start.name, endBy: end.name, columns: [...columns, end] });
					}}
				>
					{t('加「开始」和「结束」两个属性')}
				</button>
			</div>
		</div>
	);
}
