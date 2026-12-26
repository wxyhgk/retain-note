import { memo } from 'react';
import { Ban, Columns3, Hourglass, MessageSquare, RotateCcw, Sparkles, Square } from '../../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Delegation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { AgentLogo } from '../../logos/AgentLogo';
import { Markdown, relativeTo, useItems, useTeam } from '../item-base';
import { Changes } from '../Changes';
import { lasted } from '../tool-words';
import { billingWords, OutputFolder, spentDetail, spentWords, statusOf, statusWords, stepShown, TaskCoordination, TroubleSaid, useNow } from '../TeamCard';
import { countsWords, delegationTrouble, isActive, isFailed, teamCounts, waitsLong } from '../team';
import type { DelegationStep } from '../panel-types';
import { ActivityMembers, ActivityRow, useGroupPlace } from './activity-row';
import { DetailBox } from './detail-box';
import { useDisclosure } from './disclosure-store';
import { isLiveStatus, type ActivityStep, type DelegationShown, type StepStatus } from './model';
import { RailIcon } from './rail-icon';
import { ActivityGlyph, runningGlyph } from './activity-glyph';
import { DELEGATE_ICON, kindText, statusText, ToolFigure } from './step-visuals';

/**
 * A task an AI gave to another AI (delegate_to_agent), a step of its turn's timeline as its other steps are (the
 * author's call, 2026-12-03: no card of their own at the turn's end): 「→ 交给 Claude Code：<任务> · 完成 · 1 分 12 秒 ·
 * 3.2K tokens」, following the task as it goes. At work, the step it is at under its row (its latest step as the timeline
 * says one, 「>_ 运行 xtb input.xyz」), 停下它, 打开它的对话; waiting for the author, amber (去批准 into its conversation; a
 * paid AI's 同意 / 不用); failed, what went wrong and what to do (TroubleSaid: 重试, 去设置, 原话); opened, what was sent to
 * it, what it said in the end, the files it changed, its output folder. A run of them one row as commands are
 * (「交给 3 个 AI · 2 个完成 · 1 个在跑」), with 全部停止, 重试失败的, 并排比较, 让主 AI 汇总.
 */

type DelegateStep = ActivityStep & { delegation: DelegationShown };

/** Who it is: its AI and model. */
const whoOf = (record: Delegation) => {
	const name = record.agentName || record.agentId;
	return { name, who: record.modelName ? `${name} · ${record.modelName}` : name };
};

/** What a task changed (one that only reads changes nothing: what another changed in the same folder meanwhile is not its). */
function changesOf(record: Delegation, doing: DelegationStep | undefined) {
	const changes = record.readOnly ? [] : (doing?.changes ?? []).filter((item) => item.files.length || item.workspace?.files.length);
	// The notes' and the folder's it works in (its parent's).
	const files = changes.flatMap((item) => [...item.files, ...(item.workspace?.files ?? [])]);
	return { changes, files: files.length, added: files.reduce((sum, file) => sum + (file.added ?? 0), 0), removed: files.reduce((sum, file) => sum + (file.removed ?? 0), 0) };
}

export const DelegateRow = memo(function DelegateRow({ step, inGroup = false }: { step: DelegateStep; inGroup?: boolean }) {
	const { actions, conversation } = useItems();
	const { steps, retrying: retryingIds, agents } = useTeam();
	const { record, tries } = step.delegation;
	const status = step.tool!.status as StepStatus;
	const retrying = retryingIds.includes(record.id);
	const task = statusOf(record, retrying);
	const trouble = retrying ? null : delegationTrouble(record);
	const going = record.status === 'running' || record.status === 'blocked';
	const now = useNow(going);
	const started = record.startedAt ? Date.parse(record.startedAt) : null;
	const ended = record.endedAt ? Date.parse(record.endedAt) : null;
	const took = started ? (ended ?? now) - started : null;
	const facts = spentWords([record]);
	const { name, who } = whoOf(record);
	const child = record.childConversationId;
	const doing = steps[record.id];
	const changed = changesOf(record, doing);
	const billing = agents.find((agent) => agent.id === record.agentId)?.billing;
	// Folded: what is to be seen or done meanwhile is under its row (DelegateNow); opened, the rest.
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false });
	const stepNow = task === 'running' && doing?.step ? stepShown(doing.step, (path) => relativeTo(conversation, path)) : null;
	const live = isLiveStatus(status);
	return (
		<ActivityRow
			stepKey={step.key}
			status={status}
			variant={inGroup ? 'child' : 'main'}
			className="ai-delegate"
			attributes={{ 'data-kind': 'delegate', 'data-delegation': record.id, 'data-task': task, 'data-trouble': trouble?.kind, 'data-file-of': child ?? undefined, 'data-agent': record.agentId }}
			marker={<RailIcon icon={DELEGATE_ICON} glyph={runningGlyph('delegate', status)} status={status} size={inGroup ? 'sm' : 'md'} label={`${kindText('delegate')}, ${statusText(status)}`} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			title={t('{name}：{task}', { name: who, task: record.task })}
			trailing={
				<>
					<span className="ai-delegate-status" data-task={task} data-tone={trouble?.tone}>
						{trouble ? trouble.word : statusWords(task)}
					</span>
					{!!doing?.check?.length && <span className="activity-tone-warning">{t('待核对 {count} 项', { count: doing.check.length })}</span>}
					{changed.files > 0 && (
						<span className="ai-delegate-changed">
							{t('改了 {count} 个文件', { count: changed.files })}
							{changed.added > 0 && <span className="activity-tone-success">{` +${changed.added}`}</span>}
							{changed.removed > 0 && <span className="activity-tone-danger">{` −${changed.removed}`}</span>}
						</span>
					)}
					{took !== null && <span className="ai-delegate-time">{lasted(took)}</span>}
					{facts && (
						<span className="ai-delegate-facts" title={spentDetail([record])}>
							{facts}
						</span>
					)}
				</>
			}
			addon={<DelegateNow record={record} task={task} trouble={trouble} retrying={retrying} doing={doing} stepNow={stepNow} billing={billing ? billingWords(billing) : ''} />}
			detail={() => (
				<div className="ai-delegate-detail">
					{record.sent ? (
						<details className="ai-delegate-sent">
							<summary>{t('发给它的内容')}</summary>
							<pre>{record.sent}</pre>
						</details>
					) : (
						<p className="ai-delegate-given">{record.task}</p>
					)}
					{record.readOnly && (
						<p className="ai-delegate-note">
							<Ban aria-hidden />
							{t('只读：不改文件，不运行会改动东西的命令')}
						</p>
					)}
					{doing && doing.steps > 0 && <p className="ai-delegate-took">{t('做了 {count} 步', { count: doing.steps })}</p>}
					{!!doing?.check?.length && (
						<details className="ai-delegate-sent">
							<summary className="activity-tone-warning">{record.readOnly ? t('只读任务期间检测到文件变化') : t('任务输出目录外有文件变化')}</summary>
							<p>{t('这些变化也可能来自你或其他 AI，请先核对来源。')}</p>
							<pre>{doing.check.map((file) => (file.where === 'workspace' ? t('对话文件夹') : t('笔记')) + ' / ' + file.path).join('\n')}</pre>
						</details>
					)}
					{record.result && <Markdown className="ai-delegate-result" text={record.result} />}
					{changed.changes.length > 0 && (
						<div className="ai-delegate-changes">
							{changed.changes.map((item) => (
								<Changes key={item.id} item={item} of={child ?? undefined} working={isActive(record)} bare />
							))}
						</div>
					)}
					{record.error?.trim() && !trouble && (
						<DetailBox tone="danger" anchor="end" className="ai-team-raw">
							<pre className="ai-team-raw-text">{record.error.trim()}</pre>
						</DetailBox>
					)}
					<TaskCoordination record={record} />
					<div className="ai-delegate-acts" data-file-of={child ?? undefined}>
						{child && (
							<button type="button" className="ai-delegate-act" onClick={() => actions.openConversation(child)}>
								<MessageSquare aria-hidden />
								{t('打开它的对话')}
							</button>
						)}
						<OutputFolder record={record} name={name} className="ai-delegate-act ai-delegate-output" />
						{!inGroup && record.status === 'completed' && record.result?.trim() && record.parentItemId && (
							<button type="button" className="ai-delegate-act" onClick={() => actions.summarizeTeam(record.parentItemId!)}>
								<Sparkles aria-hidden />
								{t('让主 AI 汇总')}
							</button>
						)}
					</div>
				</div>
			)}
		>
			<span className="activity-label ai-delegate-label">
				<span className={cn('activity-verb', live && 'activity-shimmer')}>{t('交给')}</span>
				<AgentLogo id={record.agentId} name={name} className="ai-delegate-logo" />
				<span className="ai-delegate-name">{who}</span>
				{task === 'approval' && billing && <span className="ai-delegate-billing">{billingWords(billing)}</span>}
				{tries > 1 && <span className="ai-delegate-tries">{t('第 {count} 次', { count: tries })}</span>}
				<span className="activity-words ai-delegate-task" dir="auto">
					{record.task}
				</span>
			</span>
		</ActivityRow>
	);
});

/**
 * Under a task's row, while there is something to see or do: the step it is at (and 停下它, 打开它的对话); waiting for the
 * author, amber (去批准; 同意 / 不用); its own 子 AI waiting; what went wrong (重试, 去设置, 原话). Nothing once it is done.
 */
function DelegateNow({ record, task, trouble, retrying, doing, stepNow, billing }: { record: Delegation; task: ReturnType<typeof statusOf>; trouble: ReturnType<typeof delegationTrouble>; retrying: boolean; doing: DelegationStep | undefined; stepNow: ReturnType<typeof stepShown>; billing: string }) {
	const { actions } = useItems();
	const { name } = whoOf(record);
	const child = record.childConversationId;
	const below = child && (doing?.waiting ?? 0) > 0;
	if (trouble) {
		return (
			<div className="ai-delegate-now is-trouble">
				<TroubleSaid record={record} trouble={trouble} retrying={retrying} />
				{child && (
					<button type="button" className="ai-delegate-icon" title={t('打开它的对话')} aria-label={t('打开 {name} 的对话', { name })} onClick={() => actions.openConversation(child)}>
						<MessageSquare aria-hidden />
					</button>
				)}
			</div>
		);
	}
	const stop = isActive(record) && task !== 'approval' && (
		<button type="button" className="ai-delegate-icon ai-delegate-stop" title={t('停下它')} aria-label={t('停下 {name}', { name })} onClick={() => void actions.stopDelegation(record.id)}>
			<Square aria-hidden />
		</button>
	);
	const open = child && (
		<button type="button" className="ai-delegate-icon" title={t('打开它的对话')} aria-label={t('打开 {name} 的对话', { name })} onClick={() => actions.openConversation(child)}>
			<MessageSquare aria-hidden />
		</button>
	);
	if (task === 'approval')
		return (
			<div className="ai-delegate-now is-waiting" title={t('按量计费：等你同意再开始')}>
				<span className="ai-delegate-now-words">{billing ? t('{billing}计费的 AI：等你同意再开始', { billing }) : t('等你同意再开始')}</span>
				<button type="button" className="ai-team-approve" onClick={() => void actions.approveDelegation(record.id)}>
					{t('同意')}
				</button>
				<button type="button" className="ai-team-decline" onClick={() => void actions.stopDelegation(record.id)}>
					{t('不用')}
				</button>
			</div>
		);
	if (task === 'blocked')
		return (
			<div className="ai-delegate-now is-waiting">
				<span className="ai-delegate-now-words">{t('它在等你允许或回答')}</span>
				{child && (
					<button type="button" className="ai-team-attention" title={t('它在等你允许或回答：去它的对话里处理')} onClick={() => actions.openConversation(child)}>
						{t('去批准')}
					</button>
				)}
				{stop}
			</div>
		);
	if (!isActive(record) && !below) return null;
	return (
		<div className="ai-delegate-now">
			{stepNow ? (
				<span className="ai-delegate-step" title={stepNow.words}>
					{stepNow.glyph ? <span className="ai-step-glyph"><ActivityGlyph kind={stepNow.glyph} /></span> : <stepNow.icon aria-hidden />}
					<span className="ai-delegate-step-words">{stepNow.words}</span>
				</span>
			) : isActive(record) ? (
				<span className="ai-delegate-step is-quiet">{task === 'starting' ? t('它的程序在启动…') : task === 'queued' ? t('排队中…') : t('在做…')}</span>
			) : null}
			{below && (
				<button type="button" className="ai-team-attention" title={t('它派出去的子 AI 在等你同意或处理：去它的对话里')} onClick={() => actions.openConversation(child)}>
					{t('下面有 {count} 个在等你', { count: doing!.waiting! })}
				</button>
			)}
			{open}
			{stop}
		</div>
	);
}

/**
 * 「交给 3 个 AI · 2 个完成 · 1 个在跑」: a run of tasks given out one after another. Opened by itself once one of them
 * is at work, waits for the author or failed (what is to be seen or done), and left so; its acts under its header: 全部停止, 重试失败的, and, all
 * over, 并排比较 and 让主 AI 汇总 (only when asked: the main AI does not go on by itself).
 */
export const DelegateGroupRow = memo(function DelegateGroupRow({ groupKey, steps, status, followed }: { groupKey: string; steps: DelegateStep[]; status: StepStatus; followed: boolean }) {
	const { actions } = useItems();
	const records = steps.map((step) => step.delegation.record);
	const counts = teamCounts(records);
	const active = counts.running + counts.waiting;
	const failed = records.filter(isFailed);
	const { going } = useGroupPlace(followed);
	// Open once one of them was at work, waited or failed (and kept open after: not folded away under the author's hand).
	const [open, setOpen] = useDisclosure(`group:${groupKey}`, { defaultOpen: false, force: active > 0 || failed.length > 0 });
	const live = isLiveStatus(status);
	const turn = records.find((record) => record.parentItemId)?.parentItemId ?? null;
	const spent = spentWords(records);
	const said = records.filter((record) => record.status === 'completed' && record.result?.trim()).length;
	const acts = active > 0 || failed.length > 0 || (said > 0 && turn);
	return (
		<ActivityRow
			stepKey={groupKey}
			status={status}
			className="ai-delegate-group"
			attributes={{ 'data-kind': 'delegates', 'data-group': '', 'data-all-done': counts.done === counts.total ? '' : undefined }}
			marker={<RailIcon icon={DELEGATE_ICON} glyph={runningGlyph('delegate', status)} status={status} label={`${kindText('delegate')}, ${statusText(status)}`} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			trailing={
				<>
					<span className="ai-delegate-count">{countsWords(counts)}</span>
					{spent && (
						<span className="ai-delegate-facts" title={t('子 AI 一共用了：{detail}', { detail: spentDetail(records) })}>
							{spent}
						</span>
					)}
				</>
			}
			addon={
				acts ? (
					<div className="ai-delegate-group-acts">
						{active > 0 && (
							<button type="button" className="ai-delegate-act ai-team-stop-all" title={t('停下还在做的子 AI')} onClick={() => records.filter(isActive).forEach((record) => void actions.stopDelegation(record.id))}>
								<Square aria-hidden />
								{t('全部停止')}
							</button>
						)}
						{failed.length > 0 && (
							<button type="button" className="ai-delegate-act ai-team-retry-failed" title={t('同样的任务、同样的 AI 和模型，再做一次')} onClick={() => failed.forEach((record) => void actions.retryDelegation(record.id))}>
								<RotateCcw aria-hidden />
								{failed.length === records.length ? t('全部重试') : t('重试失败的')}
							</button>
						)}
						{!active && said > 0 && turn && (
							<>
								<button type="button" className="ai-delegate-act ai-team-compare" onClick={() => actions.compareTeam(turn)}>
									<Columns3 aria-hidden />
									{t('并排比较')}
								</button>
								<button type="button" className="ai-delegate-act ai-team-summarize" onClick={() => actions.summarizeTeam(turn)}>
									<Sparkles aria-hidden />
									{t('让主 AI 汇总')}
								</button>
							</>
						)}
					</div>
				) : null
			}
			detail={() => (
				<ActivityMembers foot={{ working: going && live, after: 'ring', what: t('{count} 个子 AI', { count: steps.length }), onFold: () => setOpen(false) }}>
					{steps.map((step) => (
						<DelegateRow key={step.key} step={step} inGroup />
					))}
				</ActivityMembers>
			)}
		>
			<span className="activity-label ai-delegate-label">
				<span className={cn('activity-verb', live && 'activity-shimmer')}>{t('交给 {count} 个 AI', { count: steps.length })}</span>
				<span className="ai-delegate-faces" aria-hidden>
					{records.map((record) => (
						<span key={record.id} className="ai-delegate-face">
							<AgentLogo id={record.agentId} name={record.agentName || record.agentId} />
						</span>
					))}
				</span>
			</span>
		</ActivityRow>
	);
});

/**
 * A wait for the tasks given out (get_delegation_status) where their own steps are not beside it (after something said
 * in between, or one that failed): one line in words, 「等子 AI 的结果」 (or 「看子 AI 做得怎样」 when it only asked), not
 * the tool's name and arguments.
 */
export const DelegationWaitRow = memo(function DelegationWaitRow({ step }: { step: ActivityStep }) {
	const tool = step.tool!;
	const live = isLiveStatus(tool.status);
	const waits = step.item.kind === 'tool' && waitsLong(step.item);
	return (
		<ActivityRow stepKey={step.key} status={tool.status} attributes={{ 'data-kind': 'delegation-wait', 'data-tool': step.item.id }} marker={<RailIcon icon={Hourglass} status={tool.status} label={`${kindText('delegate')}, ${statusText(tool.status)}`} />} trailing={<ToolFigure tool={tool} />}>
			<span className="activity-label">
				<span className={cn('activity-verb', live && 'activity-shimmer')}>{waits ? (live ? t('正在等子 AI 的结果') : t('等子 AI 的结果')) : t('看子 AI 做得怎样')}</span>
			</span>
		</ActivityRow>
	);
});
