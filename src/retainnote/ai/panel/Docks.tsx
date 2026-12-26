import { useContext, useState, type ReactNode } from 'react';

import { ChevronDown, ChevronUp, Hourglass, ListChecks } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { setLimitAuto } from '../../api/conversations';
import { ItemsContext, type ToolItem } from './item-base';
import { Permission } from './AskingItems';
import { LockedCard, QuestionCard } from './Items';
import { Plan } from './ToolItems';
import { planPill } from './plan-pill';

/**
 * What sits just above the AI panel's input, as OpenChamber docks them (PermissionDock.tsx, FormDock.tsx, each a
 * ComposerFloatingPanel: glass, a header row with ⌃/⌄ to fold it; MIT, Copyright (c) 2025 Bohdan Triapitsyn;
 * THIRD_PARTY_NOTICES.md), after opencode's docks before them (packages/app/src/session/requests/
 * session-permission-dock.tsx, session-question-dock.tsx, composer/todo-pill.tsx; MIT, Copyright (c) 2025 opencode):
 * what the AI asks and waits for (leave to do something, a question), not to be scrolled away from while it waits (in
 * the conversation, a line where it was asked); its plan, in a line, opened to all of it; its usage limit reached.
 */
export function Docks() {
	const context = useContext(ItemsContext);
	if (!context) return null;
	const { conversation, items } = context;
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
			{waiting.map((item, at) => {
				// How far along the waiting ones this is (the dock's 「1/2」), when there are several.
				const place = waiting.length > 1 ? t('{at}/{of}', { at: at + 1, of: waiting.length }) : undefined;
				return item.kind === 'permission' ? (
					<LockedCard key={item.id} id="ai.card.permission">
						<Permission item={item} tool={items.find((entry): entry is ToolItem => entry.kind === 'tool' && entry.id === item.toolCallId)} docked place={place} />
					</LockedCard>
				) : (
					<QuestionCard key={item.id} item={item} docked place={place} />
				);
			})}
		</div>
	);
}

type PanelProps = {
	/** Its mark at the header's start (the dock's coloured icon). */
	mark: ReactNode;
	title: ReactNode;
	/** How far along (1/2), muted after the title. */
	count?: string;
	/** What the header says at its end (the tool asked about, dots, copy). */
	end?: ReactNode;
	folded: boolean;
	onFold(): void;
	className?: string;
	toggleClassName?: string;
	titleClassName?: string;
	children?: ReactNode;
};

/**
 * A panel over the input (ComposerFloatingPanel.tsx with its docks' header): its mark, ⌃/⌄, its title, how far along,
 * what else is said at the header's end; folded, the header alone (`compact`, 32px). The rest of `attrs` go on its root:
 * the card's own keys, its `data-asking`, focus.
 */
// From OpenChamber: packages/ui/src/components/chat/composer/ui/ComposerFloatingPanel.tsx, PermissionDock.tsx,
// FormDock.tsx (adapted: in the column's flow, not over the conversation, where it would hide the end of what it asks about).
export function DockPanel({ mark, title, count, end, folded, onFold, className, toggleClassName, titleClassName, children, ...attrs }: PanelProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> & { ref?: React.Ref<HTMLDivElement>; 'data-asking'?: string; 'data-asked'?: string }) {
	return (
		<div role="dialog" {...attrs} className={cn('oc-floating-panel oc-glass-popover oc-popup-motion', folded && 'is-folded', className)}>
			<div className="oc-floating-panel-head">
				<button
					type="button"
					className={cn('oc-floating-panel-toggle', toggleClassName)}
					aria-expanded={!folded}
					title={folded ? t('展开') : t('收起')}
					onClick={onFold}
					// Enter and Space here fold it; they are not the card's (allow, answer).
					onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && event.stopPropagation()}
				>
					{mark}
					{folded ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
					<span className={cn('oc-floating-panel-title', titleClassName)}>{title}</span>
					{count && <span className="oc-floating-panel-count">{count}</span>}
				</button>
				{end}
			</div>
			{!folded && children}
		</div>
	);
}

/** 「2/5 · the step it is at」, a folded panel; opened, the whole plan (what its latest update changed marked) in it. */
function PlanPill({ pill, item }: { pill: NonNullable<ReturnType<typeof planPill>>; item: Extract<ConversationItem, { kind: 'plan' }> }) {
	const [open, setOpen] = useState(false);
	return (
		<DockPanel
			className={cn('ai-plan-pill', open && 'is-open')}
			role="region"
			aria-label={t('计划')}
			toggleClassName="ai-plan-pill-row"
			titleClassName="ai-plan-pill-step"
			mark={<ListChecks className="is-mark is-plain" aria-hidden />}
			title={pill.finished ? t('计划都做完了') : pill.current}
			folded={!open}
			onFold={() => setOpen(!open)}
			end={<span className="ai-plan-pill-count">{`${pill.done}/${pill.total}`}</span>}
		>
			<div className="ai-plan-pill-list">
				<Plan item={item} />
			</div>
		</DockPanel>
	);
}

/**
 * 「额度用完了 · 14:00 恢复」: its usage limit reached (usage-limits.mjs), when it resets if it said; 到点自动接着做
 * (on unless turned off: the server goes on with it then, AgentSessions), 换个模型 to go on now with another. After
 * t3code's UsageLimitRecoveryBanner.tsx (MIT, Copyright (c) 2026 T3 Tools Inc.; THIRD_PARTY_NOTICES.md), in
 * OpenChamber's dock.
 */
function LimitCard({ conversation, item }: { conversation: string; item: Extract<ConversationItem, { kind: 'error' }> }) {
	const context = useContext(ItemsContext);
	const [pending, setPending] = useState<boolean | null>(null);
	const [folded, setFolded] = useState(false);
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
	const title = resetAt === null ? t('额度用完了') : ahead ? t('额度用完了 · {time} 恢复', { time: resetTime(resetAt) }) : t('额度应该已经恢复了');
	return (
		<DockPanel className="ai-limit" role="status" aria-label={title} titleClassName="ai-limit-title" mark={<Hourglass className="is-mark" aria-hidden />} title={title} folded={folded} onFold={() => setFolded(!folded)}>
			<div className="oc-floating-panel-actions ai-limit-actions">
				{ahead && (
					<label className="ai-limit-auto">
						<input type="checkbox" checked={auto} onChange={(event) => void turn(event.currentTarget.checked)} />
						<span>{t('到点自动接着做')}</span>
					</label>
				)}
				<span className="oc-spacer" />
				<button type="button" className="oc-button is-outline" onClick={() => context?.actions.pick('retry')}>
					{t('换个模型')}
				</button>
				{/* Reset by now (or not said when): tried again where it stopped. */}
				{!ahead && (
					<button type="button" className="oc-button is-primary" onClick={() => context?.actions.retry()}>
						{t('重试')}
					</button>
				)}
			</div>
		</DockPanel>
	);
}

/** When a usage limit resets: its time today, else its day and time. */
function resetTime(at: number): string {
	const when = new Date(at);
	const time = `${when.getHours()}:${String(when.getMinutes()).padStart(2, '0')}`;
	return when.toDateString() === new Date().toDateString() ? time : t('{month}月{day}日 {time}', { month: when.getMonth() + 1, day: when.getDate(), time });
}
