import { memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Archive, Hourglass, Info, MessageCircleQuestion, ShieldCheck, ShieldQuestion, ShieldX } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { glideBehavior } from '../../../common/scroll-fade';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { Item, itemProps } from '../Items';
import { ItemsContext, type ToolItem } from '../item-base';
import type { Reply } from '../turn-layout';
import { ActivityRenderContext, DelegationPlacesContext, type ActivityRender } from './activity-context';
import { ActivityHeader, elapsedLabel, SEPARATOR } from './activity-header';
import { useLiveElapsed } from './use-live-elapsed';
import { turnWorked } from '../turn-words';
import { openDisclosures } from './disclosure-store';
import { holdAt } from './hold-in-place';
import { activitySteps, approvalOf, disclosureKeysFor, groupActivitySteps, summarizeActivity, type ActivityItem, type ActivityStep, type StepStatus } from './model';
import { DelegateGroupRow, DelegateRow, DelegationWaitRow } from './delegate-rows';
import { isDelegationWait } from '../team';
import { CommandGroupRow, CommandRow, EditRow, ExploreGroupRow, ExploreRow, GenericRow, HostedRow, NoteRow, PlanRow, SubagentsRow, ThoughtRow, toolText, useRelative } from './rows';
import { kindText, toolIcon } from './step-visuals';
import { toolNameOf } from '../tool-words';
import { TimelineFoot } from './timeline-foot';
import { PlanToolRow } from '../PlanCard';
import { planHistory, planOf } from '../plan-diff';
import { SlotItems, SlotOne, useOnMap, useSlotsVersion } from '../../../slots/Slot';
import { slotService } from '../../../slots/slot-host';

/**
 * A turn's work as a reply shows it (Transcript.tsx draws one per turn): its capsule, 「运行了 3 条命令 · 1 次失败 · 1 分钟
 * 4 秒」, over a timeline of its steps, a row each on a rail (thoughts, tool calls, the words said between them, the
 * plan, what it asked), ending on a foot: the turning ring while it goes on, then, of a long one, 「收起 12 步 · 1 分钟 4 秒」. The
 * capsule folds the timeline away (its answer, after it, stays).
 *
 * After codeg's src/components/message/activity/activity-timeline.tsx (`ActivityTimeline`, `StepView`,
 * `ToolStepView`) and src/components/message/completed-turn-content.tsx (`CompletedTurnContent`: the capsule, the
 * fold, the foot, the failure link), Apache-2.0; THIRD_PARTY_NOTICES.md.
 */

type ToolStep = ActivityStep & { item: ToolItem; tool: NonNullable<ActivityStep['tool']> };
const isTool = (step: ActivityStep): step is ToolStep => Boolean(step.tool);

/** A turn's timeline where it is now in the conversation (the list draws it anew when it folds): by its capsule. */
const turnFound = (scroller: HTMLElement, id: string) => () => scroller.querySelector<HTMLElement>(`.activity-capsule[data-turn="${CSS.escape(id)}"]`)?.closest<HTMLElement>('.activity-reply') ?? null;

/** A turn of this many rows or more ends on its foot; a shorter one is folded from its line, in sight above it (unless something
    was said in between: its line is above that). */
const FOOT_ROWS = 8;

/** `then` after `count` frames drawn. */
const afterFrames = (count: number, then: () => void): void => {
	requestAnimationFrame(() => (count > 1 ? afterFrames(count - 1, then) : then()));
};

export const ReplyView = memo(function ReplyView({ reply, pictures, onToggle }: { reply: Reply; pictures: string[]; onToggle: (open: boolean) => void }) {
	const { conversation } = useContext(ItemsContext)!;
	const relative = useRelative();
	const running = conversation?.state === 'running';
	const head = reply.head;
	// The capsule of the turn this stretch is of: its own, or, after something said in between, the first stretch's
	// (what its foot says is of the whole turn).
	const capsuleOf = head ?? reply.of ?? null;
	// Its turn going on; and this stretch of its timeline the one being written (its last: one with something said
	// after it, an interjection, is over, nothing in it 正在, no ring turning at its end).
	const turnLive = running && reply.live;
	const live = turnLive && reply.tail;
	// The tasks it gave to other AIs: each the step of the call that gave it, those of no call found at its turn's end.
	const places = useContext(DelegationPlacesContext);
	const extra = reply.turn ? places.leftover.get(reply.turn) : undefined;
	const steps = useMemo(() => activitySteps(reply.items, relative, { byCall: places.byCall, extra: reply.tail ? (extra ?? []) : [] }), [reply.items, relative, places.byCall, extra, reply.tail]);
	const rows = useMemo(() => groupActivitySteps(steps), [steps]);
	// What the capsule says is of the whole turn, every stretch of it (not only the one it heads); each stretch its own
	// rows (the failure to open is found in its own).
	const stretches = capsuleOf?.stretches;
	const turnSteps = useMemo(() => (stretches && stretches.length > 1 ? stretches.map((each, at) => activitySteps(each, relative, { byCall: places.byCall, extra: at === stretches.length - 1 ? (extra ?? []) : [] })) : null), [stretches, relative, places.byCall, extra]);
	const summary = useMemo(() => summarizeActivity(turnSteps ? turnSteps.flat() : steps), [turnSteps, steps]);
	const turnRows = useMemo(() => (turnSteps ? turnSteps.flatMap((each) => groupActivitySteps(each)) : rows), [turnSteps, rows]);
	const render = useMemo<ActivityRender>(() => ({ live, recoveredKeys: summary.recoveredKeys, relative }), [live, summary.recoveredKeys, relative]);
	const open = head ? head.open : true;
	const headerRef = useRef<HTMLDivElement>(null);
	const barRef = useRef<HTMLDivElement>(null);
	const turnRef = useRef<HTMLDivElement>(null);
	const bodyId = useId();
	const turn = capsuleOf?.turn ?? null;
	// Going on: how long so far, counted each second (the clock that was a line of its own at the conversation's end);
	// what it worked before it was gone on with (RetainNote restarted, 继续) counted in (TurnRecord.worked).
	const before = Math.max(0, turn?.worked ?? 0);
	const going = useLiveElapsed(`turn:${capsuleOf?.id ?? ''}:${turn?.startedAt ?? ''}`, Boolean(turnLive && head && turn && !turn.endedAt), turn ? turn.startedAt - before : undefined);
	const elapsed = turn?.endedAt ? elapsedLabel(turnWorked(turn, turn.endedAt)) : going !== null ? elapsedLabel(going) : null;
	const awaiting = steps.some((step) => step.tool?.status === 'awaiting');
	const working = live && !awaiting;
	const failureKey = summary.firstUnrecoveredKey;
	// The capsule's red 「N 次失败」: the turn opened at the first failure nothing redid (its row, and its group's; in
	// whichever stretch of the turn it is).
	const jumpToFailure = useCallback(() => {
		if (!failureKey) return;
		openDisclosures(disclosureKeysFor(turnRows, failureKey));
		if (!open) onToggle(true);
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const within = turnRef.current?.closest('.ai-transcript') ?? turnRef.current;
				const found = within?.querySelectorAll(`[data-step-key="${CSS.escape(failureKey)}"]`);
				const target = found?.[found.length - 1];
				if (target) {
					const frame = (within as HTMLElement).closest('.ai-transcript') as HTMLElement | null;
					const distance = frame ? Math.abs(target.getBoundingClientRect().top - frame.getBoundingClientRect().top) : null;
					target.scrollIntoView({ block: 'center', behavior: glideBehavior(distance, frame?.clientHeight ?? 0) });
				}
			}),
		);
	}, [failureKey, turnRows, open, onToggle]);
	// Folded from its foot: the capsule brought into view first (it may be far above), then the steps folded under it.
	const foldBack = useCallback(
		(control: HTMLButtonElement) => {
			const focused = control.ownerDocument.activeElement === control;
			// Held at the top (sticky), the capsule is in view where it is held, not where it is in the turn: the turn's
			// top brought there when it is above it.
			// A stretch after something said in between: the capsule is the first stretch's, above.
			const scroller = turnRef.current?.closest<HTMLElement>('.ai-transcript');
			const capsule = headerRef.current ?? (capsuleOf ? scroller?.querySelector<HTMLElement>(`.activity-capsule[data-turn="${CSS.escape(capsuleOf.id)}"]`) : null) ?? null;
			const turn = head ? turnRef.current : (capsule?.closest<HTMLElement>('.activity-reply') ?? null);
			if (turn && scroller && turn.getBoundingClientRect().top < scroller.getBoundingClientRect().top) turn.scrollIntoView({ block: 'start' });
			else capsule?.scrollIntoView({ block: 'nearest' });
			// As from the capsule (toggleFromCapsule): folded once the list has seen where it is.
			afterFrames(2, () => {
				onToggle(false);
				if (turn && scroller && capsuleOf) holdAt(turn, turn.getBoundingClientRect().top - scroller.getBoundingClientRect().top, turnFound(scroller, capsuleOf.id));
				if (focused) capsule?.querySelector<HTMLElement>('button[aria-expanded]')?.focus({ preventScroll: true });
			});
		},
		[onToggle, head, capsuleOf],
	);
	// Folded from its capsule held at the top (2026-12-04): the steps read far down, the turn shorter by all of them —
	// the conversation where it was left the turn behind, the screen on the turns after it (or, the list keeping what
	// was under it, those before). The turn's top brought to where the capsule was held, and kept there while the list
	// measures.
	const toggleFromCapsule = useCallback(() => {
		const turn = turnRef.current;
		const scroller = turn?.closest<HTMLElement>('.ai-transcript');
		if (open && turn && scroller && turn.getBoundingClientRect().top < scroller.getBoundingClientRect().top) {
			turn.scrollIntoView({ block: 'start' });
			// Folded once the list has seen it scrolled there (folded the same frame, the list took the turn as above the
			// screen and kept what came after it in place: the screen on the turns before, by all the height lost).
			afterFrames(2, () => {
				onToggle(false);
				if (head) holdAt(turn, turn.getBoundingClientRect().top - scroller.getBoundingClientRect().top, turnFound(scroller, head.id));
			});
			return;
		}
		onToggle(!open);
	}, [open, onToggle, head]);
	const stuck = useStuck(barRef, open && Boolean(head));
	const what = [summary.steps > 0 ? t('{count} 步', { count: summary.steps }) : null, elapsed].filter(Boolean).join(SEPARATOR) || t('执行过程');
	return (
		<ActivityRenderContext.Provider value={render}>
			<div ref={turnRef} className={cn('activity-reply', turnLive && 'is-live')} data-open={open || undefined} data-stuck={stuck || undefined} data-stretch={turnLive ? (live ? 'going' : 'over') : undefined}>
				{head ? (
					// Its bar: what stays at the top while the steps are scrolled through (open), the width of the conversation
					// covered round the capsule then, so that the steps passing under it do not show beside it.
					// A slot (slots/Slot.tsx): the capsule, and what plugins and 改装 put beside it, hid or put in its place.
					<div ref={barRef} className="activity-capsule-bar" data-slot="ai.turn.header">
						<SlotItems
							name="ai.turn.header"
							props={{ conversation: conversation?.id ?? null, turn: head.id, steps: summary.steps, failed: summary.unrecovered, completed: !turnLive, elapsed }}
							builtins={[
								{
									id: 'ai.turn.capsule',
									render: (attrs) => (
										<ActivityHeader
											{...attrs}
											ref={headerRef}
											turnId={head.id}
											summary={summary}
											completed={!turnLive}
											hasSteps={summary.steps > 0 || steps.length > 0}
											elapsed={elapsed}
											pictures={pictures}
											onJumpToFailure={failureKey ? jumpToFailure : undefined}
											toggle={head.foldable ? { open, onToggle: toggleFromCapsule, controls: bodyId } : undefined}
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
						{/* The turning ring at the end of the stretch being written (under a capsule or not); a foldable turn done,
						    the foot that folds it, at the end of its last stretch (one, unless something was said in between). */}
						{working || (reply.tail && capsuleOf?.foldable && (!head || turnRows.length >= FOOT_ROWS)) ? <TimelineFoot working={working} what={what} onFold={foldBack} /> : null}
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
	const ids = steps.map((step) => `ai.step:${slotToolOf(step)}`);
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
	if (kind === 'delegate') return <DelegateGroupRow groupKey={groupKey} steps={steps as Array<ToolStep & { delegation: NonNullable<ActivityStep['delegation']> }>} status={status} followed={followed} />;
	return kind === 'explore' ? <ExploreGroupRow groupKey={groupKey} steps={steps} status={status} followed={followed} /> : <CommandGroupRow groupKey={groupKey} steps={steps} status={status} followed={followed} />;
}

/**
 * The tool a step is of, as its slot names it (`ai.step:<tool>`): a task given to another AI is `delegate_to_agent`
 * whichever AI gave it (pi's call is titled 「委派给 codex」, Claude Code's `mcp__retainnote__delegate_to_agent`).
 */
const slotToolOf = (step: ActivityStep): string => (step.delegation ? 'delegate_to_agent' : toolNameOf(step.item as ToolItem));

/** A tool step as the RetainNote draws it, by its kind. */
function ToolStepRow({ step }: { step: ToolStep }) {
	// A wait for the tasks given out: in words, not the tool's name.
	if (!step.delegation && isDelegationWait(step.item)) return <DelegationWaitRow step={step} />;
	// A plan asked to be approved (ExitPlanMode): what became of it, the plan opened (PlanCard.tsx).
	if (planOf(step.item)) return <PlanToolRow step={step} />;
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
		case 'delegate':
			return step.delegation ? <DelegateRow step={step as ToolStep & { delegation: NonNullable<ActivityStep['delegation']> }} /> : <GenericRow step={step} />;
		default:
			return <GenericRow step={step} />;
	}
}

function StepView({ step, last, live }: { step: ActivityStep; last: boolean; live: boolean }) {
	const { items, conversation } = useContext(ItemsContext)!;
	const { item } = step;
	if (isTool(step)) {
		// A slot of one (slots/Slot.tsx): a plugin or 改装 may draw this tool's steps its own way (`ai.step:<tool>`), or hide them.
		const tool = slotToolOf(step);
		return (
			<SlotOne
				slot="ai.step"
				id={`ai.step:${tool}`}
				props={{ conversation: conversation?.id ?? null, tool, title: step.item.title, status: step.tool.status, input: step.item.rawInput, output: toolText(step.item) }}
				render={() => <ToolStepRow step={step} />}
				wrap={(drawn) => (
					<HostedRow stepKey={step.key} icon={toolIcon(step.tool)} status={step.tool.status} kindLabel={kindText(step.tool.kind)} kind="mod-step" glyphKind={step.tool.kind}>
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
			return <ThoughtRow step={step} last={last} />;
		case 'plan':
			return <PlanRow step={step} writing={live} />;
		case 'message':
			return (
				<NoteRow stepKey={step.key}>
					<Item {...itemProps(item, items)} rail />
				</NoteRow>
			);
		default: {
			// Leave asked for a step above it: that step says it waits, its card is over the input; not said a third time.
			if (item.kind === 'permission' && !item.chosen && conversation?.state === 'running' && !planHistory(items, item.toolCallId) && items.some((each) => each.kind === 'tool' && each.id === item.toolCallId)) return null;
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
