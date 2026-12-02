import { memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Archive, Hourglass, Info, MessageCircleQuestion, ShieldCheck, ShieldQuestion, ShieldX } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { Item, itemProps } from '../Items';
import { ItemsContext, type ToolItem } from '../item-base';
import type { Reply } from '../turn-layout';
import { ActivityRenderContext, type ActivityRender } from './activity-context';
import { ActivityHeader, elapsedLabel, SEPARATOR } from './activity-header';
import { useLiveElapsed } from './use-live-elapsed';
import { openDisclosures } from './disclosure-store';
import { activitySteps, approvalOf, disclosureKeysFor, groupActivitySteps, summarizeActivity, type ActivityItem, type ActivityStep, type StepStatus } from './model';
import { CommandGroupRow, CommandRow, EditRow, ExploreGroupRow, ExploreRow, GenericRow, HostedRow, NoteRow, PlanRow, SubagentsRow, ThoughtRow, toolText, useRelative } from './rows';
import { kindText, toolIcon } from './step-visuals';
import { toolNameOf } from '../tool-words';
import { TimelineFoot } from './timeline-foot';
import { SlotItems, SlotOne, useOnMap, useSlotsVersion } from '../../../slots/Slot';
import { slotService } from '../../../slots/slot-host';

/**
 * A turn's work as a reply shows it (Transcript.tsx draws one per turn): its capsule, 「执行过程 12 步 · 1 次失败 · 1 分钟
 * 4 秒」, over a timeline of its steps, a row each on a rail (thoughts, tool calls, the words said between them, the
 * plan, what it asked), ending on a foot: the turning ring while it goes on, then 「收起 12 步 · 1 分钟 4 秒」. The
 * capsule folds the timeline away (its answer, after it, stays).
 *
 * After codeg's src/components/message/activity/activity-timeline.tsx (`ActivityTimeline`, `StepView`,
 * `ToolStepView`) and src/components/message/completed-turn-content.tsx (`CompletedTurnContent`: the capsule, the
 * fold, the foot, the failure link), Apache-2.0; THIRD_PARTY_NOTICES.md.
 */

type ToolStep = ActivityStep & { item: ToolItem; tool: NonNullable<ActivityStep['tool']> };
const isTool = (step: ActivityStep): step is ToolStep => Boolean(step.tool);

const begins = (item: ConversationItem) => item.kind === 'user' && !item.steer;

export const ReplyView = memo(function ReplyView({ reply, pictures, onToggle }: { reply: Reply; pictures: string[]; onToggle: (open: boolean) => void }) {
	const { conversation, items } = useContext(ItemsContext)!;
	const relative = useRelative();
	const running = conversation?.state === 'running';
	const head = reply.head;
	// Still being written: its turn going on (one said in between in: of the latest turn).
	// (By ids, not by the items themselves: each bit of a thought or of words streamed in is a new item.)
	const live = running && (head ? head.live : items.findLast(begins)?.id === items.slice(0, items.findIndex((item) => item.id === reply.items[0]!.id)).findLast(begins)?.id);
	const steps = useMemo(() => activitySteps(reply.items, relative), [reply.items, relative]);
	const summary = useMemo(() => summarizeActivity(steps), [steps]);
	const rows = useMemo(() => groupActivitySteps(steps), [steps]);
	const render = useMemo<ActivityRender>(() => ({ live, recoveredKeys: summary.recoveredKeys, relative }), [live, summary.recoveredKeys, relative]);
	const open = head ? head.open : true;
	const headerRef = useRef<HTMLDivElement>(null);
	const barRef = useRef<HTMLDivElement>(null);
	const turnRef = useRef<HTMLDivElement>(null);
	const bodyId = useId();
	const turn = head?.turn ?? null;
	// Going on: how long so far, counted each second (the clock that was a line of its own at the conversation's end).
	const going = useLiveElapsed(`turn:${head?.id ?? ''}`, Boolean(live && turn && !turn.endedAt), turn?.startedAt);
	const elapsed = turn?.endedAt ? elapsedLabel(Math.max(0, turn.endedAt - turn.startedAt)) : going !== null ? elapsedLabel(going) : null;
	const awaiting = steps.some((step) => step.tool?.status === 'awaiting');
	const working = live && !awaiting;
	const failureKey = summary.firstUnrecoveredKey;
	// The capsule's red 「N 次失败」: the turn opened at the first failure nothing redid (its row, and its group's).
	const jumpToFailure = useCallback(() => {
		if (!failureKey) return;
		openDisclosures(disclosureKeysFor(rows, failureKey));
		if (!open) onToggle(true);
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const found = turnRef.current?.querySelectorAll(`[data-step-key="${CSS.escape(failureKey)}"]`);
				found?.[found.length - 1]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
			}),
		);
	}, [failureKey, rows, open, onToggle]);
	// Folded from its foot: the capsule brought into view first (it may be far above), then the steps folded under it.
	const foldBack = useCallback(
		(control: HTMLButtonElement) => {
			const focused = control.ownerDocument.activeElement === control;
			// Held at the top (sticky), the capsule is in view where it is held, not where it is in the turn: the turn's
			// top brought there when it is above it.
			const turn = turnRef.current;
			const scroller = turn?.closest('.ai-transcript');
			if (turn && scroller && turn.getBoundingClientRect().top < scroller.getBoundingClientRect().top) turn.scrollIntoView({ block: 'start' });
			else headerRef.current?.scrollIntoView({ block: 'nearest' });
			onToggle(false);
			if (focused) headerRef.current?.querySelector<HTMLElement>('button[aria-expanded]')?.focus({ preventScroll: true });
		},
		[onToggle],
	);
	const stuck = useStuck(barRef, open && Boolean(head));
	const what = [summary.steps > 0 ? t('{count} 步', { count: summary.steps }) : null, elapsed].filter(Boolean).join(SEPARATOR) || t('执行过程');
	return (
		<ActivityRenderContext.Provider value={render}>
			<div ref={turnRef} className={cn('activity-reply', live && 'is-live')} data-open={open || undefined} data-stuck={stuck || undefined}>
				{head ? (
					// Its bar: what stays at the top while the steps are scrolled through (open), the width of the conversation
					// covered round the capsule then, so that the steps passing under it do not show beside it.
					// A slot (slots/Slot.tsx): the capsule, and what plugins and 改装 put beside it, hid or put in its place.
					<div ref={barRef} className="activity-capsule-bar" data-slot="ai.turn.header">
						<SlotItems
							name="ai.turn.header"
							props={{ conversation: conversation?.id ?? null, turn: head.id, steps: summary.steps, failed: summary.unrecovered, completed: !live, elapsed }}
							builtins={[
								{
									id: 'ai.turn.capsule',
									render: (attrs) => (
										<ActivityHeader
											{...attrs}
											ref={headerRef}
											turnId={head.id}
											summary={summary}
											completed={!live}
											hasSteps={steps.length > 0}
											elapsed={elapsed}
											pictures={pictures}
											onJumpToFailure={failureKey ? jumpToFailure : undefined}
											toggle={head.foldable ? { open, onToggle: () => onToggle(!open), controls: bodyId } : undefined}
										/>
									),
								},
							]}
						/>
					</div>
				) : null}
				{open ? (
					<ol id={bodyId} className="activity-timeline" data-headed={head ? '' : undefined} aria-label={t('执行过程')}>
						{rows.map((row, at) => (
							<ActivityItemView key={row.key} row={row} last={at === rows.length - 1} live={live} />
						))}
						{head && (working || head.foldable) ? <TimelineFoot working={working} what={what} onFold={foldBack} /> : null}
					</ol>
				) : null}
			</div>
		</ActivityRenderContext.Provider>
	);
});

/**
 * Whether the capsule of an open turn is held at the top of the conversation (sticky: its steps scrolled under it), as
 * the scroller sees it: then, and only then, its bar is drawn as wide as the conversation (ai-panel.css).
 */
function useStuck(capsuleBar: { current: HTMLElement | null }, on: boolean): boolean {
	const [stuck, setStuck] = useState(false);
	useEffect(() => {
		const bar = capsuleBar.current;
		const scroller = bar?.closest('.ai-transcript');
		if (!on || !bar || !scroller || typeof IntersectionObserver === 'undefined') return setStuck(false);
		// Held 8px from the top (ai-panel.css): no longer all below a line 9px from it, and above it.
		const seen = new IntersectionObserver(
			([entry]) => {
				const top = entry?.rootBounds?.top;
				setStuck(Boolean(entry && top !== undefined && entry.intersectionRatio < 1 && entry.boundingClientRect.top < top));
			},
			{ root: scroller, rootMargin: '-9px 0px 0px 0px', threshold: 1 },
		);
		seen.observe(bar);
		return () => seen.disconnect();
	}, [capsuleBar, on]);
	return on && stuck;
}

function ActivityItemView({ row, last, live }: { row: ActivityItem; last: boolean; live: boolean }) {
	if (row.type === 'group') return <GroupView steps={row.steps as ToolStep[]} groupKey={row.key} kind={row.kind} status={row.status} last={last} live={live} />;
	return <StepView step={row.step} last={last} live={live} />;
}

/**
 * A run of reads or commands folded into one row (「查看 3 个文件」「运行了 3 条命令」); one of whose tools a plugin or 改装
 * draws its own way or hides (`ai.step:<tool>`): each step a row of its own instead, through its slot.
 */
function GroupView({ steps, groupKey, kind, status, last, live }: { steps: ToolStep[]; groupKey: string; kind: string; status: StepStatus; last: boolean; live: boolean }) {
	useSlotsVersion();
	const ui = slotService();
	const ids = steps.map((step) => `ai.step:${toolNameOf(step.item)}`);
	useOnMap('ai.step', [...new Set(ids)]);
	if (ui && ids.some((id) => ui.hiddenBy(id) || ui.replacementOf(id))) {
		return (
			<>
				{steps.map((step, at) => (
					<StepView key={step.key} step={step} last={last && at === steps.length - 1} live={live} />
				))}
			</>
		);
	}
	// Something follows the group (a row, or the answer once the reply is done): nothing joins it now.
	const followed = !last || !live;
	return kind === 'explore' ? <ExploreGroupRow groupKey={groupKey} steps={steps} status={status} followed={followed} /> : <CommandGroupRow groupKey={groupKey} steps={steps} status={status} followed={followed} />;
}

/** A tool step as the RetainNote draws it, by its kind. */
function ToolStepRow({ step }: { step: ToolStep }) {
	switch (step.tool.kind) {
		case 'read':
		case 'search':
		case 'fetch':
		case 'web-search':
			return <ExploreRow step={step} standalone />;
		case 'command':
			return <CommandRow step={step} />;
		case 'edit':
		case 'delete':
		case 'move':
			return <EditRow step={step} />;
		case 'subagents':
			return <SubagentsRow step={step} />;
		default:
			return <GenericRow step={step} />;
	}
}

function StepView({ step, last, live }: { step: ActivityStep; last: boolean; live: boolean }) {
	const { items, conversation } = useContext(ItemsContext)!;
	const { item } = step;
	if (isTool(step)) {
		// A slot of one (slots/Slot.tsx): a plugin or 改装 may draw this tool's steps its own way (`ai.step:<tool>`), or hide them.
		const tool = toolNameOf(step.item);
		return (
			<SlotOne
				slot="ai.step"
				id={`ai.step:${tool}`}
				props={{ conversation: conversation?.id ?? null, tool, title: step.item.title, status: step.tool.status, input: step.item.rawInput, output: toolText(step.item) }}
				render={() => <ToolStepRow step={step} />}
				wrap={(drawn) => (
					<HostedRow stepKey={step.key} icon={toolIcon(step.tool)} status={step.tool.status} kindLabel={kindText(step.tool.kind)} kind="mod-step">
						<div className="ai-mod-step" data-slot="ai.step" data-tool={tool}>
							{drawn}
						</div>
					</HostedRow>
				)}
			/>
		);
	}
	switch (item.kind) {
		case 'thought':
			return <ThoughtRow step={step} streaming={live && last} />;
		case 'plan':
			return <PlanRow step={step} writing={live} />;
		case 'message':
			return (
				<NoteRow stepKey={step.key}>
					<Item {...itemProps(item, items)} rail />
				</NoteRow>
			);
		default: {
			const props = itemProps(item, items);
			// A retry gone by, a notice said in the error's card: not drawn (as Item draws them).
			if (item.kind === 'notice' && ((item.passing && !props.last) || props.inCard)) return null;
			const hosted = hostedOf(item);
			return (
				<HostedRow stepKey={step.key} icon={hosted.icon} status={hosted.status} kindLabel={hosted.label} kind={item.kind}>
					<Item {...props} />
				</HostedRow>
			);
		}
	}
}

/** How a card on the rail is marked: a leave asked, a question, a notice, the context compacted. */
function hostedOf(item: ConversationItem): { icon: typeof Info; status: StepStatus; label: string } {
	switch (item.kind) {
		case 'permission': {
			const approval = approvalOf(item);
			return { icon: !item.chosen ? ShieldQuestion : approval?.decision === 'rejected' ? ShieldX : ShieldCheck, status: !item.chosen ? 'awaiting' : 'succeeded', label: t('要不要允许') };
		}
		case 'question':
			return { icon: MessageCircleQuestion, status: item.answer ? 'succeeded' : 'awaiting', label: t('提问') };
		case 'notice':
			return { icon: item.passing && item.retry ? Hourglass : Info, status: item.passing && item.retry ? 'awaiting' : 'succeeded', label: t('提示') };
		case 'compaction':
			return { icon: Archive, status: item.status === 'in_progress' ? 'running' : item.status === 'failed' ? 'failed' : 'succeeded', label: t('压缩上下文') };
		default:
			return { icon: Info, status: 'succeeded', label: kindText('other') };
	}
}
