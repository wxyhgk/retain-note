import { lazy, Suspense } from 'react';
import { Bot, ListChecks } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { assistant, openAssistant } from '../common/assistant';
import { followUpWindow, inbox, openFollowUps } from '../common/inbox';
import { useStore } from '../common/store';
import { DropdownMenuItem } from '@retainnote/ui/dropdown-menu';
import { useShell } from './shell-state';

const FollowUpsDialog = lazy(() => import('./dialogs/FollowUpsDialog'));

/** The dialog must stay mounted after its workspace menu closes. */
export function FollowUps() {
	const { open } = useStore(followUpWindow);
	return open ? <Suspense fallback={null}><FollowUpsDialog onClose={() => followUpWindow.set({ open: false })} /></Suspense> : null;
}

export function AssistantMenuItems({ className }: { className: string }) {
	const { view, chat } = useShell();
	const { conversation } = useStore(assistant);
	const { unread } = useStore(inbox);
	const shown = view === 'chat' && conversation !== null && chat === conversation;
	return (
		<>
			<DropdownMenuItem
				className={className}
				id="open-assistant"
				aria-current={shown ? 'page' : undefined}
				aria-label={t('助手')}
				aria-description={unread ? t('{count} 条未读', { count: unread }) : undefined}
				onSelect={() => void openAssistant()}
			>
				<Bot aria-hidden />
				{t('助手')}
				{unread > 0 && <span className="ml-auto text-muted-foreground tabular-nums">{unread > 99 ? '99+' : unread}</span>}
			</DropdownMenuItem>
			<DropdownMenuItem className={className} id="open-follow-ups" aria-haspopup="dialog" onSelect={() => openFollowUps()}>
				<ListChecks aria-hidden />
				{t('今日跟进')}
			</DropdownMenuItem>
		</>
	);
}
