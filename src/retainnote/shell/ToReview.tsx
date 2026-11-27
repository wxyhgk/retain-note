import { Eye } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import type { ReviewFile, ReviewPage } from '../api/to-review';
import { timeAgo } from '../common/time-ago';
import { markSeen, openToReview, reviewHost, toReview } from '../common/to-review';
import { shell } from './shell-state';
import { Item, functionMenu } from './SidebarButtons';
import { useStore } from '../common/store';

/** The files changed, as the author knows them: the page's text as 正文, the others by their path in it. */
function filesText(files: ReviewFile[]): string {
	const names = files.map((file) => (file.path === 'index.md' ? t('正文') : file.path));
	return names.length > 3 ? t('{first} 等 {count} 个文件', { first: names.slice(0, 2).join('、'), count: names.length }) : names.join('、');
}

/** The conversations as the left column lists them: a conversation's title as it is now (titled after its first turn). */
const titleNow = (id: string): string => shell.get().chats?.find((chat) => chat.id === id)?.title ?? '';

/** Who changed it last: a conversation of the AI panel, by its title; or something outside RetainNote. */
function whoText(page: ReviewPage): string {
	const last = page.by.at(-1);
	if (!last || 'outside' in last) return t('RetainNote 外的 AI 或程序');
	const title = titleNow(last.conversation) || last.title || t('新对话');
	return last.agent ? t('{agent} 在对话《{title}》里', { agent: last.agent, title }) : t('对话《{title}》', { title });
}

/** What it was changed from, opened: the conversation (its 改动 card shows each file's change), else the page's versions. */
function look(page: ReviewPage): void {
	const last = page.by.at(-1);
	const host = reviewHost();
	if (!host) return;
	if (last && 'conversation' in last) host.openChat(last.conversation);
	else host.openHistory(page.slug);
}

const quietButton = 'rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-[var(--retainnote-fill-2)] hover:text-foreground';

/**
 * The bar over a page an AI made or changed that the author has not looked at since: what was changed, by whom, when;
 * 看改了什么 (the conversation, or the page's versions), 看过了. Nothing over any other page.
 */
export function ToReviewBar() {
	const { pages, current } = useStore(toReview);
	useStore(shell);
	const page = current ? pages.find((each) => each.slug === current) : undefined;
	if (!page) return null;
	const made = page.files.some((file) => file.path === 'index.md' && file.status === 'added');
	return (
		<div id="to-review-bar" role="status" className="flex flex-none items-center gap-2 border-b border-border bg-[var(--retainnote-fill)] py-1.5 pr-3 pl-5 text-[13px] text-foreground">
			<Eye aria-hidden className="size-4 flex-none text-muted-foreground" />
			<span className="flex-none font-medium">{made ? t('AI 写的页面，你还没看过') : t('AI 改过这一页，你还没看过')}</span>
			<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={page.files.map((file) => file.path).join('\n')}>
				{[filesText(page.files), whoText(page), timeAgo(page.last)].join(' · ')}
			</span>
			<button id="to-review-look" type="button" className={quietButton} onClick={() => look(page)}>
				{t('看改了什么')}
			</button>
			<button id="to-review-seen" type="button" className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-[var(--retainnote-fill-2)]" onClick={() => markSeen(page.slug)}>
				{t('看过了')}
			</button>
		</div>
	);
}

function Row({ page }: { page: ReviewPage }) {
	const title = reviewHost()?.title(page.slug) || page.slug;
	return (
		<div data-review={page.slug} className="group flex items-start gap-1 rounded-md hover:bg-[var(--retainnote-fill)]">
			<button type="button" className="min-w-0 flex-1 px-2 py-1.5 text-left outline-none" title={t('打开这个页面')} onClick={() => openToReview(page.slug)}>
				<span className="flex items-baseline gap-2">
					<span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{title}</span>
					<span className="flex-none text-xs text-muted-foreground tabular-nums">{timeAgo(page.last)}</span>
				</span>
				<span className="mt-0.5 block truncate text-xs text-muted-foreground">{[filesText(page.files), whoText(page)].join(' · ')}</span>
			</button>
			<button type="button" data-seen className={`${quietButton} mt-1 mr-1 flex-none opacity-0 group-hover:opacity-100 focus-visible:opacity-100`} onClick={() => markSeen(page.slug)}>
				{t('看过了')}
			</button>
		</div>
	);
}

/**
 * 待看, with how many: there only while there is one. Pinned (自定义侧栏), a row of the left column; else it is opened
 * from the ⊞ menu or ⌘K, over the foot of the column. Opened, the pages an AI made or changed that the author has not
 * looked at, the latest first; each opened, or let go (看过了).
 */
export function ToReviewItem({ pinned }: { pinned: boolean }) {
	const { pages, open } = useStore(toReview);
	useStore(shell);
	if (!pages.length) return null;
	return (
		<Popover open={open} onOpenChange={(next) => toReview.set({ open: next })}>
			{pinned ? (
				<PopoverTrigger asChild>
					<Item id="open-to-review" icon={Eye} count={pages.length} onContextMenu={(event) => functionMenu('review', event)}>
						{t('待看')}
					</Item>
				</PopoverTrigger>
			) : (
				<PopoverAnchor asChild>
					<span aria-hidden className="pointer-events-none absolute right-2 bottom-2 size-0" />
				</PopoverAnchor>
			)}
			<PopoverContent id="to-review" align={pinned ? 'start' : 'end'} side="right" sideOffset={8} collisionPadding={8} className="flex max-h-[min(520px,calc(100vh-80px))] w-[340px] flex-col p-0" onOpenAutoFocus={(event) => event.preventDefault()}>
				<div className="flex h-10 flex-none items-center border-b border-border px-3">
					<h2 className="text-[13px] font-semibold text-foreground">{t('待看')}</h2>
					<span className="ml-2 text-xs text-muted-foreground">{t('AI 写的、改的，你还没看过')}</span>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto p-1">
					{pages.map((page) => (
						<Row key={page.slug} page={page} />
					))}
				</div>
			</PopoverContent>
		</Popover>
	);
}
