import { useEffect, useState } from 'react';

import { CircleAlert, CircleCheck, CircleDashed, CircleSlash, CircleX, Columns3, MessageSquare, Sparkles, Square, Users, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { Delegation } from '@blog/agent-protocol/conversation.ts';
import { AgentLogo } from '../logos/AgentLogo';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';
import { Markdown, useItems } from './item-base';
import { lasted } from './tool-words';
import { costText, shortTokens } from './turn-words';

/**
 * The 子 AI given work in a turn (tasks delegated by its AI, delegation-tools.mjs, or by the author, 同时问几个 AI), as
 * a card at the end of the turn, following each task as it goes (the delegations' events, not a snapshot): a row each,
 * its AI and model, its task, how it is going, how long, what it used; 打开对话 and 停止; one waiting for the author
 * (leave it asked, in its own conversation) amber, 去批准. Its head: how many are done, what they cost together.
 * Opened, a row says what was sent to it and what it said. After codeg's delegation rows (Apache-2.0,
 * THIRD_PARTY_NOTICES.md): rewritten in RetainNote's own way.
 */

type Status = Delegation['status'] | 'approval';

const MARKS: Record<Status, LucideIcon | null> = { approval: CircleAlert, queued: CircleDashed, running: null, blocked: CircleAlert, completed: CircleCheck, failed: CircleX, cancelled: CircleSlash, interrupted: CircleSlash };

export const isActive = (record: Delegation): boolean => record.status === 'queued' || record.status === 'running' || record.status === 'blocked';
/** Waiting for the author: its leave asked (blocked), or a paid AI's yes. */
export const isWaiting = (record: Delegation): boolean => record.status === 'blocked' || (record.approval === 'waiting' && record.status === 'queued');
const statusOf = (record: Delegation): Status => (record.approval === 'waiting' && record.status === 'queued' ? 'approval' : record.status);

function statusWords(status: Status): string {
	switch (status) {
		case 'approval':
			return t('等你同意');
		case 'queued':
			return t('排队');
		case 'running':
			return t('运行中');
		case 'blocked':
			return t('等你处理');
		case 'completed':
			return t('完成');
		case 'failed':
			return t('失败');
		case 'cancelled':
			return t('已取消');
		case 'interrupted':
			return t('已中断');
	}
}

/** The tokens a task used: its turns' (input and output), or how full its context is while none is said. */
export function delegationTokens(record: Delegation): number {
	const usage = record.usage as (Delegation['usage'] & { context?: number }) | null | undefined;
	if (!usage) return 0;
	return usage.input + usage.output || usage.context || 0;
}

/** What tasks cost together (of one currency; null when none says). */
export function delegationsCost(records: Delegation[]): { amount: number; currency: string } | null {
	let total: { amount: number; currency: string } | null = null;
	for (const record of records) {
		const cost = record.usage?.cost;
		if (!cost) continue;
		total = total && total.currency === cost.currency ? { amount: total.amount + cost.amount, currency: total.currency } : total ?? { ...cost };
	}
	return total;
}

/** What tasks used together, said short: 3.2K tokens · $0.012. */
export function spentWords(records: Delegation[]): string {
	const tokens = records.reduce((sum, record) => sum + delegationTokens(record), 0);
	const cost = delegationsCost(records);
	return [tokens ? t('{tokens} tokens', { tokens: shortTokens(tokens) }) : '', cost ? costText(cost) : ''].filter(Boolean).join(' · ');
}

/** The time now, again every second while `going`. */
function useNow(going: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!going) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [going]);
	return now;
}

export function TeamCard({ turn }: { turn: string }) {
	const { delegations, actions } = useItems();
	const records = delegations.filter((record) => record.parentItemId === turn);
	const now = useNow(records.some((record) => record.status === 'running' || record.status === 'blocked'));
	if (!records.length) return null;
	const done = records.filter((record) => record.status === 'completed').length;
	const active = records.filter(isActive).length;
	const waiting = records.filter(isWaiting).length;
	const byAuthor = records.every((record) => record.origin === 'author');
	const spent = spentWords(records);
	const state = waiting ? 'waiting' : active ? 'running' : 'over';
	return (
		<div className="ai-team" data-state={state} data-all-done={done === records.length ? '' : undefined} data-turn={turn} role="group" aria-label={t('子 AI')}>
			<p className="ai-team-head">
				<Users className="ai-team-icon" aria-hidden />
				<span className="ai-team-title">{byAuthor ? t('也问了 {count} 个 AI', { count: records.length }) : t('{count} 个子 AI', { count: records.length })}</span>
				<span className="ai-team-count">{active ? t('{done}/{total} 完成', { done, total: records.length }) : done === records.length ? t('都做完了') : t('{done}/{total} 做完', { done, total: records.length })}</span>
				{spent && (
					<span className="ai-team-spent" title={t('子 AI 一共用了')}>
						{spent}
					</span>
				)}
			</p>
			{records.map((record) => (
				<TeamRow key={record.id} record={record} now={now} />
			))}
			{/* All over, something said: side by side, or summed up by the main AI (only when asked: it does not go on by itself). */}
			{!active && done > 0 && (
				<div className="ai-team-foot">
					<button type="button" className="ai-team-compare" onClick={() => actions.compareTeam(turn)}>
						<Columns3 aria-hidden />
						{t('并排比较')}
					</button>
					<button type="button" className="ai-team-summarize" onClick={() => actions.summarizeTeam(turn)}>
						<Sparkles aria-hidden />
						{t('让主 AI 汇总')}
					</button>
				</div>
			)}
		</div>
	);
}

function TeamRow({ record, now }: { record: Delegation; now: number }) {
	const { actions } = useItems();
	const [open, setOpen] = useState(false);
	const status = statusOf(record);
	const Mark = MARKS[status];
	const started = record.startedAt ? Date.parse(record.startedAt) : null;
	const ended = record.endedAt ? Date.parse(record.endedAt) : null;
	const took = started ? (ended ?? now) - started : null;
	const tokens = delegationTokens(record);
	const facts = [tokens ? t('{tokens} tokens', { tokens: shortTokens(tokens) }) : '', record.usage?.cost ? costText(record.usage.cost) : ''].filter(Boolean).join(' · ');
	const name = record.agentName || record.agentId;
	const child = record.childConversationId;
	const error = record.error?.trim() ?? '';
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-team-row${open ? ' is-open' : ''}`} data-status={status} data-delegation={record.id}>
				<div className="ai-team-line">
					<CollapsibleTrigger asChild>
						<button type="button" className="ai-team-main" aria-label={t('{name}：{task}', { name, task: record.task })}>
							<span className="ai-team-mark" aria-hidden>
								{Mark && <Mark />}
							</span>
							<AgentLogo id={record.agentId} name={name} className="ai-team-logo" />
							<span className="ai-team-name">{record.modelName ? `${name} · ${record.modelName}` : name}</span>
							<span className="ai-team-task" title={record.task}>
								{record.task}
							</span>
						</button>
					</CollapsibleTrigger>
					<span className="ai-team-status" data-status={status}>
						{statusWords(status)}
					</span>
					{took !== null && <span className="ai-team-time">{lasted(took)}</span>}
					<span className="ai-team-acts">
						{child && (
							<button type="button" className="ai-team-open" title={t('打开它的对话')} aria-label={t('打开 {name} 的对话', { name })} onClick={() => actions.openConversation(child)}>
								<MessageSquare aria-hidden />
							</button>
						)}
						{isActive(record) && (
							<button type="button" className="ai-team-stop" title={t('停下它')} aria-label={t('停下 {name}', { name })} onClick={() => void actions.stopDelegation(record.id)}>
								<Square aria-hidden />
							</button>
						)}
					</span>
				</div>
				{(facts || status === 'blocked' || status === 'approval' || ((status === 'failed' || status === 'interrupted') && error && !open)) && (
					<div className="ai-team-sub">
						{status === 'blocked' && child ? (
							<button type="button" className="ai-team-attention" onClick={() => actions.openConversation(child)}>
								{t('等你处理 · 去批准')}
							</button>
						) : status === 'approval' ? (
							<span className="ai-team-approval">
								<span className="ai-team-attention-words">{t('按量计费：等你同意再开始')}</span>
								<button type="button" className="ai-team-approve" onClick={() => void actions.approveDelegation(record.id)}>
									{t('同意')}
								</button>
								<button type="button" className="ai-team-decline" onClick={() => void actions.stopDelegation(record.id)}>
									{t('不用')}
								</button>
							</span>
						) : (status === 'failed' || status === 'interrupted') && error && !open ? (
							<span className="ai-team-error">{error.split('\n').at(-1)}</span>
						) : (
							<span />
						)}
						{facts && <span className="ai-team-facts">{facts}</span>}
					</div>
				)}
				<CollapsibleContent className="ai-team-detail">
					{record.sent ? (
						<details className="ai-team-sent">
							<summary>{t('发给它的内容')}</summary>
							<pre>{record.sent}</pre>
						</details>
					) : (
						<p className="ai-team-given">{record.task}</p>
					)}
					{record.readOnly && <p className="ai-team-note">{t('只读：不改文件，不运行会改动东西的命令')}</p>}
					{record.result && <Markdown className="ai-team-result" text={record.result} />}
					{error && <pre className="ai-team-error-whole">{error}</pre>}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}
