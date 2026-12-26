import { useState } from 'react';
import { Bell, CalendarClock, CircleHelp, Cpu, MessageSquareText, Newspaper, Settings, Sparkles, Telescope, type LucideIcon } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { inbox, noticeKindName, openFollowUps, openNoticeConversation, undoSettingNotice, whereText } from '../../common/inbox';
import { useStore } from '../../common/store';
import { Markdown, useItems } from './item-base';

/** Each kind's icon. */
const ICONS: Record<string, LucideIcon> = { job: Cpu, 'ai-done': Sparkles, 'ai-waiting': CircleHelp, automation: CalendarClock, brief: Newspaper, found: Telescope, 'ai-message': MessageSquareText, 'settings-change': Settings };

/** When: the time of day, the day too when it was not today. */
function whenText(at: number): string {
	const date = new Date(at);
	const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
	const today = new Date();
	const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
	return sameDay ? time : `${date.getMonth() + 1}-${date.getDate()} ${time}`;
}

function UndoSetting({ id }: { id: string }) {
	const [saving, setSaving] = useState(false);
	async function undo() {
		setSaving(true);
		try {
			await undoSettingNotice(id);
		} finally {
			setSaving(false);
		}
	}
	return (
		<button type="button" className="ai-status-fix ai-notified-undo" disabled={saving} onClick={() => void undo()}>
			{t('撤销设置修改')}
		</button>
	);
}

/**
 * A notice the RetainNote told the author (its 消息), put in the 助手's conversation as it came
 * (server/notify/assistant.mjs): the RetainNote's, a quiet card apart from what was said, so that what the author says
 * after it is read as about it. Its kind and where it went (QQ, Telegram); a dot while it is not read in 消息; what it is
 * about opened (its conversation, its page: beside the conversation); a settings change undone here.
 */
export function Notified({ item }: { item: Extract<ConversationItem, { kind: 'notified' }> }) {
	const { actions } = useItems();
	const { items, canUndoSettings } = useStore(inbox);
	const kept = item.inbox ? items.find((each) => each.id === item.inbox) : undefined;
	const Icon = ICONS[item.notice] ?? Bell;
	const where = whereText(item.outcome, item.channels);
	const unread = kept ? !kept.read : false;
	const undone = kept?.settingUndo === 'undone' ? t('已撤销') : kept?.settingUndo === 'unavailable' ? t('无法撤销') : '';
	const undo = canUndoSettings && kept?.kind === 'settings-change' && kept.key && !kept.settingUndo;
	const at = new Date(item.at);
	return (
		<div className="ai-notified" data-notice={item.notice} data-inbox={item.inbox} data-unread={unread ? '' : undefined}>
			<p className="ai-notified-head">
				<Icon aria-hidden />
				<span className="ai-notified-kind">{[noticeKindName(item.notice), where].filter(Boolean).join(' · ')}</span>
				{unread && <span className="ai-notified-dot" role="img" aria-label={t('未读')} />}
				<time dateTime={at.toISOString()}>{whenText(item.at)}</time>
			</p>
			<p className="ai-notified-title">{item.title}</p>
			{item.body ? <Markdown text={item.body} className="ai-notified-body" /> : null}
			{item.conversation || item.page || undo || undone || item.notice === 'follow-up' || item.notice === 'brief' ? (
				<p className="ai-notified-acts">
					{item.notice === 'follow-up' || item.notice === 'brief' ? (
						<button type="button" className="ai-status-fix ai-notified-open" onClick={openFollowUps}>{t('今日跟进')}</button>
					) : null}
					{item.conversation ? (
						<button type="button" className="ai-status-fix ai-notified-open" data-open="conversation" onClick={() => openNoticeConversation(item.conversation!)}>
							{t('打开对话')}
						</button>
					) : null}
					{item.page ? (
						<button type="button" className="ai-status-fix ai-notified-open" data-open="page" onClick={() => actions.openArticle(item.page!)}>
							{t('打开页面')}
						</button>
					) : null}
					{undo && kept ? <UndoSetting id={kept.id} /> : null}
					{undone ? <span className="ai-notified-undone">{undone}</span> : null}
				</p>
			) : null}
		</div>
	);
}
