import { useContext, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { ItemsContext, type ToolItem } from './item-base';
import { Permission, Question } from './AskingItems';
import { Plan } from './ToolItems';
import { planPill } from './plan-pill';

/**
 * What sits just above the AI panel's input, as opencode docks them (packages/app/src/session/requests/
 * session-permission-dock.tsx, session-question-dock.tsx, composer/todo-pill.tsx; MIT, Copyright (c) 2025 opencode;
 * THIRD_PARTY_NOTICES.md): what the AI asks and waits for (leave to do something, a question), not to be scrolled away
 * from while it waits (in the conversation, a line where it was asked); and its plan, in a line, opened to all of it.
 */
export function Docks() {
	const context = useContext(ItemsContext);
	if (!context) return null;
	const { conversation, items } = context;
	const running = conversation?.state === 'running';
	// Waiting for the author: asked, not answered, while it works (stopped, they are not answered any more).
	const waiting = running ? items.filter((item): item is Extract<ConversationItem, { kind: 'permission' | 'question' }> => (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer)) : [];
	const pill = planPill(items, running);
	if (!waiting.length && !pill) return null;
	return (
		<div className="ai-dock">
			{pill && <PlanPill pill={pill} item={items[pill.at] as Extract<ConversationItem, { kind: 'plan' }>} />}
			{waiting.map((item) =>
				item.kind === 'permission' ? (
					<Permission key={item.id} item={item} tool={items.find((entry): entry is ToolItem => entry.kind === 'tool' && entry.id === item.toolCallId)} docked />
				) : (
					<Question key={item.id} item={item} docked />
				),
			)}
		</div>
	);
}

/** 「2/5 · the step it is at」; clicked, the whole plan (what its latest update changed marked) above it. */
function PlanPill({ pill, item }: { pill: NonNullable<ReturnType<typeof planPill>>; item: Extract<ConversationItem, { kind: 'plan' }> }) {
	const [open, setOpen] = useState(false);
	return (
		<div className={`ai-plan-pill${open ? ' is-open' : ''}`}>
			{open && (
				<div className="ai-plan-pill-list">
					<Plan item={item} />
				</div>
			)}
			<button type="button" className="ai-plan-pill-row" aria-expanded={open} title={open ? t('收起计划') : t('看整个计划')} onClick={() => setOpen(!open)}>
				<span className="ai-plan-pill-count">{`${pill.done}/${pill.total}`}</span>
				<span className="ai-plan-pill-step">{pill.finished ? t('计划都做完了') : pill.current}</span>
				<span className="ai-plan-pill-more" aria-hidden>›</span>
			</button>
		</div>
	);
}
