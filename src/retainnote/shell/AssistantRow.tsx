import { Bot } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { assistant, openAssistant } from '../common/assistant';
import { inbox } from '../common/inbox';
import { useStore } from '../common/store';
import { CountBadge, Item } from './SidebarButtons';
import { useShell } from './shell-state';

/**
 * 助手, a row of the left column under the search box: its page (one long conversation: what the author said, from
 * the phone or here, the AI's answers, every notice) opened in AI 问答; how many notices are not read at its end. On
 * while its page is shown.
 */
export function AssistantRow() {
	const { view, chat } = useShell();
	const { conversation } = useStore(assistant);
	const { unread } = useStore(inbox);
	const shown = view === 'chat' && conversation !== null && chat === conversation;
	const label = t('助手');
	return (
		<div className="px-2 pt-3">
			<Item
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
		</div>
	);
}
