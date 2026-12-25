import { lazy, Suspense } from 'react';
import { Bot, ListChecks } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { assistant, openAssistant } from '../common/assistant';
import { followUpWindow, inbox, openFollowUps } from '../common/inbox';
import { useStore } from '../common/store';
import { CountBadge, Item } from './SidebarButtons';
import { useShell } from './shell-state';

const FollowUpsDialog = lazy(() => import('./dialogs/FollowUpsDialog'));

/**
 * 助手, a row of the left column under the search box: its page (one long conversation: what the author said, from
 * the phone or here, the AI's answers, every notice) opened in AI 问答; how many notices are not read at its end. On
 * while its page is shown.
 */
export function AssistantRow() {
	const { view, chat } = useShell();
	const { conversation } = useStore(assistant);
	const { unread } = useStore(inbox);
	const { open } = useStore(followUpWindow);
	const shown = view === 'chat' && conversation !== null && chat === conversation;
	const label = t('助手');
	return (
		<div className="workspace-assistant flex items-center gap-1 px-2">
			<Item
				className="min-w-0 flex-1"
				id="open-assistant"
				icon={Bot}
				aria-pressed={shown}
				aria-label={label}
				aria-description={unread ? t('{count} 条未读', { count: unread }) : undefined}
				title={t('助手：和它说话，看全部通知')}
				onClick={() => void openAssistant()}
				end={unread > 0 ? <CountBadge id="assistant-unread" inline>{unread > 99 ? '99+' : unread}</CountBadge> : null}
			>
				{t('助手')}
			</Item>
			<button type="button" id="open-follow-ups" aria-haspopup="dialog" aria-expanded={open}
				className="flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-(length:--retainnote-fs-caption) text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
				onClick={openFollowUps}>
				<ListChecks aria-hidden className="size-3.5" />{t('今日跟进')}
			</button>
			{open && <Suspense fallback={null}><FollowUpsDialog onClose={() => followUpWindow.set({ open: false })} /></Suspense>}
		</div>
	);
}
