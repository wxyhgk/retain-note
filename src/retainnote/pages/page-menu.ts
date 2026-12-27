import { ArrowUpToLine, Columns2, Copy, FileText, FolderInput, Link, PencilLine, SquareArrowOutUpRight, Star, StarOff, Table2, Trash2 } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { menuGroups, type MenuAction, type MenuIcon, type MenuItem } from '../common/context-menu.ts';
import { timeAgo } from '../common/time-ago.ts';
import type { ArticleSummary } from '../types.ts';

/**
 * What can be done to a page, named, marked and ordered once for wherever its menu is asked for: its row in the tree and
 * in 常用, its tab, its name in the bar's path, the page's own ⋯.
 */

/** A page's mark in a menu: its own icon, else a table's for a database, a document's. */
export const pageMark = (page?: { icon?: string; type?: string }): MenuIcon => page?.icon || (page?.type === 'database' ? Table2 : FileText);

/** What does it; what is not given is not offered. */
export type PageMenuHost = {
	isFavorite?(slug: string): boolean;
	toggleFavorite?(slug: string): void;
	copyLink?(page: ArticleSummary): void;
	duplicate?(page: ArticleSummary): void;
	moveTo?(slugs: string[]): void;
	remove?(page: ArticleSummary): void;
	openInNewTab?(slug: string): void;
	openBeside?(slug: string): void;
	/** When it was last edited, better known than the list has it (the page open); null: not known. */
	edited?(slug: string): number | null;
};

export type PageActions = { favorite?: MenuAction; link?: MenuAction; duplicate?: MenuAction; rename?: MenuAction; move?: MenuAction; remove?: MenuAction; newTab?: MenuAction; beside?: MenuAction; edited?: MenuItem };

/** `rename`: begins naming it where the menu is. `keys`: F2 and ⌫ are bound there, said at the items' ends. */
export function pageActions(page: ArticleSummary, host: PageMenuHost, { rename, keys = false }: { rename?(): void; keys?: boolean } = {}): PageActions {
	const { slug } = page;
	const starred = host.isFavorite?.(slug) ?? false;
	const edited = host.edited?.(slug) ?? page.modified;
	return {
		...(host.toggleFavorite && { favorite: { label: starred ? t('移出常用') : t('加入常用'), icon: starred ? StarOff : Star, action: () => host.toggleFavorite!(slug) } }),
		...(host.copyLink && { link: { label: t('复制链接'), icon: Link, action: () => host.copyLink!(page) } }),
		...(host.duplicate && { duplicate: { label: t('复制一份'), icon: Copy, action: () => host.duplicate!(page) } }),
		...(rename && { rename: { label: t('重命名'), icon: PencilLine, ...(keys && { hint: 'F2' }), action: rename } }),
		...(host.moveTo && { move: { label: t('移到…'), icon: FolderInput, action: () => host.moveTo!([slug]) } }),
		...(host.remove && { remove: { label: t('移到回收站'), icon: Trash2, danger: true, ...(keys && { hint: '⌫' }), action: () => host.remove!(page) } }),
		...(host.openInNewTab && { newTab: { label: t('在新标签页打开'), icon: SquareArrowOutUpRight, action: () => host.openInNewTab!(slug) } }),
		...(host.openBeside && { beside: { label: t('在旁边打开'), icon: Columns2, action: () => host.openBeside!(slug) } }),
		...(edited && { edited: { note: t('上次编辑：{time}', { time: timeAgo(edited) }) } }),
	};
}

/**
 * A page's menu, in the order of Notion's: starred; the page itself (its link, a copy, its name, its place, the trash);
 * `own`, what is offered only where the menu is; where it opens; at the foot, when it was last edited.
 */
export function pageMenu(page: PageActions, ...own: ReadonlyArray<ReadonlyArray<MenuItem | false | null | undefined>>): MenuItem[] {
	return menuGroups([page.favorite], [page.link, page.duplicate, page.rename, page.move, page.remove], ...own, [page.newTab, page.beside], [page.edited]);
}

/** Several pages chosen (those topmost: the pages under them go with them). */
export function pagesMenu(slugs: string[], host: { moveTo(slugs: string[]): void; move(slugs: string[], parent: string): void; remove(): void }): MenuItem[] {
	const count = slugs.length;
	return menuGroups(
		[
			{ label: t('移到…（{count} 篇）', { count }), icon: FolderInput, action: () => host.moveTo(slugs) },
			{ label: t('移到最上层'), icon: ArrowUpToLine, action: () => host.move(slugs, '') },
		],
		[{ label: t('移到回收站（{count} 篇）', { count }), danger: true, icon: Trash2, hint: '⌫', action: () => host.remove() }],
	);
}
