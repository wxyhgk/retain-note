import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';


import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem, Subagent } from '@blog/agent-protocol/conversation.ts';
import { isPicture, pictureUrl } from '../ai-markdown';
import { commandOf, exitedOnly, exitOf, exitWords, tookOf } from './tool-words';
import { Diff, Markdown, relativeTo, useItems, type ToolItem } from './item-base';
import { BlockCopy } from './copy-button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';
import { planBefore } from './panel-events';
import { readGroups, readNames } from './read-groups';
import { fencedOutput, lineCounts, linkSegments, planChanges, stripAnsi, type PlanChange, type PlanEntry } from './tool-output';

/** The AI's work, as items of the AI panel: a tool it called, the subagents it runs, its plan. */

const TOOL_ICONS: Record<string, string> = { execute: '›_', read: '◫', edit: '✎', delete: '⌫', move: '⇄', search: '⌕', fetch: '⇣', think: '…', switch_mode: '⇆', other: '•' };
/** The pictures a tool call read (a plot the agent drew, looked at): their paths. */
export function picturesOf(item: ToolItem): string[] {
	if (item.toolKind !== 'read') return [];
	const input = item.rawInput as { path?: unknown; file_path?: unknown } | null;
	const paths = [...item.locations.map((location) => location.path), input?.path, input?.file_path].filter((path): path is string => typeof path === 'string' && isPicture(path));
	return [...new Set(paths)];
}

/** Plain text with its http(s) addresses as links (what a command printed). */
function Linked({ text }: { text: string }) {
	return (
		<>
			{linkSegments(text).map((segment, at) =>
				segment.href ? (
					<a key={at} href={segment.href} target="_blank" rel="noreferrer">
						{segment.text}
					</a>
				) : (
					<Fragment key={at}>{segment.text}</Fragment>
				),
			)}
		</>
	);
}

/**
 * A command and what it printed, two blocks each with its copy button beside it (opencode's ConsoleOutput): the
 * printing without terminal colour codes, its addresses links.
 */
function ConsoleBlocks({ command, output }: { command: string | null; output: string }) {
	const { actions } = useItems();
	return (
		<div className="ai-console">
			{command && (
				<div className="ai-console-part is-command">
					<pre className="ai-console-text">{command}</pre>
					<BlockCopy label={t('复制命令')} copy={() => actions.copy(command, null)} />
				</div>
			)}
			{output && (
				<div className="ai-console-part">
					<pre className="ai-tool-output ai-console-text">
						<Linked text={output} />
					</pre>
					<BlockCopy label={t('复制输出')} copy={() => actions.copy(output, null)} />
				</div>
			)}
		</div>
	);
}

export function Tool({ item }: { item: ToolItem }) {
	const { conversation } = useItems();
	const [open, setOpen] = useState(false);
	const command = commandOf(item);
	const paths = item.locations.map((location) => relativeTo(conversation, location.path) + (location.line ? `:${location.line}` : ''));
	const said = item.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text && content.content.text !== command ? [content.content.text] : []));
	const diffs = item.content.flatMap((content) => (content.type === 'diff' ? [content] : []));
	const pictures = picturesOf(item);
	const printed = item.output ? stripAnsi(item.output.length > 20_000 ? `…${item.output.slice(-20_000)}` : item.output) : '';
	// A command's printing said as one code block (Claude Code's ```console```): shown as its output, a block of its own.
	const fenced = command && !printed && said.length === 1 ? fencedOutput(said[0]!) : null;
	const output = fenced !== null ? stripAnsi(fenced) : printed;
	const texts = fenced !== null ? [] : command ? said.map(stripAnsi) : said;
	// What an edit added and took away, beside it: +N −M.
	const counts = useMemo(() => (diffs.length ? diffs.reduce((sum, diff) => {
		const each = lineCounts(diff.oldText ?? '', diff.newText);
		return { added: sum.added + each.added, removed: sum.removed + each.removed };
	}, { added: 0, removed: 0 }) : null), [item.content]);
	const code = exitOf(item);
	const failedExit = code !== null && code !== 0;
	// Ran, and exited other than 0: said as that, in gray, not as a call that failed (its output is there to read).
	const exited = exitedOnly(item);
	// A command: opened, the whole of it to read and copy (its row may cut it short).
	const hasDetail = Boolean(command) || (paths.length > 0 && item.toolKind !== 'edit') || texts.length > 0 || diffs.length > 0 || pictures.length > 0 || Boolean(output) || failedExit;
	const label = command ?? item.title ?? '';
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-tool${open ? ' is-open' : ''}${hasDetail ? ' has-detail' : ''}${exited ? ' is-exited' : ''}`} data-status={item.status} data-kind={item.toolKind}>
				<CollapsibleTrigger asChild>
					<button type="button" className="ai-tool-row">
						<span className="ai-tool-icon">{TOOL_ICONS[item.toolKind] ?? TOOL_ICONS.other}</span>
						<span className={`ai-tool-title${command ? ' is-command' : ''}`} title={label}>
							{label}
						</span>
						{counts && (counts.added > 0 || counts.removed > 0) && (
							<span className="ai-tool-counts" aria-label={t('加了 {added} 行，删了 {removed} 行', counts)}>
								<span>{`+${counts.added}`}</span> <span>{`−${counts.removed}`}</span>
							</span>
						)}
						{tookOf(item) !== null && <span className="ai-tool-took">{lasted(tookOf(item)!)}</span>}
						<span className="ai-tool-state" aria-label={exited ? exitWords(item, code!) : { pending: t('等待'), in_progress: t('进行中'), completed: t('完成'), failed: t('失败'), interrupted: t('已中断') }[item.status]}>
							{exited ? exitWords(item, code!) : item.status === 'completed' ? '✓' : item.status === 'failed' ? '✗' : item.status === 'pending' ? t('等待') : item.status === 'interrupted' ? t('已中断') : ''}
						</span>
					</button>
				</CollapsibleTrigger>
				<CollapsibleContent className="ai-tool-detail">
					{paths.length > 0 && item.toolKind !== 'edit' && <p className="ai-tool-paths">{paths.join('  ')}</p>}
					{/* Each file on its own: open, unless there are many. */}
					{diffs.map((diff, at) => (
						<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} line={diff.line} open={diffs.length <= 3} />
					))}
					{texts.map((text, at) => (
						<Markdown key={at} className="ai-tool-text" text={text} />
					))}
					{/* A picture it looked at (read): shown, as the agent saw it. */}
					{pictures.map((path) => (
						<img key={path} className="ai-tool-picture" src={pictureUrl(path)} alt={relativeTo(conversation, path)} />
					))}
					{command ? <ConsoleBlocks command={command} output={output} /> : output && <pre className="ai-tool-output">{output}</pre>}
					{failedExit && !exited && <p className="ai-tool-exit">{t('退出码 {code}', { code })}</p>}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}

/**
 * A run of steps as the box of a stretch of work shows them (Transcript.tsx ToolRun): each its row, reads one after
 * another as one (read-groups.ts, after opencode), 「读了 a.ts、b.ts 等 5 个文件」; opened, each of them.
 */
export function ToolSteps({ tools, render }: { tools: ToolItem[]; render(item: ToolItem): ReactNode }) {
	return (
		<>
			{readGroups(tools).map((group) => ('reads' in group ? <ReadGroupRow key={group.reads[0]!.id} reads={group.reads} render={render} /> : <Fragment key={group.step.id}>{render(group.step)}</Fragment>))}
		</>
	);
}

/** How many of the files read are named in a group's row; the rest counted. */
const NAMED_READS = 3;

function ReadGroupRow({ reads, render }: { reads: ToolItem[]; render(item: ToolItem): ReactNode }) {
	const [open, setOpen] = useState(false);
	const names = readNames(reads);
	const going = reads.some((item) => item.status === 'pending' || item.status === 'in_progress');
	const failed = reads.filter((item) => item.status === 'failed').length;
	const named = names.slice(0, NAMED_READS).join('、');
	const words =
		names.length === 1
			? t('读了 {name} {count} 次', { name: named, count: reads.length })
			: names.length > NAMED_READS
				? t('读了 {names} 等 {count} 个文件', { names: named, count: names.length })
				: t('读了 {names}', { names: named });
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-tool ai-reads${open ? ' is-open' : ''} has-detail`} data-status={going ? 'in_progress' : failed ? 'failed' : 'completed'} data-kind="read">
				<CollapsibleTrigger asChild>
					<button type="button" className="ai-tool-row" title={names.join('、')}>
						<span className="ai-tool-icon">{TOOL_ICONS.read}</span>
						<span className="ai-tool-title">{words}</span>
						{failed > 0 && <span className="ai-reads-failed">{t('{count} 个失败', { count: failed })}</span>}
						<span className="ai-tool-state">{going ? '' : failed ? '✗' : '✓'}</span>
					</button>
				</CollapsibleTrigger>
				<CollapsibleContent className="ai-reads-list">{reads.map((item) => <Fragment key={item.id}>{render(item)}</Fragment>)}</CollapsibleContent>
			</div>
		</Collapsible>
	);
}

/** The time now, again every second while `going` (a subagent's time counting up). */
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

/** How long, as a person says it: 42 秒, 3 分 05 秒. */
function lasted(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	return seconds < 60 ? t('{seconds} 秒', { seconds }) : t('{minutes} 分 {seconds} 秒', { minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, '0') });
}

/** Tokens, as few figures as tell them: 820, 8.1k, 1.2M. */
function tokensOf(count: number): string {
	if (count < 1000) return String(count);
	if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
	return `${(count / 1_000_000).toFixed(1)}M`;
}

const SUBAGENT_MARKS: Record<Subagent['status'], string> = { waiting: '○', running: '', completed: '✓', failed: '✗', interrupted: '–' };

/**
 * The subagents a tool call runs (pi's subagent extension), as Claude Code, opencode and Cline show theirs: a row each,
 * its name and task, what it is doing now, how many tools it called, how many tokens, how long; opened, its steps and
 * what it said. Shown in the conversation, not folded in with the steps: what it does takes long, and is what is waited for.
 */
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
	// Under its name: what it is doing now, or what went wrong; how much, beside it.
	const under = going ? (agent.status === 'waiting' ? t('准备中…') : agent.doing || t('思考中…')) : agent.status === 'failed' && !open ? agent.error.split('\n').at(-1) ?? '' : '';
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-subagent${open ? ' is-open' : ''}`} data-status={agent.status}>
				<CollapsibleTrigger asChild>
					<button type="button" className="ai-subagent-row">
						<span className="ai-subagent-line">
							<span className="ai-subagent-mark" aria-label={{ waiting: t('准备中'), running: t('进行中'), completed: t('完成'), failed: t('失败'), interrupted: t('已中断') }[agent.status]}>
								{SUBAGENT_MARKS[agent.status]}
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
							{agent.steps.map((step, at) => (
								<li key={at} className={step.failed ? 'is-failed' : undefined}>
									<span className="ai-tool-icon">{TOOL_ICONS[step.kind] ?? TOOL_ICONS.other}</span>
									<span className="ai-subagent-step">{step.title}</span>
								</li>
							))}
						</ol>
					)}
					{agent.output && <Markdown className="ai-subagent-output" text={agent.output} />}
					{agent.error && <pre className="ai-subagent-error">{agent.error}</pre>}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}

const PLAN_MARKS: Record<PlanEntry['status'], string> = { completed: '✓', in_progress: '◐', pending: '○' };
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
				{t('计划')}
				{summary && <span className="ai-plan-changed">{summary}</span>}
				{/* A page of it (its steps a to-do list), after t3code's plan card (MIT): kept beside the notes. */}
				{actions.canMakePages() && item.entries.length > 0 && (
					<button type="button" className="ai-plan-save" title={t('把这个计划存成一个页面（待办清单）')} onClick={() => actions.planToPage(item.entries)}>
						{t('存成页面')}
					</button>
				)}
			</p>
			<ul>
				{rows.map(({ entry, change }, at) => (
					<li key={at} className={`is-${change?.kind === 'removed' ? 'removed' : entry.status}`} data-change={change?.kind}>
						<span className="ai-plan-mark">{PLAN_MARKS[entry.status]}</span>
						<span className="ai-plan-words">{entry.content}</span>
						{change && <span className="ai-plan-change">{changeWords(change)}</span>}
					</li>
				))}
			</ul>
		</div>
	);
}
