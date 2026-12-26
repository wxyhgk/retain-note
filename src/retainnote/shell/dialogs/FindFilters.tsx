import type { ReactNode } from 'react';
import { ArrowUpDown, CalendarDays, CaseSensitive, ChevronDown, X } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { dayStart } from '../../common/days';

/** How ⌘K's pages are ordered, and which are listed: by their titles only; changed today, in the last 7 or 30 days. */
export type FindFilter = { titles: boolean; sort: 'best' | 'newest' | 'oldest'; days: 'any' | 'today' | 'week' | 'month' };
export const NO_FILTER: FindFilter = { titles: false, sort: 'best', days: 'any' };
export const filtering = (filter: FindFilter): boolean => filter.titles || filter.sort !== 'best' || filter.days !== 'any';

const BACK = { today: 0, week: 7, month: 30 } as const;

/**
 * The lines left by `filter`, in its order. A file of the drive or of a page has no day known here: not among those of a
 * day asked for, and after the pages when these are in order of time.
 */
export function filterLines<T extends { modified?: number; group?: string }>(lines: T[], filter: FindFilter, now = Date.now()): T[] {
	const { sort, days } = filter;
	const left = days === 'any' ? lines : lines.filter((line) => line.modified !== undefined && line.modified >= dayStart(now, BACK[days]));
	if (sort === 'best') return left;
	const dated = left.filter((line) => line.modified !== undefined).sort((a, b) => (sort === 'newest' ? b.modified! - a.modified! : a.modified! - b.modified!));
	return [...dated.map((line) => ({ ...line, group: undefined })), ...left.filter((line) => line.modified === undefined)];
}

const chip = (on: boolean) =>
	cn(
		'inline-flex h-6 flex-none items-center gap-1 rounded-full border border-input px-2 text-(length:--retainnote-fs-caption) text-muted-foreground outline-none transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover) focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-(--retainnote-icon-sm)',
		on && 'border-transparent bg-(--retainnote-select) text-(--retainnote-focus) hover:bg-(--retainnote-select)',
	);

/** One of them chosen from a few, under a chip saying which. */
function Choice<T extends string>({ id, icon, name, value, plain, options, onValue, done }: { id: string; icon: ReactNode; name: string; value: T; plain: T; options: Array<[T, string]>; onValue(value: T): void; done(): void }) {
	const chosen = value !== plain;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button id={id} type="button" className={chip(chosen)}>
					{icon}
					{chosen ? options.find(([option]) => option === value)![1] : name}
					<ChevronDown aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="start"
				className="min-w-44"
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					done();
				}}
			>
				<DropdownMenuRadioGroup value={value} onValueChange={(next) => onValue(next as T)}>
					{options.map(([option, label]) => (
						<DropdownMenuRadioItem key={option} value={option}>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Under ⌘K's field, as Notion's search has them: 只搜标题, 排序, 日期. `done`: the keys back to the field. */
export function FindFilters({ filter, onFilter, done }: { filter: FindFilter; onFilter(filter: FindFilter): void; done(): void }) {
	return (
		<div
			className="quick-find-filters flex items-center gap-1.5 overflow-x-auto px-3 pt-2.5"
			role="group"
			aria-label={t('筛选和排序')}
			// Theirs, not the list's.
			onKeyDown={(event) => {
				if (event.key === 'Enter' || event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') event.stopPropagation();
			}}
		>
			<button
				id="quick-find-titles"
				type="button"
				aria-pressed={filter.titles}
				className={chip(filter.titles)}
				onClick={() => {
					onFilter({ ...filter, titles: !filter.titles });
					done();
				}}
			>
				<CaseSensitive aria-hidden />
				{t('只搜标题')}
			</button>
			<Choice
				id="quick-find-sort"
				icon={<ArrowUpDown aria-hidden />}
				name={t('排序')}
				value={filter.sort}
				plain="best"
				options={[['best', t('最相关')], ['newest', t('最近编辑的在前')], ['oldest', t('最早编辑的在前')]]}
				onValue={(sort) => onFilter({ ...filter, sort })}
				done={done}
			/>
			<Choice
				id="quick-find-days"
				icon={<CalendarDays aria-hidden />}
				name={t('编辑日期')}
				value={filter.days}
				plain="any"
				options={[['any', t('不限')], ['today', t('今天')], ['week', t('过去 7 天')], ['month', t('过去 30 天')]]}
				onValue={(days) => onFilter({ ...filter, days })}
				done={done}
			/>
			{filtering(filter) && (
				<button
					id="quick-find-clear"
					type="button"
					className={cn(chip(false), 'border-transparent')}
					onClick={() => {
						onFilter(NO_FILTER);
						done();
					}}
				>
					<X aria-hidden />
					{t('清除')}
				</button>
			)}
		</div>
	);
}
