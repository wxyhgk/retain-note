import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search, Trash2, Undo2 } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { SkeletonLines } from '@retainnote/ui/SkeletonLines';
import { Tip } from '@retainnote/ui/tooltip';
import { listTrash, purgeTrash, restoreArticle, restoreArticleFile } from '../../api/client';
import type { TrashEntry } from '../../types';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { timeAgo } from '../../common/time-ago';
import { Confirm } from './Confirm';
import { Empty, errorText, Frame, Status } from './Frame';
import { GlyphIcon } from '@retainnote/ui/glyph-icon';

/** What the trash needs from the RetainNote around it. */
export type TrashHost = {
	/** A whole article is back. */
	articleRestored(slug: string): void;
	/** A file or folder of an article is back. */
	fileRestored(slug: string, path: string): void;
};

/** A line of a list of things to bring back (the trash's, the history's): an icon, what it is, where and when, its buttons. */
export function Row({ icon, name, where, children }: { icon: string; name: string; where: string; children: ReactNode }) {
	return (
		<li className="trash-item grid grid-cols-[22px_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-(--retainnote-hover)">
			<span className="trash-icon text-center text-(length:--retainnote-fs-title) text-muted-foreground">
				<GlyphIcon icon={icon} />
			</span>
			<span className="grid min-w-0 gap-px">
				<span className="trash-name truncate text-(length:--retainnote-fs-ui)">{name}</span>
				<span className="trash-where truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{where}</span>
			</span>
			{children}
		</li>
	);
}

/** Where a deleted thing was, and when it was deleted. */
function whereOf(entry: TrashEntry): string {
	const time = timeAgo(entry.deletedAt);
	if (entry.kind === 'article') return t('页面 · blog/{slug}/ · {time}删除', { slug: entry.slug, time });
	if (entry.kind === 'directory') return t('{slug} 的文件夹 · {time}删除', { slug: entry.slug, time });
	return t('{slug} 的文件 · {time}删除', { slug: entry.slug, time });
}

export const listLook = 'grid max-h-[min(56vh,460px)] gap-0.5 overflow-y-auto';
export const emptyLook = 'trash-empty px-2 py-[22px] text-center text-(length:--retainnote-fs-ui) text-muted-foreground';

/** What it is called in the list: a page's title, a file's path in its page. */
const nameOf = (entry: TrashEntry): string => (entry.kind === 'article' ? (entry.title ?? entry.slug) : (entry.path ?? ''));

/** 回收站, as Notion's: what was deleted in the last 30 days, found by name, to put back or delete for good. */
export function TrashDialog({ host, onClose }: { host: TrashHost; onClose(): void }) {
	const [entries, setEntries] = useState<TrashEntry[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [query, setQuery] = useState('');
	const [purging, setPurging] = useState<TrashEntry | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const field = useRef<HTMLInputElement>(null);
	const say = (text: string, error = false) => setStatus({ text, error });
	const listed = useMemo(() => fuzzyFilter(entries ?? [], query, { title: nameOf, also: (entry) => entry.slug }), [entries, query]);

	async function load(): Promise<void> {
		try {
			setEntries(await listTrash());
			setFailed(false);
		} catch (error) {
			setFailed(true);
			say(errorText(error, t('读不到回收站')), true);
		}
	}
	useEffect(() => void load(), []);

	async function restore(entry: TrashEntry): Promise<void> {
		try {
			if (entry.kind === 'article') {
				const { slug } = await restoreArticle(entry.trashed);
				host.articleRestored(slug);
				say(t('已恢复「{title}」', { title: entry.title ?? slug }));
			} else {
				const { path } = await restoreArticleFile(entry.slug, entry.trashed);
				host.fileRestored(entry.slug, path);
				say(t('已恢复 {slug}/{path}', { slug: entry.slug, path }));
			}
		} catch (error) {
			say(errorText(error, t('恢复失败')), true);
		}
		await load();
		// Its button went with its line: the keys not left nowhere.
		field.current?.focus();
	}

	async function purge(entry: TrashEntry): Promise<void> {
		try {
			await purgeTrash(entry.trashed);
			say(entry.kind === 'article' ? t('已彻底删除页面「{title}」', { title: entry.title ?? entry.slug }) : t('已彻底删除{path}', { path: `${entry.slug}/${entry.path}` }));
		} catch (error) {
			say(errorText(error, t('删除失败')), true);
		}
		await load();
		field.current?.focus();
	}

	return (
		<Frame id="trash-dialog" title={t('回收站')} description={t('删除的页面和文件保留 30 天')} className="sm:max-w-[560px]" onClose={onClose} focus={() => field.current}>
			<label className="flex h-8 items-center gap-2 rounded-sm border border-input bg-(--retainnote-fill) px-2 text-muted-foreground focus-within:border-(--retainnote-focus) focus-within:shadow-[0_0_0_1px_var(--retainnote-focus)]">
				<Search aria-hidden className="size-(--retainnote-icon-sm) flex-none" />
				<input
					ref={field}
					id="trash-search"
					type="text"
					autoComplete="off"
					spellCheck={false}
					aria-label={t('在回收站里搜索')}
					placeholder={t('在回收站里搜索')}
					className="min-w-0 flex-1 bg-transparent text-(length:--retainnote-fs-body) text-foreground outline-none placeholder:text-muted-foreground"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
				/>
			</label>
			<ul id="trash-list" aria-busy={entries === null && !failed} className={cn(listLook, 'min-h-32 content-start')}>
				{entries === null && !failed && (
					<li className="px-2">
						<span className="sr-only">{t('正在读取…')}</span>
						<SkeletonLines />
					</li>
				)}
				{listed.map((entry) => (
					<Row
						key={entry.trashed}
						icon={entry.kind === 'article' ? entry.icon || '▤' : entry.kind === 'directory' ? '▸' : '▫'}
						name={nameOf(entry)}
						where={whereOf(entry)}
					>
						<Tip label={t('恢复')}>
							<Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={t('恢复')} onClick={() => void restore(entry)}>
								<Undo2 aria-hidden />
							</Button>
						</Tip>
						<Tip label={t('彻底删除')}>
							<Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={t('彻底删除')} onClick={() => setPurging(entry)}>
								<Trash2 aria-hidden />
							</Button>
						</Tip>
					</Row>
				))}
				{entries?.length === 0 && <li className={cn(emptyLook, 'self-center')}><Empty icon={Trash2} title={t('回收站是空的')} /></li>}
				{!!entries?.length && !listed.length && <li className={emptyLook}>{t('没有找到「{query}」', { query: query.trim() })}</li>}
				{failed && entries === null && (
					<li className={emptyLook}>
						<Button type="button" variant="outline" onClick={() => (say(''), setFailed(false), void load())}>
							{t('重试')}
						</Button>
					</li>
				)}
			</ul>
			<Status id="trash-status" {...status} />
			{purging && (
				<Confirm
					id="trash-purge"
					title={purging.kind === 'article' ? t('彻底删除页面「{title}」？', { title: nameOf(purging) }) : t('彻底删除 {path}？', { path: `${purging.slug}/${purging.path}` })}
					about={t('删除后不能再恢复。')}
					yes={t('彻底删除')}
					onYes={() => void purge(purging)}
					onClose={() => setPurging(null)}
				/>
			)}
		</Frame>
	);
}
