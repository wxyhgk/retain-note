import { useState } from 'react';
import { Check, Copy, FolderInput, PencilLine, Square, SquareCheck, Trash2, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { copiedText, tableText } from '@blog/database/clipboard.ts';
import { TITLE, type Column, type Row } from '@blog/database/config.ts';
import { DatePicker, MenuHead, MenuLine, MenuRow, Pill, Pop, toneIn, TYPE_ICONS } from './database-parts';
import type { Database } from './DatabaseView';

/**
 * The rows chosen by their boxes: a bar over the table's head, as Notion's (the rows under it not moved): how many; a
 * value set in all of them; copied as a spreadsheet's rows; deleted (asked once); let go of.
 */
export function ChosenBar({ database, rows }: { database: Database; rows: Row[] }) {
	const { config, chosenRows, host } = database;
	const [editing, setEditing] = useState(false);
	/** The column being given a value (none: to be picked), from the list again each time it is opened. */
	const [name, setName] = useState<string | null>(null);
	const chosen = rows.filter((row) => chosenRows.has(row.slug));
	const columns = config.columns.filter((column) => !column.hidden);
	const copy = () => {
		const text = tableText([[TITLE, ...columns.map((column) => column.name)], ...chosen.map((row) => [copiedText(row, TITLE), ...columns.map((column) => copiedText(row, column))])]);
		void navigator.clipboard.writeText(text).then(
			() => host.toast(t('已复制 {count} 行', { count: chosen.length })),
			() => host.toast(t('没能复制'), true),
		);
	};
	return (
		<div className="db-chosen-seat">
			<div className="db-chosen" role="toolbar" aria-label={t('勾选的行')} data-database-chosen>
				<span className="db-chosen-count">{t('已选 {count} 行', { count: chosen.length })}</span>
				<Pop
					open={editing}
					onOpenChange={(open) => {
						if (open) setName(null);
						setEditing(open);
					}}
					width={260}
					trigger={
						<button type="button" className="db-chosen-button" data-database-chosen-edit>
							<PencilLine aria-hidden />
							{t('编辑属性')}
						</button>
					}
				>
					<ChosenEditor key={name ?? ''} name={name} setName={setName} columns={columns} chosen={chosen} database={database} close={() => setEditing(false)} />
				</Pop>
				<button type="button" className="db-chosen-button" onClick={copy} data-database-chosen-copy>
					<Copy aria-hidden />
					{t('复制')}
				</button>
				<button type="button" className="db-chosen-button" onClick={() => void database.relocateRows(chosen.map((row) => row.slug))} data-database-chosen-move>
					<FolderInput aria-hidden />
					{t('移到…')}
				</button>
				<button type="button" className="db-chosen-button is-danger" aria-label={t('删除')} title={t('删除')} onClick={() => void database.removeChosen()} data-database-chosen-delete>
					<Trash2 aria-hidden />
				</button>
				<button type="button" className="db-chosen-button" aria-label={t('取消选择')} title={t('取消选择')} onClick={() => database.letRowsGo()} data-database-chosen-close>
					<X aria-hidden />
				</button>
			</div>
		</div>
	);
}

/** 编辑属性: a column picked, then what all the rows chosen are to have in it, given as its kind is. */
function ChosenEditor({ name, setName, columns, chosen, database, close }: { name: string | null; setName(name: string | null): void; columns: Column[]; chosen: Row[]; database: Database; close(): void }) {
	const [typed, setTyped] = useState('');
	const column = columns.find((each) => each.name === name) ?? null;
	if (!column) {
		return (
			<div className="db-menu">
				<div className="db-menu-caption">{columns.length ? t('给这几行一起改') : t('还没有属性')}</div>
				{columns.map((each) => (
					<MenuRow key={each.name} icon={TYPE_ICONS[each.type]} onClick={() => setName(each.name)} data-database-chosen-column={each.name}>
						{each.name}
					</MenuRow>
				))}
			</div>
		);
	}
	const set = (value: unknown) => {
		void database.setChosen(column, value);
		close();
	};
	const listOf = (row: Row) => {
		const value = row.props[column.name];
		return Array.isArray(value) ? value.map(String) : value ? [String(value)] : [];
	};
	/** 多选: one more in each row that lacks it; in all already, taken from all (the rest of each row's left as they are). */
	const toggle = (option: string) => {
		const all = chosen.every((row) => listOf(row).includes(option));
		for (const row of chosen) {
			const had = listOf(row);
			if (had.includes(option) !== all) continue;
			void database.setValues(row, [{ column, value: all ? had.filter((each) => each !== option) : [...had, option] }]);
		}
	};
	const options = column.options ?? [];
	const typing = column.type === 'text' || column.type === 'number' || column.type === 'url' || column.type === 'ai';
	return (
		<div className="db-menu">
			<MenuHead title={column.name} back={() => setName(null)} />
			{(column.type === 'select' || column.type === 'multi') && options.length === 0 && <div className="db-menu-caption">{t('这一列还没有选项')}</div>}
			{(column.type === 'select' || column.type === 'multi') &&
				options.map((option) => {
					const all = chosen.length > 0 && chosen.every((row) => listOf(row).includes(option));
					return (
						<button key={option} type="button" className="db-menu-row" data-database-chosen-value={option} onClick={() => (column.type === 'multi' ? toggle(option) : set(option))}>
							<Pill tone={toneIn(column, option)}>{option}</Pill>
							<span className="db-grow" />
							{all && <Check aria-hidden className="db-menu-icon" />}
						</button>
					);
				})}
			{column.type === 'checkbox' && (
				<>
					<MenuRow icon={SquareCheck} onClick={() => set(true)} data-database-chosen-value="true">
						{t('勾上')}
					</MenuRow>
					<MenuRow icon={Square} onClick={() => set(false)} data-database-chosen-value="false">
						{t('取消勾选')}
					</MenuRow>
				</>
			)}
			{column.type === 'date' && <DatePicker value="" set={set} />}
			{typing && (
				<input
					autoFocus
					className={cn('db-field', column.type === 'number' && 'is-number')}
					inputMode={column.type === 'number' ? 'decimal' : undefined}
					placeholder={t('写好按 ↩')}
					aria-label={column.name}
					value={typed}
					data-database-chosen-input
					onChange={(event) => setTyped(event.target.value)}
					onKeyDown={(event) => {
						if (event.nativeEvent.isComposing || event.key !== 'Enter' || !typed.trim()) return;
						event.preventDefault();
						set(typed.trim());
					}}
				/>
			)}
			{column.type !== 'checkbox' && column.type !== 'date' && (
				<>
					<MenuLine />
					<MenuRow icon={X} onClick={() => set(null)} data-database-chosen-empty={column.name}>
						{t('清空')}
					</MenuRow>
				</>
			)}
		</div>
	);
}
