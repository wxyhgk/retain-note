import { useEffect, useState } from 'react';


import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem, Subagent } from '@blog/agent-protocol/conversation.ts';
import { isPicture, pictureUrl } from '../ai-markdown';
import { commandOf, exitedOnly, exitOf, exitWords, tookOf } from './tool-words';
import { Diff, Markdown, relativeTo, useItems, type ToolItem } from './item-base';

/** The AI's work, as items of the AI panel: a tool it called, the subagents it runs, its plan. */

const TOOL_ICONS: Record<string, string> = { execute: '›_', read: '◫', edit: '✎', delete: '⌫', move: '⇄', search: '⌕', fetch: '⇣', think: '…', switch_mode: '⇆', other: '•' };
/** The pictures a tool call read (a plot the agent drew, looked at): their paths. */
export function picturesOf(item: ToolItem): string[] {
	if (item.toolKind !== 'read') return [];
	const input = item.rawInput as { path?: unknown; file_path?: unknown } | null;
	const paths = [...item.locations.map((location) => location.path), input?.path, input?.file_path].filter((path): path is string => typeof path === 'string' && isPicture(path));
	return [...new Set(paths)];
}

export function Tool({ item }: { item: ToolItem }) {
	const { conversation } = useItems();
	const [open, setOpen] = useState(false);
	const command = commandOf(item);
	const paths = item.locations.map((location) => relativeTo(conversation, location.path) + (location.line ? `:${location.line}` : ''));
	const texts = item.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text && content.content.text !== command ? [content.content.text] : []));
	const diffs = item.content.flatMap((content) => (content.type === 'diff' ? [content] : []));
	const pictures = picturesOf(item);
	const output = item.output ? (item.output.length > 20_000 ? `…${item.output.slice(-20_000)}` : item.output) : '';
	const code = exitOf(item);
	const failedExit = code !== null && code !== 0;
	// Ran, and exited other than 0: said as that, in gray, not as a call that failed (its output is there to read).
	const exited = exitedOnly(item);
	const hasDetail = (paths.length > 0 && item.toolKind !== 'edit') || texts.length > 0 || diffs.length > 0 || pictures.length > 0 || Boolean(output) || failedExit;
	const label = command ?? item.title ?? '';
	return (
		<div className={`ai-tool${open ? ' is-open' : ''}${hasDetail ? ' has-detail' : ''}${exited ? ' is-exited' : ''}`} data-status={item.status} data-kind={item.toolKind}>
			<button type="button" className="ai-tool-row" aria-expanded={open} onClick={() => setOpen(!open)}>
				<span className="ai-tool-icon">{TOOL_ICONS[item.toolKind] ?? TOOL_ICONS.other}</span>
				<span className={`ai-tool-title${command ? ' is-command' : ''}`} title={label}>
					{label}
				</span>
				{tookOf(item) !== null && <span className="ai-tool-took">{lasted(tookOf(item)!)}</span>}
				<span className="ai-tool-state" aria-label={exited ? exitWords(item, code!) : { pending: t('等待'), in_progress: t('进行中'), completed: t('完成'), failed: t('失败'), interrupted: t('已中断') }[item.status]}>
					{exited ? exitWords(item, code!) : item.status === 'completed' ? '✓' : item.status === 'failed' ? '✗' : item.status === 'pending' ? t('等待') : item.status === 'interrupted' ? t('已中断') : ''}
				</span>
			</button>
			<div className="ai-tool-detail">
				{paths.length > 0 && item.toolKind !== 'edit' && <p className="ai-tool-paths">{paths.join('  ')}</p>}
				{diffs.map((diff, at) => (
					<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} />
				))}
				{texts.map((text, at) => (
					<Markdown key={at} className="ai-tool-text" text={text} />
				))}
				{/* A picture it looked at (read): shown, as the agent saw it. */}
				{pictures.map((path) => (
					<img key={path} className="ai-tool-picture" src={pictureUrl(path)} alt={relativeTo(conversation, path)} />
				))}
				{output && <pre className="ai-tool-output">{output}</pre>}
				{failedExit && !exited && <p className="ai-tool-exit">{t('退出码 {code}', { code })}</p>}
			</div>
		</div>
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
		<div className={`ai-subagent${open ? ' is-open' : ''}`} data-status={agent.status}>
			<button type="button" className="ai-subagent-row" aria-expanded={open} onClick={() => setOpen(!open)}>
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
			{open && (
				<div className="ai-subagent-detail">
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
				</div>
			)}
		</div>
	);
}

export function Plan({ item }: { item: Extract<ConversationItem, { kind: 'plan' }> }) {
	return (
		<div className="ai-plan">
			<p className="ai-plan-title">{t('计划')}</p>
			<ul>
				{item.entries.map((entry, at) => (
					<li key={at} className={`is-${entry.status}`}>
						<span className="ai-plan-mark">{entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '◐' : '○'}</span>
						<span>{entry.content}</span>
					</li>
				))}
			</ul>
		</div>
	);
}
