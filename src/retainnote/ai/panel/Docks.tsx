import { useContext, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { setLimitAuto } from '../../api/conversations';
import { ItemsContext, type ToolItem } from './item-base';
import { Permission, Question } from './AskingItems';
import { CardSlot, permissionProps, questionProps } from './Items';
import { Plan } from './ToolItems';
import { planPill } from './plan-pill';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';

/**
 * What sits just above the AI panel's input, as opencode docks them (packages/app/src/session/requests/
 * session-permission-dock.tsx, session-question-dock.tsx, composer/todo-pill.tsx; MIT, Copyright (c) 2025 opencode;
 * THIRD_PARTY_NOTICES.md): what the AI asks and waits for (leave to do something, a question), not to be scrolled away
 * from while it waits (in the conversation, a line where it was asked); and its plan, in a line, opened to all of it.
 */
export function Docks() {
	const context = useContext(ItemsContext);
	if (!context) return null;
	const { conversation, items, actions } = context;
	const running = conversation?.state === 'running';
	// Waiting for the author: asked, not answered, while it works (stopped, they are not answered any more).
	const waiting = running ? items.filter((item): item is Extract<ConversationItem, { kind: 'permission' | 'question' }> => (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer)) : [];
	const pill = planPill(items, running);
	// Stopped by its usage limit, nothing said since: when it resets, and whether it goes on then.
	const last = items.at(-1);
	const limited = !running && conversation && last?.kind === 'error' && last.limit && !last.limit.resumed ? last : null;
	if (!waiting.length && !pill && !limited) return null;
	return (
		<div className="ai-dock">
			{limited && conversation && <LimitCard conversation={conversation.id} item={limited} />}
			{pill && <PlanPill pill={pill} item={items[pill.at] as Extract<ConversationItem, { kind: 'plan' }>} />}
			{waiting.map((item) =>
				item.kind === 'permission' ? (
					<CardSlot key={item.id} id="ai.card.permission" props={permissionProps(item, conversation?.id ?? null, actions)}>
						<Permission item={item} tool={items.find((entry): entry is ToolItem => entry.kind === 'tool' && entry.id === item.toolCallId)} docked />
					</CardSlot>
				) : (
					<CardSlot key={item.id} id="ai.card.question" props={questionProps(item, conversation?.id ?? null, actions)}>
						<Question item={item} docked />
					</CardSlot>
				),
			)}
		</div>
	);
}

/** 「2/5 · the step it is at」; clicked, the whole plan (what its latest update changed marked) above it. */
function PlanPill({ pill, item }: { pill: NonNullable<ReturnType<typeof planPill>>; item: Extract<ConversationItem, { kind: 'plan' }> }) {
	const [open, setOpen] = useState(false);
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-plan-pill${open ? ' is-open' : ''}`}>
				<CollapsibleContent className="ai-plan-pill-list">
					<Plan item={item} />
				</CollapsibleContent>
				<CollapsibleTrigger asChild>
					<button type="button" className="ai-plan-pill-row" title={open ? t('收起计划') : t('看整个计划')}>
						<span className="ai-plan-pill-count">{`${pill.done}/${pill.total}`}</span>
						<span className="ai-plan-pill-step">{pill.finished ? t('计划都做完了') : pill.current}</span>
						<span className="ai-plan-pill-more" aria-hidden>›</span>
					</button>
				</CollapsibleTrigger>
			</div>
		</Collapsible>
	);
}

/**
 * 「额度用完了 · 14:00 恢复」: its usage limit reached (usage-limits.mjs), when it resets if it said; 到点自动接着做
 * (on unless turned off: the server goes on with it then, AgentSessions), 换个模型 to go on now with another. After
 * t3code's UsageLimitRecoveryBanner.tsx (MIT, Copyright (c) 2026 T3 Tools Inc.; THIRD_PARTY_NOTICES.md).
 */
function LimitCard({ conversation, item }: { conversation: string; item: Extract<ConversationItem, { kind: 'error' }> }) {
	const context = useContext(ItemsContext);
	const [pending, setPending] = useState<boolean | null>(null);
	const limit = item.limit!;
	const auto = pending ?? limit.auto;
	const resetAt = limit.resetAt;
	const ahead = resetAt !== null && resetAt > Date.now();
	async function turn(on: boolean): Promise<void> {
		setPending(on);
		try {
			await setLimitAuto(conversation, item.id, on);
		} finally {
			setPending(null);
		}
	}
	return (
		<div className="ai-limit" role="status">
			<div className="ai-limit-title">{resetAt === null ? t('额度用完了') : ahead ? t('额度用完了 · {time} 恢复', { time: resetTime(resetAt) }) : t('额度应该已经恢复了')}</div>
			<div className="ai-limit-actions">
				{ahead && (
					<label className="ai-limit-auto">
						<input type="checkbox" checked={auto} onChange={(event) => void turn(event.currentTarget.checked)} />
						<span>{t('到点自动接着做')}</span>
					</label>
				)}
				{/* Reset by now (or not said when): tried again where it stopped. */}
				{!ahead && (
					<button type="button" onClick={() => context?.actions.retry()}>
						{t('重试')}
					</button>
				)}
				<button type="button" onClick={() => context?.actions.pick('retry')}>
					{t('换个模型')}
				</button>
			</div>
		</div>
	);
}

/** When a usage limit resets: its time today, else its day and time. */
function resetTime(at: number): string {
	const when = new Date(at);
	const time = `${when.getHours()}:${String(when.getMinutes()).padStart(2, '0')}`;
	return when.toDateString() === new Date().toDateString() ? time : t('{month}月{day}日 {time}', { month: when.getMonth() + 1, day: when.getDate(), time });
}
