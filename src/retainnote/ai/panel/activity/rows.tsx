import { memo, useMemo, type ReactNode } from 'react';
import { FileSearch, type LucideIcon } from '../../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { pictureUrl } from '../../ai-markdown';
import { Diff, Markdown, relativeTo, useItems, type ToolItem } from '../item-base';
import { ansiRuns, fencedOutput, stripAnsi } from '../tool-output';
import { Linked, Plan, picturesOf, Subagents } from '../ToolItems';
import { ThinkingWindow } from '../ThinkingWindow';
import { useActivityRender } from './activity-context';
import { ActivityMembers, ActivityRow, useGroupPlace } from './activity-row';
import { CopyAction, DetailBox, ResultBody } from './detail-box';
import { useDisclosure } from './disclosure-store';
import { commandsVerdict, isFailureStatus, isLiveStatus, thoughtBodyWithoutTitle, thoughtShown, thoughtTitle, type ActivityStep, type StepStatus } from './model';
import { BusyDots, RailIcon } from './rail-icon';
import { runningGlyph } from './activity-glyph';
import { GROUP_ICON, kindText, PLAN_ICON, statusText, THOUGHT_ICON, ToolFigure, toolIcon } from './step-visuals';
import { formatClock, LIVE_CLOCK_AFTER_MS, useLiveElapsed } from './use-live-elapsed';
import { elapsedLabel } from './activity-header';
import { useStore } from '../../../common/store';
import { fileRoots } from '../file-view-state';

/**
 * The rows of a reply's timeline, a kind of step each (ActivityTimeline.tsx draws them): a thought, words said between
 * the steps (on a dot), a read or a search or a page (and a run of them, 「查看 3 个文件，1 次搜索」), a command (and a
 * run of them, 「运行了 3 条命令」), a file changed, any other tool call, the plan, and what is hosted on the rail as
 * the card it is (subagents, a question, a leave waiting, a retry counting down).
 *
 * After codeg's src/components/message/activity/rows/ (Apache-2.0; THIRD_PARTY_NOTICES.md): thought-row.tsx,
 * hosted-row.tsx (`HostedRow`, `NoteRow`), explore-rows.tsx, command-rows.tsx, edit-row.tsx, generic-row.tsx,
 * plan-row.tsx; their words, made for RetainNote's items. Drawn as OpenChamber draws its tool rows and reasoning
 * (activity-row.tsx; message/parts/ReasoningPart.tsx for a thought): a title in the rows' quiet colour, what the step is
 * about in their strong one.
 */

type ToolStep = ActivityStep & { item: ToolItem; tool: NonNullable<ActivityStep['tool']> };

/**
 * What a tool call said and printed, as it printed it (its colour codes in: a command's panel shows them, Printed): its
 * printing (the last of a long one), else a fenced block's inside, else what it said.
 */
export function toolPrinted(item: ToolItem): string {
	const said = item.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text ? [content.content.text] : []));
	const output = item.output ?? '';
	const printed = output.length > 20_000 ? `…${output.slice(-20_000)}` : output;
	// Only colour codes printed: as nothing printed.
	if (printed && stripAnsi(printed)) return printed;
	if (said.length === 1) {
		const fenced = fencedOutput(said[0]!);
		if (fenced !== null) return fenced;
	}
	return said.join('\n\n');
}

/** What a tool call said and printed, as text (copied, searched, given to plugins): toolPrinted without colour codes. */
export function toolText(item: ToolItem): string {
	return stripAnsi(toolPrinted(item));
}

const ANSI_CLASS: Record<string, string> = { red: 'ai-ansi-red', green: 'ai-ansi-green', yellow: 'ai-ansi-yellow', blue: 'ai-ansi-blue', magenta: 'ai-ansi-magenta', cyan: 'ai-ansi-cyan' };

// From Kettu: src/renderer/src/features/session/entries/shell-block.tsx (adapted)
/**
 * What a command printed in the colours, bold and dim it set (tool-output.ts ansiRuns; after Kettu's
 * src/renderer/src/features/session/entries/shell-block.tsx `Printed`), in the theme's colours (ai-panel.css
 * .ai-ansi-…), its addresses and paths links (Linked). Spans of text only: selected and copied, it is plain text.
 */
export function Printed({ text }: { text: string }) {
	const runs = useMemo(() => ansiRuns(text), [text]);
	return runs.map((run, at) =>
		run.colour || run.bold || run.dim ? (
			<span key={at} className={cn(run.colour && ANSI_CLASS[run.colour], run.bold && 'ai-ansi-bold', run.dim && 'ai-ansi-dim')}>
				<Linked text={run.text} />
			</span>
		) : (
			<Linked key={at} text={run.text} />
		),
	);
}

/* ---- A thought ---- */

// From OpenChamber: packages/ui/src/components/chat/message/parts/ReasoningPart.tsx (adapted)
/**
 * 「思考 读一下配置」, as OpenChamber's reasoning line (a brain for its icon, its title and what it is about both quiet):
 * folded (opening a thought is the reader's call, and it never closes itself once the thought is done); open, the
 * thought in muted words, less the heading its row shows, in a block with a line down its left. While it is written:
 * 「正在思考」 and OpenChamber's busy dots, its latest lines in a window under its row (ThinkingWindow.tsx, after Open
 * Vetta's).
 */
export const ThoughtRow = memo(function ThoughtRow({ step, last }: { step: ActivityStep; last: boolean }) {
	const item = step.item as Extract<ConversationItem, { kind: 'thought' }>;
	const { live } = useActivityRender();
	// Being written: the last row of the stretch of timeline being written, and not ended (the server ends a thought as
	// soon as anything comes after it, an interjection among them: Transcript.thoughtEnds).
	const streaming = live && last && !item.endedAt;
	const text = useMemo(() => thoughtShown(item.text), [item.text]);
	const title = useMemo(() => thoughtTitle(text, streaming), [text, streaming]);
	const body = useMemo(() => thoughtBodyWithoutTitle(text, title).trim(), [text, title]);
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false });
	const status: StepStatus = streaming ? 'running' : 'succeeded';
	return (
		<ActivityRow
			stepKey={step.key}
			status={status}
			className={cn('ai-thought', open && 'is-open', streaming && 'is-going')}
			attributes={{ 'data-thought': item.id, 'data-kind': 'thought' }}
			marker={<RailIcon icon={THOUGHT_ICON} glyph={runningGlyph('thought', status)} status={status} label={`${kindText('thought')}, ${statusText(status)}`} />}
			expandable={body.length > 0}
			expanded={open}
			onExpandedChange={setOpen}
			title={title ?? undefined}
			addon={streaming && !open ? <ThinkingWindow text={text} /> : null}
			detail={() => (
				<div className="ai-thought-text activity-thought-body">
					<Markdown className="ai-thought-markdown" text={body} />
				</div>
			)}
		>
			<span className="activity-label ai-thought-head-words">
				<span className={cn('activity-verb', streaming && 'activity-shimmer')}>{streaming ? t('正在思考') : t('思考')}</span>
				{streaming && !title ? <BusyDots /> : null}
				{title ? (
					<span className="activity-words" dir="auto">
						{title}
					</span>
				) : null}
			</span>
		</ActivityRow>
	);
});

/* ---- Cards on the rail, words between the steps ---- */

/** A step whose body is a card of its own (subagents, a question, a leave waiting): its icon at its left, the card beside it. */
export const HostedRow = memo(function HostedRow({ stepKey, icon, status, kindLabel, inset = true, children, kind, glyphKind }: { stepKey: string; icon: LucideIcon; status: StepStatus; kindLabel: string; inset?: boolean; children: ReactNode; kind?: string; glyphKind?: string }) {
	return (
		<li className="activity-item is-hosted" data-marker="ring" data-status={status} data-step-key={stepKey} data-kind={kind} data-body="">
			<span className="activity-marker">
				<RailIcon icon={icon} glyph={glyphKind !== undefined ? runningGlyph(glyphKind, status) : undefined} status={status} label={`${kindLabel}, ${statusText(status)}`} />
			</span>
			<div className={cn('activity-hosted', inset && 'is-inset')}>{children}</div>
		</li>
	);
});

/** Words the agent wrote between the steps: as an answer's, between the rows (OpenChamber draws them so too). */
export const NoteRow = memo(function NoteRow({ stepKey, children }: { stepKey: string; children: ReactNode }) {
	return (
		<li className="activity-item" data-marker="dot" data-step-key={stepKey} data-kind="note" data-body="">
			<div className="activity-note" dir="auto">
				{children}
			</div>
		</li>
	);
});

/* ---- Reads, searches, pages ---- */

const STEP_VERBS: Record<string, string> = { read: t('读取'), search: t('搜索'), fetch: t('抓取'), 'web-search': t('联网搜索') };

/**
 * One read, search or page looked up: 「读取 src/a.ts」, 「抓取 linux.do/t/topic/3」; inside a group a row a size
 * smaller. A failure nothing redid opens by itself, its error in a red box.
 */
export const ExploreRow = memo(function ExploreRow({ step, standalone = false }: { step: ToolStep; standalone?: boolean }) {
	const { recoveredKeys } = useActivityRender();
	const { tool, item } = step;
	const failed = isFailureStatus(tool.status);
	const live = isLiveStatus(tool.status);
	const text = toolText(item);
	const pictures = picturesOf(item);
	const expandable = Boolean(text.trim()) || pictures.length > 0;
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false, force: failed && !recoveredKeys.has(step.key), showing: tool.status === 'awaiting' });
	// A file read: its path clicked, the file looked at (the lines read marked).
	const readFile = tool.kind === 'read' && tool.target?.path ? { path: tool.target.path, lines: tool.target.lines ?? null } : undefined;
	return (
		<ActivityRow
			stepKey={step.key}
			status={tool.status}
			variant={standalone ? 'main' : 'child'}
			attributes={{ 'data-kind': item.toolKind, 'data-tool': item.id }}
			marker={<RailIcon icon={toolIcon(tool)} glyph={runningGlyph(tool.kind, tool.status)} status={tool.status} size={standalone ? 'md' : 'sm'} label={`${kindText(tool.kind)}, ${statusText(tool.status)}`} />}
			expandable={expandable}
			expanded={open}
			onExpandedChange={setOpen}
			title={tool.target?.full}
			approval={tool.approval}
			trailing={
				<>
					{!open && pictures[0] ? <img className="activity-thumb" src={pictureUrl(pictures[0])} alt="" /> : null}
					<ToolFigure tool={tool} />
				</>
			}
			detail={() =>
				failed ? (
					<DetailBox tone="danger" anchor="end">
						<ResultBody text={text || t('失败')} tone="danger" />
					</DetailBox>
				) : (
					<>
						{pictures.map((path) => (
							<img key={path} className="ai-tool-picture" src={pictureUrl(path)} alt={tool.target?.text ?? ''} />
						))}
						{text.trim() ? (
							<DetailBox actions={readFile ? <LookAction path={readFile.path} lines={readFile.lines} /> : undefined}>
								<ResultBody text={text} />
							</DetailBox>
						) : null}
					</>
				)
			}
		>
			<span className="activity-label">
				{STEP_VERBS[tool.kind] ? <span className={cn('activity-verb', live && 'activity-shimmer')}>{STEP_VERBS[tool.kind]}</span> : null}
				<span className="activity-target" dir="ltr">
					{readFile ? <PathLabel path={tool.target!.text} file={readFile} /> : (tool.target?.text ?? '')}
				</span>
				{tool.detail ? <span className="activity-words">{tool.detail}</span> : null}
			</span>
		</ActivityRow>
	);
});

/** 「3 个文件，1 次搜索，2 个网页」 for a group of reads' header. */
function exploreSummary(steps: ToolStep[]): string {
	const files = new Set<string>();
	let searches = 0;
	let pages = 0;
	let webSearches = 0;
	for (const step of steps) {
		if (step.tool.kind === 'read') files.add(step.tool.target?.path ?? step.tool.target?.text ?? step.key);
		else if (step.tool.kind === 'search') searches += 1;
		else if (step.tool.kind === 'fetch') pages += 1;
		else if (step.tool.kind === 'web-search') webSearches += 1;
	}
	return [files.size ? t('{count} 个文件', { count: files.size }) : '', searches ? t('{count} 次搜索', { count: searches }) : '', pages ? t('{count} 个网页', { count: pages }) : '', webSearches ? t('{count} 次联网搜索', { count: webSearches }) : ''].filter(Boolean).join(t('，'));
}

const lastLive = (steps: ToolStep[]) => [...steps].reverse().find((step) => isLiveStatus(step.tool.status)) ?? null;

/**
 * 「查看 3 个文件，1 次搜索」: a run of reads and searches. Folded unless a member failed and nothing redid it. Open, its
 * members end on a foot that turns while more may join it, then folds it. Folded while it is the reply's last row, the
 * member going on shows under its header (the step in hand is never hidden).
 */
export const ExploreGroupRow = memo(function ExploreGroupRow({ groupKey, steps, status, followed }: { groupKey: string; steps: ToolStep[]; status: StepStatus; followed: boolean }) {
	const { recoveredKeys } = useActivityRender();
	const summary = exploreSummary(steps);
	const failures = steps.filter((step) => isFailureStatus(step.tool.status));
	const failedOpen = failures.some((step) => !recoveredKeys.has(step.key));
	const [open, setOpen] = useDisclosure(`group:${groupKey}`, { defaultOpen: false, force: failedOpen });
	const live = isLiveStatus(status);
	const { current, going } = useGroupPlace(followed);
	const liveStep = open ? null : current && live ? lastLive(steps) : null;
	return (
		<ActivityRow
			stepKey={groupKey}
			status={status}
			attributes={{ 'data-kind': 'explore', 'data-group': '' }}
			marker={<RailIcon icon={GROUP_ICON} glyph={runningGlyph('explore', status)} status={status} label={`${kindText('explore')}, ${statusText(status)}`} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			addon={
				liveStep ? (
					<ActivityMembers>
						<ExploreRow step={liveStep} />
					</ActivityMembers>
				) : null
			}
			trailing={failures.length ? <span className="activity-tone-danger">{t('{count} 条失败', { count: failures.length })}</span> : null}
			detail={() => (
				<ActivityMembers foot={{ working: going, after: 'dot', what: summary, onFold: () => setOpen(false) }}>
					{steps.map((step) => (
						<ExploreRow key={step.key} step={step} />
					))}
				</ActivityMembers>
			)}
		>
			<span className="activity-label">
				<span className={cn('activity-verb', live && 'activity-shimmer')}>{live ? t('正在查看') : t('查看')}</span>
				<span className="activity-words">{summary}</span>
			</span>
		</ActivityRow>
	);
});

/* ---- Commands ---- */

/** Below this a command's time is noise. */
const SHOW_DURATION_MS = 10_000;
/** Lines of a command going on shown under its folded row. */
const LIVE_TAIL_LINES = 3;

/** A command's line in the row: its description, else its first line (and how many more there are). */
function CommandLabel({ step }: { step: ToolStep }) {
	const command = step.tool.command!;
	const live = isLiveStatus(step.tool.status);
	const extra = command.lines - 1;
	return (
		<span className="activity-label">
			<span className={cn('activity-verb', live && 'activity-shimmer')}>{t('命令')}</span>
			{command.description ? (
				<span className="activity-words" dir="auto">
					{command.description}
				</span>
			) : (
				<>
					<span className="activity-target" dir="ltr">
						{step.tool.target?.text ?? ''}
					</span>
					{extra > 0 ? <span className="activity-words is-fixed">{t('+{count} 行', { count: extra })}</span> : null}
				</>
			)}
		</span>
	);
}

/**
 * 「命令  跑一下测试   exit 1」: a shell command. The row says what the command is for (the agent's own words of it),
 * else the command; its panel opens on the command itself and what it printed, a copy button for each, the end in view
 * for a failure or one going on. Folded however it ended (a command that exits other than 0 is routine); only one waiting
 * on the author opens itself. One going on stays folded, its last lines under it; past 10 seconds, a running clock.
 */
export const CommandRow = memo(function CommandRow({ step, inGroup = false }: { step: ToolStep; inGroup?: boolean }) {
	const { tool, item } = step;
	const command = tool.command!;
	// As printed (its colours shown), and as text (copied, counted, its last lines while it runs).
	const printed = useMemo(() => toolPrinted(item).replace(/\n+$/u, ''), [item]);
	const output = useMemo(() => stripAnsi(printed).replace(/\n+$/u, ''), [printed]);
	const live = isLiveStatus(tool.status);
	const failed = isFailureStatus(tool.status);
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false, showing: tool.status === 'awaiting' });
	const elapsed = useLiveElapsed(step.key, live, item.startedAt);
	const clock = elapsed !== null && elapsed >= LIVE_CLOCK_AFTER_MS ? formatClock(elapsed) : null;
	const took = item.startedAt && item.endedAt ? item.endedAt - item.startedAt : 0;
	const duration = tool.status === 'succeeded' && took >= SHOW_DURATION_MS ? elapsedLabel(took) : null;
	const showCommand = Boolean(command.description) || command.lines > 1 || command.display.length > 40;
	const lines = output ? output.split('\n').length : 0;
	const tail = useMemo(
		() =>
			output
				.split('\n')
				.filter((line) => line.trim())
				.slice(-LIVE_TAIL_LINES)
				.join('\n'),
		[output],
	);
	return (
		<ActivityRow
			stepKey={step.key}
			status={tool.status}
			variant={inGroup ? 'child' : 'main'}
			attributes={{ 'data-kind': 'execute', 'data-tool': item.id }}
			marker={<RailIcon icon={toolIcon(tool)} glyph={runningGlyph('command', tool.status)} status={tool.status} size={inGroup ? 'sm' : 'md'} label={`${kindText('command')}, ${statusText(tool.status, tool.exit)}`} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			title={command.description ?? command.display}
			approval={tool.approval}
			trailing={duration ?? (clock ? <span aria-hidden="true">{clock}</span> : <ToolFigure tool={tool} />)}
			addon={live && !open && tail ? <pre className="activity-live-tail" aria-hidden="true">{tail}</pre> : null}
			detail={() => (
				<DetailBox
					tone={failed ? 'danger' : 'neutral'}
					anchor={failed || live ? 'end' : 'start'}
					footer={output ? t('{count} 行', { count: lines }) : null}
					actions={
						<>
							<CopyAction text={command.display} label={t('复制命令')} />
							{output ? <CopyAction text={output} label={t('复制输出')} /> : null}
						</>
					}
				>
					{showCommand ? (
						<pre className="activity-command" dir="ltr">
							<span className="activity-prompt">$ </span>
							{command.display}
						</pre>
					) : null}
					{output ? (
						<pre className="activity-output" dir="ltr">
							<Printed text={printed} />
						</pre>
					) : (
						<p className="activity-no-output">{t('无输出')}</p>
					)}
				</DetailBox>
			)}
		>
			<CommandLabel step={step} />
		</ActivityRow>
	);
});

/**
 * 「运行了 2 条命令 · 全部通过」. While the reply is written it lists its commands as they run, and folds once the reply
 * has moved past it; a reply done folds them all. Open, its commands end on a foot (「收起 3 条命令」). 「全部通过」 only
 * once it is over (commandsVerdict).
 */
export const CommandGroupRow = memo(function CommandGroupRow({ groupKey, steps, status, followed }: { groupKey: string; steps: ToolStep[]; status: StepStatus; followed: boolean }) {
	const { live: replyLive } = useActivityRender();
	const live = isLiveStatus(status);
	const ended = followed && !live && status !== 'awaiting';
	const { current, going } = useGroupPlace(followed);
	const [open, setOpen] = useDisclosure(`group:${groupKey}`, { defaultOpen: replyLive && !ended });
	const liveStep = open ? null : current && live ? lastLive(steps) : null;
	const verdict = commandsVerdict(steps.map((step) => step.tool.status), current);
	return (
		<ActivityRow
			stepKey={groupKey}
			status={status}
			attributes={{ 'data-kind': 'commands', 'data-group': '' }}
			marker={<RailIcon icon={GROUP_ICON} glyph={runningGlyph('command', status)} status={status} label={`${kindText('command')}, ${statusText(status)}`} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			trailing={verdict === 'passed' ? t('全部通过') : verdict ? <span className="activity-tone-danger">{t('{count} 条失败', { count: verdict.failed })}</span> : null}
			addon={
				liveStep ? (
					<ActivityMembers>
						<CommandRow step={liveStep} inGroup />
					</ActivityMembers>
				) : null
			}
			detail={() => (
				<ActivityMembers foot={{ working: going, after: 'ring', what: t('{count} 条命令', { count: steps.length }), onFold: () => setOpen(false) }}>
					{steps.map((step) => (
						<CommandRow key={step.key} step={step} inGroup />
					))}
				</ActivityMembers>
			)}
		>
			<span className={cn('activity-verb', live && 'activity-shimmer')}>{live ? t('正在运行 {count} 条命令', { count: steps.length }) : t('运行了 {count} 条命令', { count: steps.length })}</span>
		</ActivityRow>
	);
});

/* ---- A file changed ---- */

/**
 * A path with its folder quieter, cut first (a long one keeps its name: cut in the middle, as codeg's). `file`: the file
 * it is, clicked to look at it (FileView.tsx: its place written whole, the lines read, the step that changed it).
 */
export function PathLabel({ path, file }: { path: string; file?: { path: string; lines?: { from: number; to: number } | null; tool?: string } }) {
	const cut = path.replaceAll('\\', '/').replace(/\/$/u, '').lastIndexOf('/');
	return (
		<span
			className={cn('activity-path', file && 'is-file')}
			dir="ltr"
			title={file?.path ?? path}
			data-file-path={file?.path}
			data-file-lines={file?.lines ? `${file.lines.from}-${file.lines.to}` : undefined}
			data-file-tool={file?.tool}
		>
			{cut > 0 ? <span className="activity-path-dir">{path.slice(0, cut + 1)}</span> : null}
			<span className="activity-path-name">{path.slice(cut + 1)}</span>
		</span>
	);
}

/** A box's action: the file looked at in the file view (as a click on its path does; a button, for the keyboard). */
function LookAction({ path, lines, tool }: { path: string; lines?: { from: number; to: number } | null; tool?: string }) {
	return (
		<button type="button" className="activity-copy" data-file-path={path} data-file-lines={lines ? `${lines.from}-${lines.to}` : undefined} data-file-tool={tool}>
			<FileSearch aria-hidden="true" />
			{t('查看文件')}
		</button>
	);
}

/** 「编辑 src/panel.ts  +3 −1」 (新建, 删除; several files: 「编辑了 2 个文件」); open, each file's change. */
export const EditRow = memo(function EditRow({ step }: { step: ToolStep }) {
	const { recoveredKeys } = useActivityRender();
	const { tool, item } = step;
	const failed = isFailureStatus(tool.status);
	const live = isLiveStatus(tool.status);
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false, force: failed && !recoveredKeys.has(step.key), showing: tool.status === 'awaiting' });
	const diffs = item.content.flatMap((content) => (content.type === 'diff' ? [content] : []));
	const errorText = failed ? toolText(item) : '';
	const files = tool.diff?.files ?? [];
	const single = files.length <= 1;
	const verb = live ? t('正在编辑') : tool.kind === 'delete' || tool.diff?.deleted ? t('删除') : tool.kind === 'move' ? t('移动') : tool.diff?.made ? t('新建') : t('编辑');
	return (
		<ActivityRow
			stepKey={step.key}
			status={tool.status}
			attributes={{ 'data-kind': item.toolKind, 'data-tool': item.id }}
			marker={<RailIcon icon={toolIcon(tool)} glyph={runningGlyph(tool.kind, tool.status)} status={tool.status} label={`${kindText('edit')}, ${statusText(tool.status)}`} />}
			expandable={diffs.length > 0 || Boolean(errorText.trim())}
			expanded={open}
			onExpandedChange={setOpen}
			title={files.join('\n') || undefined}
			approval={tool.approval}
			trailing={<ToolFigure tool={tool} />}
			detail={() => (
				<div className="activity-stack">
					{errorText.trim() ? (
						<DetailBox tone="danger" anchor="end">
							<ResultBody text={errorText} tone="danger" />
						</DetailBox>
					) : null}
					{diffs.map((diff, at) => (
						<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} line={diff.line} open={diffs.length <= 3} look={{ tool: item.id }} />
					))}
				</div>
			)}
		>
			<span className="activity-label">
				<span className={cn('activity-verb', live && 'activity-shimmer')}>{single ? verb : t('编辑了 {count} 个文件', { count: files.length })}</span>
				{single && tool.target ? <PathLabel path={tool.target.text} file={tool.target.path ? { path: tool.target.path, tool: item.id } : undefined} /> : null}
			</span>
		</ActivityRow>
	);
});

/* ---- Any other tool call ---- */

/** A call's arguments as they are shown (JSON printed); none when it has none. */
function argumentsText(input: unknown): string | null {
	if (input === null || input === undefined) return null;
	if (typeof input === 'string') return input.trim() || null;
	if (typeof input === 'object' && !Object.keys(input).length) return null;
	return JSON.stringify(input, null, 2);
}

/**
 * Any other tool call: its name in the code face, the argument that says what it was for after it; open, its
 * arguments and its result (a failure's red, opened by itself unless a later call redid it).
 */
export const GenericRow = memo(function GenericRow({ step }: { step: ToolStep }) {
	const { recoveredKeys } = useActivityRender();
	const { tool, item } = step;
	const failed = isFailureStatus(tool.status);
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: false, force: failed && !recoveredKeys.has(step.key), showing: tool.status === 'awaiting' });
	const args = useMemo(() => argumentsText(item.rawInput), [item.rawInput]);
	const result = toolText(item);
	return (
		<ActivityRow
			stepKey={step.key}
			status={tool.status}
			attributes={{ 'data-kind': item.toolKind, 'data-tool': item.id }}
			marker={<RailIcon icon={toolIcon(tool)} glyph={runningGlyph(tool.kind, tool.status)} status={tool.status} label={`${kindText(tool.kind)}, ${statusText(tool.status)}`} />}
			expandable={Boolean(args) || Boolean(result.trim())}
			expanded={open}
			onExpandedChange={setOpen}
			title={tool.detail ?? tool.target?.full ?? undefined}
			approval={tool.approval}
			trailing={<ToolFigure tool={tool} />}
			detail={() => (
				<div className="activity-stack">
					{args ? (
						<DetailBox>
							<p className="activity-box-label">{t('参数')}</p>
							<ResultBody text={args} />
						</DetailBox>
					) : null}
					{result.trim() ? (
						<DetailBox tone={failed ? 'danger' : 'neutral'} anchor={failed ? 'end' : 'start'}>
							<p className="activity-box-label">{t('结果')}</p>
							<ResultBody text={result} tone={failed ? 'danger' : 'neutral'} />
						</DetailBox>
					) : null}
				</div>
			)}
		>
			<span className="activity-label">
				<span className={cn('activity-name', failed && 'is-danger')}>{tool.target?.text ?? item.toolKind}</span>
				{tool.detail ? (
					<span className="activity-words" dir="auto">
						{tool.detail}
					</span>
				) : null}
			</span>
		</ActivityRow>
	);
});

/* ---- The plan, subagents ---- */

/** 「更新了计划 · 跑测试   3/5」: the plan being written opens by itself; open, its entries (RetainNote's Plan card). */
export const PlanRow = memo(function PlanRow({ step, writing }: { step: ActivityStep; writing: boolean }) {
	const item = step.item as Extract<ConversationItem, { kind: 'plan' }>;
	const [open, setOpen] = useDisclosure(step.key, { defaultOpen: writing });
	if (!item.entries.length) return null;
	const done = item.entries.filter((entry) => entry.status === 'completed').length;
	const current = item.entries.find((entry) => entry.status === 'in_progress') ?? item.entries.find((entry) => entry.status !== 'completed');
	const status: StepStatus = writing ? 'running' : 'succeeded';
	return (
		<ActivityRow
			stepKey={step.key}
			status={status}
			attributes={{ 'data-kind': 'plan' }}
			marker={<RailIcon icon={PLAN_ICON} glyph={runningGlyph('plan', status)} status={status} label={`${kindText('plan')}, ${statusText(status)}`} />}
			expandable
			expanded={open}
			onExpandedChange={setOpen}
			title={current?.content}
			trailing={`${done}/${item.entries.length}`}
			detail={() => <Plan item={item} />}
		>
			<span className="activity-label">
				<span className="activity-verb">{t('更新了计划')}</span>
				{current ? (
					<span className="activity-words" dir="auto">
						{current.content}
					</span>
				) : null}
			</span>
		</ActivityRow>
	);
});

/** Subagents a tool call runs, hosted on the rail as the card they are (RetainNote's Subagents). */
export function SubagentsRow({ step }: { step: ToolStep }) {
	return (
		<HostedRow stepKey={step.key} icon={toolIcon(step.tool)} status={step.tool.status} kindLabel={kindText('subagents')} kind="subagents" glyphKind="subagents">
			<Subagents item={step.item} />
		</HostedRow>
	);
}

/** Within the conversation's folder, else the notes' (said again once where the notes are is known). */
export function useRelative(): (path: string) => string {
	const { conversation } = useItems();
	const { roots } = useStore(fileRoots);
	return useMemo(() => (path: string) => relativeTo(conversation, path), [conversation, roots]);
}
