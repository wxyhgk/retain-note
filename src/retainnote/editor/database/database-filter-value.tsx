import { useEffect, useRef, useState } from 'react';
import { Check } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { filterOps, isGroup, isRelativeDay, RELATIVE_DAYS, TITLE, type Column, type ColumnType, type DatabaseConfig, type Filter, type FilterGroup, type FilterOp, type RelativeDay } from '@blog/database/config.ts';
import { DatePicker, MenuLine, Pill, toneIn } from './database-parts';

/** What a filter's chip (database-filters.tsx) and a line of 高级筛选 (database-advanced-filter.tsx) both say and ask with. */

export const typeOf = (config: DatabaseConfig, column: string): ColumnType | 'title' => (column === TITLE ? 'title' : (config.columns.find((each) => each.name === column)?.type ?? 'text'));

export function opName(op: FilterOp, type: ColumnType | 'title'): string {
	if (type === 'number' && op === 'is') return '=';
	if (type === 'number' && op === 'is-not') return '≠';
	return {
		contains: t('含'),
		'not-contains': t('不含'),
		is: t('是'),
		'is-not': t('不是'),
		gt: '>',
		lt: '<',
		ge: '≥',
		le: '≤',
		before: t('早于'),
		after: t('晚于'),
		any: t('是其中之一'),
		none: t('都不是'),
		checked: t('是'),
		empty: t('为空'),
		'not-empty': t('不为空'),
	}[op];
}

const dayName = (word: RelativeDay): string =>
	({ today: t('今天'), yesterday: t('昨天'), tomorrow: t('明天'), 'past-7-days': t('过去 7 天'), 'next-7-days': t('未来 7 天'), 'this-week': t('本周'), 'this-month': t('本月') })[word];

/** A new filter on `column`: as its kind's first `op`, nothing asked yet. */
export function newFilter(config: DatabaseConfig, column: string): Filter {
	const type = typeOf(config, column);
	return {
		column,
		op: filterOps(type)[0],
		value: type === 'select' || type === 'multi' ? [] : type === 'checkbox' ? 'true' : '',
	};
}

/** What a filter asks for, in words: the choices, the day (or its word). */
export function valueText(config: DatabaseConfig, { column, value }: Filter): string {
	if (Array.isArray(value)) return value.join('、');
	return typeOf(config, column) === 'date' && isRelativeDay(value) ? dayName(value) : value;
}

/** A group in words: 状态：完成 或 能量：< -76. `chip` says one condition. */
export function groupText(group: FilterGroup, chip: (filter: Filter) => string): string {
	return group.rules.map((rule) => (isGroup(rule) ? `（${groupText(rule, chip)}）` : chip(rule))).join(` ${group.match === 'any' ? t('或') : t('且')} `);
}

/** The choices of a column, those asked for ticked. */
export function OptionValues({ column, value, set }: { column: Pick<Column, 'options' | 'colors'>; value: string | string[]; set(value: string[]): void }) {
	const { options = [], colors } = column;
	const list = Array.isArray(value) ? value : [];
	if (!options.length) return <div className="db-menu-caption">{t('这一列还没有选项')}</div>;
	return options.map((option) => {
		const on = list.includes(option);
		return (
			<button key={option} type="button" className="db-menu-row" aria-pressed={on} data-database-filter-option={option} onClick={() => set(on ? list.filter((each) => each !== option) : [...list, option])}>
				<span className={cn('db-check is-small', on && 'is-checked')} aria-hidden>
					{on && <Check aria-hidden />}
				</span>
				<Pill tone={toneIn({ colors }, option)}>{option}</Pill>
			</button>
		);
	});
}

/** A day: by a word (今天, 本周…: what it is when the rows are shown), or one on the calendar. */
export function DayValue({ value, set }: { value: string | string[]; set(value: string): void }) {
	return (
		<>
			<div className="db-day-words">
				{RELATIVE_DAYS.map((word) => (
					<button key={word} type="button" className="db-day-word" aria-pressed={value === word} data-database-day-word={word} onClick={() => set(word)}>
						{dayName(word)}
					</button>
				))}
			</div>
			<MenuLine />
			<DatePicker value={typeof value === 'string' && !isRelativeDay(value) ? value : ''} set={(day) => set(day ?? '')} />
		</>
	);
}

/** What a filter looks for, typed: the rows filtered as it is typed (a moment after), kept in the block when done. */
export function ValueField({ value, numeric, set, entered, autoFocus, className }: { value: string; numeric: boolean; set(value: string): void; entered?(): void; autoFocus?: boolean; className?: string }) {
	const [typed, setTyped] = useState(value);
	/** What the filter has as far as this field knows: what it last kept, or was given. */
	const known = useRef(value);
	const latest = useRef({ typed, set });
	latest.current = { typed, set };
	const keep = () => {
		if (latest.current.typed === known.current) return;
		known.current = latest.current.typed;
		latest.current.set(latest.current.typed);
	};
	// Changed elsewhere (the line above taken away: this one is now the next one's): that.
	useEffect(() => {
		if (value === known.current) return;
		known.current = value;
		setTyped(value);
	}, [value]);
	useEffect(() => {
		const later = setTimeout(keep, 400);
		return () => clearTimeout(later);
	}, [typed]);
	// Closed before the moment: kept all the same.
	useEffect(() => keep, []);
	return (
		<input
			className={cn('db-field', className)}
			autoFocus={autoFocus}
			data-database-filter-value
			aria-label={t('筛选的值')}
			inputMode={numeric ? 'decimal' : undefined}
			placeholder={numeric ? t('一个数') : t('写些字…')}
			value={typed}
			onChange={(event) => setTyped(event.target.value)}
			onBlur={keep}
			onKeyDown={(event) => {
				if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
				keep();
				entered?.();
			}}
		/>
	);
}
