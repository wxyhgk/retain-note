import { Fragment, useState, type ReactNode } from 'react';
import { Bell, CalendarClock, CircleHelp, Cpu, Inbox as InboxIcon, MessageSquareText, Newspaper, Settings, Sparkles, Telescope, Undo2, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import { Tip } from '@retainnote/ui/tooltip';
import type { InboxItem } from '../api/notices';
import { timeAgo } from '../common/time-ago';
import { goTo, inbox, markRead, noticeKindName, undoSettingNotice } from '../common/inbox';
import { useStore } from '../common/store';
import { CountBadge, ICON_BUTTON } from './SidebarButtons';

/** Each kind's icon. */
const ICONS: Record<string, LucideIcon> = { job: Cpu, 'ai-done': Sparkles, 'ai-waiting': CircleHelp, automation: CalendarClock, brief: Newspaper, found: Telescope, 'ai-message': MessageSquareText, 'settings-change': Settings };

/** Where it went besides here, said quietly. */
function whereText(item: InboxItem): string {
	if (item.outcome === 'sent') return t('已发到 QQ');
	if (item.outcome === 'held') return t('免打扰后发到 QQ');
	return '';
}

/** A line of a short Markdown body: **bold** and `code` as such, the rest as it is (no links, no HTML). */
function inline(line: string): ReactNode[] {
	return line.split(/(\*\*[^*]+\*\*|`[^`]+`)/u).map((part, at) => {
		if (/^\*\*[^*]+\*\*$/u.test(part)) return <strong key={at}>{part.slice(2, -2)}</strong>;
		if (/^`[^`]+`$/u.test(part)) return <code key={at} className="rounded-xs bg-accent px-1 text-(length:--retainnote-fs-caption)">{part.slice(1, -1)}</code>;
		return <Fragment key={at}>{part}</Fragment>;
	});
}

/** A notice's body, short: its lines, a list's items as such. */
function Body({ text }: { text: string }) {
	const lines = text.split('\n').map((line) => line.trimEnd()).filter((line) => line.trim());
	return (
		<div className="inbox-body mt-0.5 line-clamp-4 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">
			{lines.map((line, at) => {
				const item = /^\s*[-*]\s+(.*)$/u.exec(line);
				return (
					<p key={at} className={cn('m-0 overflow-hidden text-ellipsis', item && 'pl-2.5 -indent-2.5')}>
						{item ? <>· {inline(item[1]!)}</> : inline(line)}
					</p>
				);
			})}
		</div>
	);
}

function UndoSetting({ id }: { id: string }) {
	const [saving, setSaving] = useState(false);
	const label = t('撤销设置修改');
	async function undo() {
		setSaving(true);
		try {
			await undoSettingNotice(id);
		} finally {
			setSaving(false);
		}
	}
	return (
		<Tip label={label}>
			<button type="button" aria-label={label} disabled={saving} onClick={() => void undo()} className="mt-1.5 mr-1 grid size-7 flex-none place-items-center rounded-md text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground disabled:opacity-40">
				<Undo2 aria-hidden className="size-4" />
			</button>
		</Tip>
	);
}

function Row({ item, canUndoSettings }: { item: InboxItem; canUndoSettings: boolean }) {
	const Icon = ICONS[item.kind] ?? Bell;
	const where = whereText(item);
	const goes = Boolean(item.conversation || item.page);
	const undo = item.settingUndo === 'undone' ? t('已撤销') : item.settingUndo === 'unavailable' ? t('无法撤销') : '';
	return (
		<div className="flex items-start">
			<button
				type="button"
				data-notice={item.id}
				data-kind={item.kind}
				data-unread={item.read ? undefined : ''}
				className="inbox-item flex min-w-0 flex-1 gap-2.5 rounded-sm px-2 py-2 text-left outline-none hover:bg-(--retainnote-hover) focus-visible:bg-(--retainnote-hover)"
				title={goes ? (item.conversation ? t('打开这个对话') : t('打开这个页面')) : undefined}
				onClick={() => goTo(item)}
			>
				<span className="relative mt-0.5 grid size-6 flex-none place-items-center rounded-md bg-accent text-muted-foreground">
					<Icon aria-hidden className="size-3.5" />
					{!item.read && <span aria-label={t('未读')} className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground ring-2 ring-popover" />}
				</span>
				<span className="min-w-0 flex-1">
					<span className="flex items-baseline gap-2">
						<span className={cn('min-w-0 flex-1 truncate text-(length:--retainnote-fs-ui) text-foreground', !item.read && 'font-semibold')}>{item.title}</span>
						<span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{timeAgo(item.at)}</span>
					</span>
					{item.body && <Body text={item.body} />}
					<span className="mt-0.5 block text-(length:--retainnote-fs-caption) text-muted-foreground">{[noticeKindName(item.kind), where, undo].filter(Boolean).join(' · ')}</span>
				</span>
			</button>
			{canUndoSettings && item.kind === 'settings-change' && item.key && !item.settingUndo && <UndoSetting id={item.id} />}
		</div>
	);
}

/**
 * 消息: the tray of the top row, with how many are not read; opened, the notices the RetainNote told the author of
 * (common/inbox.ts), the latest first, each opened at what it is about; 全部已读.
 */
export function Inbox() {
	const { items, unread, open, canUndoSettings, canMarkRead } = useStore(inbox);
	const label = unread ? t('消息（{count} 条未读）', { count: unread }) : t('消息');
	return (
		<Popover open={open} onOpenChange={(next) => inbox.set({ open: next })}>
			<Tip label={label} side="bottom">
				<PopoverTrigger asChild>
					{/* A button of the top row, as Notion's inbox (Sidebar.tsx): its tray, how many are unread in its corner. */}
					<button id="open-inbox" type="button" aria-label={label} className={ICON_BUTTON}>
						<InboxIcon aria-hidden className="size-4" strokeWidth={1.75} />
						{unread > 0 && <CountBadge id="inbox-unread">{unread > 99 ? '99+' : unread}</CountBadge>}
					</button>
				</PopoverTrigger>
			</Tip>
			<PopoverContent id="inbox" align="start" side="right" sideOffset={8} collisionPadding={8} className="flex max-h-[min(520px,calc(100vh-80px))] w-[340px] flex-col p-0" onOpenAutoFocus={(event) => event.preventDefault()}>
				<div className="flex h-10 flex-none items-center justify-between border-b border-border pr-2 pl-3">
					<h2 className="text-(length:--retainnote-fs-ui) font-semibold text-foreground">{t('消息')}</h2>
					<button id="inbox-read-all" type="button" disabled={!unread || !canMarkRead} title={!canMarkRead ? t('只能在 RetainNote 桌面端标记消息已读') : undefined} className="rounded-md px-2 py-1 text-(length:--retainnote-fs-caption) text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground disabled:pointer-events-none disabled:opacity-40" onClick={() => void markRead()}>
						{t('全部已读')}
					</button>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto p-1">
					{items.length ? (
						items.map((item) => <Row key={item.id} item={item} canUndoSettings={canUndoSettings} />)
					) : (
						<p className="px-3 py-8 text-center text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有消息。算完的计算、AI 做完的事、定时任务的结果和 AI 主动告诉你的话，都会放在这里。')}</p>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
