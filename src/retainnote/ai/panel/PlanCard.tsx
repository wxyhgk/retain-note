import { useContext, useMemo, useState } from 'react';

import { ChevronDown, ClipboardList, RotateCcw, SquareCheck } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { ItemsContext, Markdown, useItems, type ToolItem } from './item-base';
import { NamedCopy } from './copy-button';
import { planDiff, planHistory, planOptionWords } from './plan-diff';
import { ActivityRow } from './activity/activity-row';
import { RailIcon } from './activity/rail-icon';
import { useDisclosure } from './activity/disclosure-store';
import type { ActivityStep } from './activity/model';

type ToolStep = ActivityStep & { item: ToolItem; tool: NonNullable<ActivityStep['tool']> };

/**
 * A plan the AI asks to be approved before it builds (Claude Code's ExitPlanMode): the plan, copied with a button;
 * where there was one before it in the conversation, what changed since (shown first: that is what is new to read);
 * the ways on the agent offers, each in RetainNote's words (its own on hover). On its turn's timeline, a step saying
 * what became of it, opened to the plan. The logic after Kettu's plan card
 * (src/renderer/src/features/session/entries/plan-card.tsx); drawn RetainNote's way.
 */

type Permission = Extract<ConversationItem, { kind: 'permission' }>;
export type PlanAsked = { plan: string; version: number; previous: string | null };

export const planTitle = (version: number) => (version > 1 ? t('计划（第 {version} 版）', { version }) : t('计划'));

/** What changed since the plan before: the removed and added lines, the unchanged ones counted. */
function PlanChanges({ previous, plan }: { previous: string; plan: string }) {
	const lines = planDiff(previous, plan);
	if (!lines.some((line) => line.kind !== 'same')) return <p className="ai-plan-changes-none">{t('和上一版一样')}</p>;
	return (
		<ul className="ai-plan-changes" aria-label={t('和上一版比改了什么')}>
			{lines.map((line, at) =>
				line.kind === 'same' ? (
					<li key={at} data-kind="same">
						{t('⋯ 没改的 {count} 行', { count: line.count })}
					</li>
				) : (
					<li key={at} data-kind={line.kind}>
						<span className="ai-plan-change-sign" aria-label={line.kind === 'added' ? t('加了') : t('删了')}>
							{line.kind === 'added' ? '+' : '−'}
						</span>
						<span className="ai-plan-change-text">{line.text}</span>
					</li>
				),
			)}
		</ul>
	);
}

/** The plan, or what changed since the one before (the two to choose from where there was one). */
function PlanBody({ asked }: { asked: PlanAsked }) {
	const { actions } = useItems();
	const [view, setView] = useState<'plan' | 'changes'>(asked.previous ? 'changes' : 'plan');
	return (
		<>
			<div className="ai-plan-card-bar">
				{asked.previous !== null && (
					<div className="ai-plan-views" role="group" aria-label={t('看哪个')}>
						<button type="button" aria-pressed={view === 'changes'} onClick={() => setView('changes')}>
							{t('改了什么')}
						</button>
						<button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>
							{t('整个计划')}
						</button>
					</div>
				)}
				<span className="ai-plan-card-copy">
					<NamedCopy copy={() => actions.copy(asked.plan, null)} />
				</span>
			</div>
			<div className="ai-plan-card-body">{view === 'changes' && asked.previous !== null ? <PlanChanges previous={asked.previous} plan={asked.plan} /> : <Markdown className="ai-tool-text" text={asked.plan} />}</div>
		</>
	);
}

/**
 * Waiting for the author, above the input (Docks.tsx): the plan and the ways on. `send` answers with an option. In the
 * dock's panel (`docked`), its title is the panel's header (AskingItems.tsx), not a head of its own.
 */
export function PlanApproval({ item, asked, answered, send, docked = false }: { item: Permission; asked: PlanAsked; answered: boolean; send(optionId: string): void; docked?: boolean }) {
	const allows = item.options.filter((option) => option.kind.startsWith('allow'));
	const keep = item.options.find((option) => option.kind.startsWith('reject'));
	const first = allows.length > 0;
	return (
		<>
			{!docked && (
				<div className="ai-plan-card-head">
					<ClipboardList className="ai-plan-card-icon" aria-hidden />
					<span className="ai-plan-card-title">{planTitle(asked.version)}</span>
					<span className="ai-plan-card-ask">{t('等你批准')}</span>
				</div>
			)}
			<PlanBody asked={asked} />
			<div className="ai-permission-choices ai-plan-choices">
				{[...allows, ...(keep ? [keep] : [])].map((option) => {
					const words = planOptionWords(option);
					return (
						<button key={option.optionId} type="button" className={option.kind.startsWith('allow') ? 'is-allow' : 'is-reject'} title={words.hint} disabled={answered} onClick={(event) => event.nativeEvent.isTrusted && send(option.optionId)}>
							{words.label}
						</button>
					);
				})}
				<span className="ai-keys-hint">{first ? (keep ? t('回车选第一个 · Esc {keep}', { keep: planOptionWords(keep).label }) : t('回车选第一个')) : t('Esc 拒绝')}</span>
			</div>
		</>
	);
}

/** What became of a plan: 已批准 · how, 没批准，继续计划; none yet (waiting, or stopped). */
function planAnswer(item: Permission | undefined, waiting = false): string {
	const chosen = item?.options.find((option) => option.optionId === item.chosen);
	if (!chosen) return waiting ? t('等你批准') : t('没有回答（已停止）');
	return chosen.kind.startsWith('allow') ? t('已批准 · {how}', { how: planOptionWords(chosen).label }) : t('没批准，继续计划');
}

/**
 * A plan's step on its turn's timeline (the tool call that asked it, its leave folded into it: activity/model.ts):
 * 「计划（第 2 版） 已批准 · 开始做（…）」; opened, the plan, or what changed since the one before.
 */
export function PlanToolRow({ step }: { step: ToolStep }) {
	const items = useContext(ItemsContext)?.items;
	const asked = useMemo(() => (items ? planHistory(items, step.item.id) : null), [items, step.item.id]);
	const permission = items?.find((entry): entry is Permission => entry.kind === 'permission' && entry.toolCallId === step.item.id);
	const waiting = step.tool.status === 'awaiting';
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false });
	if (!asked) return null;
	return (
		<ActivityRow
			stepKey={step.key}
			status={step.tool.status}
			attributes={{ 'data-kind': 'plan-approval', 'data-tool': step.item.id }}
			marker={<RailIcon icon={ClipboardList} status={step.tool.status} label={planTitle(asked.version)} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			detail={() => (
				<div className="ai-plan-step-body">
					<PlanBody asked={asked} />
				</div>
			)}
		>
			<span className="activity-label">
				<span className="activity-name">{planTitle(asked.version)}</span>
				<span className="activity-words ai-plan-step-answer">{planAnswer(permission, waiting)}</span>
			</span>
		</ActivityRow>
	);
}

/** Answered, in the conversation: a line saying what became of the plan, the plan under it once opened. */
export function PlanSettled({ item, asked }: { item: Permission; asked: PlanAsked }) {
	const [open, setOpen] = useState(false);
	const approved = item.options.find((option) => option.optionId === item.chosen)?.kind.startsWith('allow') ?? false;
	const Icon = approved ? SquareCheck : RotateCcw;
	const answer = planAnswer(item);
	return (
		<div className={cn('ai-plan-settled', open && 'is-open')} data-answer={approved ? 'allow' : 'reject'}>
			<div className="ai-permission is-answered is-line">
				<span className="ai-tool-icon">
					<Icon aria-hidden />
				</span>
				<span className="ai-permission-what ai-plan-settled-title">{planTitle(asked.version)}</span>
				<span className="ai-permission-answer">{answer}</span>
				<button type="button" className="ai-plan-settled-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
					{open ? t('收起计划') : t('看计划')}
					<ChevronDown aria-hidden />
				</button>
			</div>
			{open && (
				<div className="ai-plan-settled-body">
					<PlanBody asked={asked} />
				</div>
			)}
		</div>
	);
}
