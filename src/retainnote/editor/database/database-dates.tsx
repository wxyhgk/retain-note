import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Check, Plus } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { freeColumnName, type DatabaseConfig, type Row } from '@blog/database/config.ts';
import { calendarColumn, dayIn, endColumn } from '@blog/database/calendar.ts';
import { MenuRow, TYPE_ICONS } from './database-parts';
import type { Database } from './DatabaseView';

/** One of several, the one it is now ticked. */
export function Choice({ on, icon, pick, mark = {}, children }: { on: boolean; icon?: typeof Plus; pick(): void; mark?: Record<`data-${string}`, string>; children: ReactNode }) {
	return (
		<MenuRow icon={icon} active={on} note={on ? <Check aria-hidden /> : null} onClick={pick} {...mark}>
			{children}
		</MenuRow>
	);
}

type Asked = { config: DatabaseConfig; change(next: DatabaseConfig): void };
const dateColumns = (config: DatabaseConfig) => config.columns.filter((column) => column.type === 'date');

/** The date column a calendar's rows are put on the days by, a timeline's start on. */
export function DateChoices({ config, change }: Asked) {
	const dates = dateColumns(config);
	const [now, end] = [calendarColumn(config)?.name, endColumn(config)?.name];
	if (!dates.length) return <div className="db-menu-caption">{t('先加一个日期属性')}</div>;
	return dates.map((column) => (
		<Choice
			key={column.name}
			icon={TYPE_ICONS.date}
			on={now === column.name}
			// (The one they ended on: the two the other way round.)
			pick={() => change({ ...config, calendarBy: column.name, ...(end === column.name ? { endBy: now } : {}) })}
			mark={{ 'data-database-calendar-by': column.name }}
		>
			{column.name}
		</Choice>
	));
}

/** The date column they end on, or none (each on one day); one added here. */
export function EndChoices({ config, change, done }: Asked & { done?(): void }) {
	const [start, end] = [calendarColumn(config)?.name, endColumn(config)?.name];
	const pick = (next: Partial<DatabaseConfig>) => () => {
		// (What they start on said, so that it stays when the columns change.)
		change({ ...config, ...(start ? { calendarBy: start } : {}), ...next });
		done?.();
	};
	return (
		<>
			<Choice on={!end} pick={pick({ endBy: undefined })} mark={{ 'data-database-end-by': '' }}>
				{t('没有，都是一天')}
			</Choice>
			{dateColumns(config)
				.filter((column) => column.name !== start)
				.map((column) => (
					<Choice key={column.name} icon={TYPE_ICONS.date} on={end === column.name} pick={pick({ endBy: column.name })} mark={{ 'data-database-end-by': column.name }}>
						{column.name}
					</Choice>
				))}
			{start && (
				<MenuRow
					icon={Plus}
					data-database-end-add
					onClick={() => {
						const name = freeColumnName(config, t('结束'));
						pick({ endBy: name, columns: [...config.columns, { name, type: 'date' }] })();
					}}
				>
					{t('加一个「结束」属性')}
				</MenuRow>
			)}
		</>
	);
}

/**
 * A row's days changed where it is drawn (dragged, moved with the keys), written in one go and said (`message`) with one
 * way back: 撤销 in the message, or ⌘Z in the view (`undone`), for the last one. `focusRow`: the keys put on it again.
 */
export function useDayWrites(database: Database, focusRow: (slug: string) => void) {
	const undo = useRef<(() => void) | null>(null);
	return {
		async write(row: Row, days: Record<string, string | null>, message: string): Promise<void> {
			const entries = database.config.columns.filter((column) => days[column.name] !== undefined && dayIn(row.props[column.name]) !== days[column.name]).map((column) => ({ column, value: days[column.name] as unknown, had: row.props[column.name] }));
			if (!entries.length) return;
			if (!(await database.setValues(row, entries))) return;
			const back = () => {
				if (undo.current !== back) return;
				undo.current = null;
				void database.setValues(
					row,
					entries.map(({ column, had }) => {
						const was = dayIn(had);
						// (What was no day, 「去年」, as it was written: as a date it would be dropped.)
						return { column: was || typeof had !== 'string' ? column : { ...column, type: 'text' as const }, value: was ?? had ?? null };
					}),
				);
				focusRow(row.slug);
			};
			undo.current = back;
			database.host.toast(message, false, back);
		},
		/** ⌘Z in the view (not in what is typed there). */
		undone(key: KeyboardEvent): void {
			if (key.key.toLowerCase() !== 'z' || !(key.metaKey || key.ctrlKey) || key.shiftKey || key.altKey || !undo.current) return;
			if (!key.currentTarget.contains(key.target as Node) || (key.target as Element).matches('input, textarea')) return;
			key.preventDefault();
			key.stopPropagation();
			undo.current();
		},
	};
}
