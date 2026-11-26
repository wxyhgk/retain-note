import { useEffect, useMemo, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { bookmarkTitle, type ReadingBookmark } from '../../reading/bookmark-model';
import { Finder, type FinderRow } from './Finder';

/**
 * 搜索书签 (⌘K's command, reading/): the bookmarks of every article, as ArcMD's command bar lists them
 * (internal/app/bookmarks.go `bookmarkResults`; MIT, Copyright (c) 2026 ArcMD contributors): the open article's first,
 * in its order, then the others', newest first; what is typed finds them by their names and their articles' titles.
 */
export type BookmarksAsk = {
	round: number;
	/** The article open, if any: its bookmarks first. */
	current: string | null;
	list(): Promise<ReadingBookmark[]>;
	/** An article's title, by its folder name; null for one that is no longer there. */
	title(slug: string): string | null;
	choose(bookmark: ReadingBookmark): void;
};

export function BookmarksDialog({ ask, onClose }: { ask: BookmarksAsk; onClose(): void }) {
	const [all, setAll] = useState<ReadingBookmark[] | null>(null);
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState('');
	useEffect(() => {
		ask.list().then(setAll, () => setAll([]));
	}, []);
	const listed = useMemo(() => {
		const shown = (all ?? []).filter((bookmark) => ask.title(bookmark.slug) !== null);
		const mine = shown.filter((bookmark) => bookmark.slug === ask.current).sort((a, b) => a.block - b.block);
		const others = shown.filter((bookmark) => bookmark.slug !== ask.current).sort((a, b) => b.created.localeCompare(a.created));
		const words = query.trim().toLocaleLowerCase('zh-CN').split(/\s+/u).filter(Boolean);
		return [...mine, ...others].filter((bookmark) => {
			const text = `${bookmarkTitle(bookmark)} ${ask.title(bookmark.slug)}`.toLocaleLowerCase('zh-CN');
			return words.every((word) => text.includes(word));
		});
	}, [all, query]);
	const rows: FinderRow[] = listed.map((bookmark) => ({
		key: `${bookmark.slug}\n${bookmark.created}`,
		icon: '⚑',
		title: bookmarkTitle(bookmark),
		snippet: bookmark.slug === ask.current ? t('本页') : (ask.title(bookmark.slug) ?? ''),
	}));
	useEffect(() => {
		if (rows.length && !rows.some((row) => row.key === selected)) setSelected(rows[0]!.key);
	}, [rows.map((row) => row.key).join('|')]);

	return (
		<Finder
			id="bookmarks-dialog"
			inputId="bookmarks-input"
			icon="⚑"
			title={t('搜索书签')}
			placeholder={t('搜索所有页面的书签…')}
			query={query}
			onQuery={setQuery}
			rows={rows}
			selected={selected}
			onSelected={setSelected}
			onChoose={(key) => {
				const bookmark = listed.find((entry) => `${entry.slug}\n${entry.created}` === key);
				if (!bookmark) return;
				onClose();
				ask.choose(bookmark);
			}}
			empty={all === null ? t('正在读取…') : query.trim() ? t('没有找到') : t('还没有书签：在页面里按 {keys}，或点段落右边的书签', { keys: '⇧⌘D' })}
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
