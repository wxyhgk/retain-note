import { Fragment, useEffect, useState, type ReactNode } from 'react';

import { Bot, Circle, CircleCheck, CircleDashed, CircleDot, CircleSlash, CircleX, ListTodo, type LucideIcon } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem, Subagent } from '@blog/agent-protocol/conversation.ts';
import { isPicture, pictureUrl } from '../ai-markdown';
import { lasted } from './tool-words';
import { Markdown, useItems, type ToolItem } from './item-base';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';
import { planBefore } from './panel-events';
import { iconOfAcpKind } from './activity/step-visuals';
import { linkSegments, planChanges, type PlanChange, type PlanEntry } from './tool-output';
import { extractTerminalLinks } from '../../panels/terminal-links';

/** The AI's work, as cards on its turn's timeline (activity/): the subagents a tool call runs, its plan. */

/** The pictures a tool call read (a plot the agent drew, looked at): their paths. */
export function picturesOf(item: ToolItem): string[] {
	if (item.toolKind !== 'read') return [];
	const input = item.rawInput as { path?: unknown; file_path?: unknown } | null;
	const paths = [...item.locations.map((location) => location.path), input?.path, input?.file_path].filter((path): path is string => typeof path === 'string' && isPicture(path));
	return [...new Set(paths)];
}

/**
 * Plain text with its http(s) addresses as links (what a command printed), and the paths in it (`src/a.ts:12:3`,
 * `/tmp/out.log`, found as the terminal finds them: terminal-links.ts) to click and look at (FileView.tsx).
 */
export function Linked({ text }: { text: string }) {
	return (
		<>
			{linkSegments(text).map((segment, at) =>
				segment.href ? (
					<a key={at} href={segment.href} target="_blank" rel="noreferrer">
						{segment.text}
					</a>
				) : (
					<Fragment key={at}>{withPaths(segment.text, at)}</Fragment>
				),
			)}
		</>
	);
}

/** Past this much printed, its paths are not looked for (a log of megabytes). */
const PATHS_IN_AT_MOST = 200_000;

function withPaths(text: string, key: number) {
	if (text.length > PATHS_IN_AT_MOST || !/[/.]/u.test(text)) return text;
	const parts: ReactNode[] = [];
	let offset = 0;
	let last = 0;
	for (const line of text.split('\n')) {
		for (const found of extractTerminalLinks(line)) {
			if (found.kind !== 'path') continue;
			const start = offset + found.start;
			if (start > last) parts.push(text.slice(last, start));
			parts.push(
				<span key={`${key}-${start}`} className="activity-file-ref" data-file-path={found.text} role="link" tabIndex={0}>
					{found.text}
				</span>,
			);
			last = start + found.text.length;
		}
		offset += line.length + 1;
	}
	if (!parts.length) return text;
	if (last < text.length) parts.push(text.slice(last));
	return parts;
}

/** The time now, again every second while `going` (a step's or a subagent's time counting up). */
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

/** Tokens, as few figures as tell them: 820, 8.1k, 1.2M. */
function tokensOf(count: number): string {
	if (count < 1000) return String(count);
	if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
	return `${(count / 1_000_000).toFixed(1)}M`;
}

/** How each subagent is going, by an icon (running: a turning mark, CSS); in color only when it is done or failed. */
const SUBAGENT_MARKS: Record<Subagent['status'], LucideIcon | null> = { waiting: CircleDashed, running: null, completed: CircleCheck, failed: CircleX, interrupted: CircleSlash };

/**
 * The subagents a tool call runs (pi's subagent extension), as Claude Code, opencode and Cline show theirs: a row each,
 * its name and task, what it is doing now, how many tools it called, how many tokens, how long; opened, its steps and
 * what it said. Shown in the conversation, not folded in with the steps: what it does takes long, and is what is waited for.
 */
const SubagentsIcon = Bot;

export function Subagents({ item }: { item: ToolItem }) {
	const agents = item.subagents ?? [];
	const now = useNow(agents.some((agent) => agent.status === 'running' || agent.status === 'waiting'));
	const done = agents.filter((agent) => agent.status === 'completed').length;
	const failed = agents.filter((agent) => agent.status === 'failed').length;
	const cut = agents.filter((agent) => agent.status === 'interrupted').length;
	const counts = [agents.length > 1 ? t('{done}/{total} 完成', { done, total: agents.length }) : '', failed ? t('{count} 个失败', { count: failed }) : '', cut ? t('{count} 个中断', { count: cut }) : ''].filter(Boolean).join(' · ');
	return (
		<div className="ai-subagents" data-status={item.status}>
			<p className="ai-subagents-title">
				<SubagentsIcon className="ai-subagents-icon" aria-hidden />
				<span>{item.title || t('子代理')}</span>
				{counts && <span className="ai-subagents-count">{counts}</span>}
			</p>
			{agents.map((agent) => (
				<SubagentRow key={agent.id} agent={agent} now={now} />
			))}
		</div>
	);
}

function SubagentRow({ agent, now }: { agent: Subagent; now: number }) {
	const [open, setOpen] = useState(false);
	const counts = [agent.toolUses ? t('{count} 次工具', { count: agent.toolUses }) : '', agent.tokens ? t('{count} tokens', { count: tokensOf(agent.tokens) }) : '', agent.cost ? `$${agent.cost.toFixed(agent.cost < 0.1 ? 3 : 2)}` : ''].filter(Boolean).join(' · ');
	const going = agent.status === 'running' || agent.status === 'waiting';
	const Mark = SUBAGENT_MARKS[agent.status];
	// Under its name: what it is doing now, or what went wrong; how much, beside it.
	const under = going ? (agent.status === 'waiting' ? t('准备中…') : agent.doing || t('思考中…')) : agent.status === 'failed' && !open ? agent.error.split('\n').at(-1) ?? '' : '';
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-subagent${open ? ' is-open' : ''}`} data-status={agent.status}>
				<CollapsibleTrigger asChild>
					<button type="button" className="ai-subagent-row">
						<span className="ai-subagent-line">
							<span className="ai-subagent-mark" aria-label={{ waiting: t('准备中'), running: t('进行中'), completed: t('完成'), failed: t('失败'), interrupted: t('已中断') }[agent.status]}>
								{Mark && <Mark aria-hidden />}
							</span>
							<span className="ai-subagent-name">{agent.step ? `${agent.step}. ${agent.name}` : agent.name}</span>
							<span className="ai-subagent-task" title={agent.task}>
								{agent.task}
							</span>
							<span className="ai-subagent-time">{lasted((agent.endedAt ?? now) - agent.startedAt)}</span>
						</span>
						{(under || counts) && (
							<span className="ai-subagent-sub">
								<span className={going ? 'ai-subagent-doing' : 'ai-subagent-error'}>{under}</span>
								<span className="ai-subagent-facts">{counts}</span>
							</span>
						)}
					</button>
				</CollapsibleTrigger>
				<CollapsibleContent className="ai-subagent-detail">
					<p className="ai-subagent-given">{agent.task}</p>
					{agent.model && <p className="ai-subagent-model">{agent.model}</p>}
					{agent.toolUses > agent.steps.length && <p className="ai-subagent-more">{t('前面还有 {count} 步', { count: agent.toolUses - agent.steps.length })}</p>}
					{agent.steps.length > 0 && (
						<ol className="ai-subagent-steps">
							{agent.steps.map((step, at) => {
								const Icon = iconOfAcpKind(step.kind);
								return (
								<li key={at} className={step.failed ? 'is-failed' : undefined}>
									<span className="ai-tool-icon">
										<Icon aria-hidden />
									</span>
									<span className="ai-subagent-step">{step.title}</span>
								</li>
								);
							})}
						</ol>
					)}
					{agent.output && <Markdown className="ai-subagent-output" text={agent.output} />}
					{agent.error && <pre className="ai-subagent-error">{agent.error}</pre>}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}

/** Each entry of a plan by an icon: done (in green), being done, to do. */
const PLAN_MARKS: Record<PlanEntry['status'], LucideIcon> = { completed: CircleCheck, in_progress: CircleDot, pending: Circle };
const PlanIcon = ListTodo;
const PLAN_STATES: Record<PlanEntry['status'], string> = { completed: t('完成'), in_progress: t('进行中'), pending: t('未开始') };

/** What changed of an entry, said beside it. */
function changeWords(change: PlanChange): string {
	switch (change.kind) {
		case 'added':
			return t('新增');
		case 'updated':
			return t('原来{state}', { state: PLAN_STATES[change.was] });
		case 'moved':
			return t('挪了位置');
		case 'removed':
			return t('去掉了');
	}
}

/**
 * Its plan, and what its latest update changed (as DeepSeek Harness says it): 「+2 新增 · 1 更新」 by its title, each
 * entry added, changed (what it was) or moved marked, those taken out after the rest, struck through.
 */
export function Plan({ item }: { item: Extract<ConversationItem, { kind: 'plan' }> }) {
	const { actions } = useItems();
	const before = planBefore.get(item);
	const changed = before ? planChanges(before, item.entries) : null;
	const summary = changed ? [changed.added ? t('+{count} 新增', { count: changed.added }) : '', changed.updated ? t('{count} 更新', { count: changed.updated }) : '', changed.removed ? t('{count} 去掉', { count: changed.removed }) : ''].filter(Boolean).join(' · ') : '';
	const rows = changed ? changed.entries : item.entries.map((entry) => ({ entry, change: null }));
	return (
		<div className="ai-plan">
			<p className="ai-plan-title">
				<PlanIcon className="ai-plan-icon" aria-hidden />
				{t('计划')}
				<span className="ai-plan-count">{`${item.entries.filter((entry) => entry.status === 'completed').length}/${item.entries.length}`}</span>
				{summary && <span className="ai-plan-changed">{summary}</span>}
				{/* A page of it (its steps a to-do list), after t3code's plan card (MIT): kept beside the notes. */}
				{actions.canMakePages() && item.entries.length > 0 && (
					<button type="button" className="ai-plan-save" title={t('把这个计划存成一个页面（待办清单）')} onClick={() => actions.planToPage(item.entries)}>
						{t('存成页面')}
					</button>
				)}
			</p>
			<ul>
				{rows.map(({ entry, change }, at) => {
					const Mark = PLAN_MARKS[entry.status];
					return (
					<li key={at} className={`is-${change?.kind === 'removed' ? 'removed' : entry.status}`} data-change={change?.kind}>
						<span className="ai-plan-mark" aria-label={PLAN_STATES[entry.status]}>
							<Mark aria-hidden />
						</span>
						<span className="ai-plan-words">{entry.content}</span>
						{change && <span className="ai-plan-change">{changeWords(change)}</span>}
					</li>
					);
				})}
			</ul>
		</div>
	);
}
