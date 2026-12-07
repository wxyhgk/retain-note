import { useEffect, useMemo, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { timeAgo } from '../../common/time-ago';
import { useActions, useShell, type VisitShown } from '../shell-state';
import { Finder, type FinderRow } from './Finder';

// From Kettu: src/renderer/src/features/shell/history-dialog.tsx (adapted): every page of ‹ and ›'s history, newest
// first: those › goes to, the one open, then those ‹ goes to; what is typed narrows it, one chosen is gone to in one
// step. Named as the pages are now (wiring/pages.ts follows the list), so a page renamed since reads as it is called.

/** 全部历史… (the end of ‹'s or ›'s list): asked again while open, a new one, empty. */
export type VisitsAsk = { round: number };

type Entry = { key: string; place: VisitShown; current: boolean };

export function VisitsDialog({ onClose }: { ask: VisitsAsk; onClose(): void }) {
	const { visits } = useShell();
	const act = useActions();
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState('');
	const entries = useMemo<Entry[]>(() => {
		const row = (place: VisitShown, current = false): Entry => ({ key: current ? 'now' : `${place.index}`, place, current });
		return [...[...visits.forward].reverse().map((place) => row(place)), ...(visits.now ? [row(visits.now, true)] : []), ...visits.back.map((place) => row(place))];
	}, [visits]);
	const listed = useMemo(() => {
		const words = query.trim().toLocaleLowerCase('zh-CN').split(/\s+/u).filter(Boolean);
		return entries.filter((entry) => words.every((word) => entry.place.title.toLocaleLowerCase('zh-CN').includes(word)));
	}, [entries, query]);
	const rows: FinderRow[] = listed.map((entry) => ({ key: entry.key, icon: entry.place.icon || '▤', title: entry.place.title, where: entry.current ? t('现在') : timeAgo(entry.place.at) }));
	// The one open chosen at first (↑ goes forward, ↓ back), else the first found.
	useEffect(() => {
		if (rows.length && !rows.some((row) => row.key === selected)) setSelected(rows.some((row) => row.key === 'now') ? 'now' : rows[0]!.key);
	}, [rows.map((row) => row.key).join('|')]);

	return (
		<Finder
			id="visits-dialog"
			inputId="visits-input"
			icon="↺"
			title={t('全部历史')}
			placeholder={t('在去过的页面里找…')}
			query={query}
			onQuery={setQuery}
			rows={rows}
			selected={selected}
			onSelected={setSelected}
			onChoose={(key) => {
				const entry = listed.find((each) => each.key === key);
				if (!entry) return;
				onClose();
				if (!entry.current) act.goToPlace(entry.place);
			}}
			empty={entries.length ? t('没有找到') : t('还没有去过别的页面')}
			hint={
				<>
					<kbd>↑</kbd>
					<kbd>↓</kbd> {t('选择')} · <kbd>↵</kbd> {t('打开')} · <kbd>esc</kbd> {t('关闭')}
				</>
			}
			onClose={onClose}
		/>
	);
}
