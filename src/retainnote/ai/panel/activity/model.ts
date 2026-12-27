/**
 * What a turn's work is, as its timeline draws it (ActivityTimeline.tsx): each step's status, what kind of step it is
 * and what it acted on, the steps folded into rows (a run of reads and searches as one 「查看」 row, a run of
 * commands as one 「运行了 N 条命令」 row), and what the turn did in all (steps, failures and whether a later step
 * redid them, interruptions). Pure.
 *
 * After codeg's src/lib/activity (Apache-2.0; THIRD_PARTY_NOTICES.md): status.ts (its seven statuses), group.ts
 * (`groupActivitySteps`), summarize.ts (`summarizeActivity`, `retrySignature`), thought.ts (`thoughtTitle`,
 * `thoughtBodyWithoutTitle`), exit-meaning.ts and describe-tool-call.ts; made for RetainNote's items (ACP's tool
 * kinds) instead of codeg's parts.
 */
import type { ConversationItem, Delegation } from '@blog/agent-protocol/conversation.ts';

import { oneLine, toolDetail } from '../live-title.ts';
import { commandOf, exitOf } from '../tool-words.ts';
import { lineCounts } from '../tool-output.ts';
import { delegationStepStatus, isDelegationWait } from '../team.ts';

type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;
type PermissionItem = Extract<ConversationItem, { kind: 'permission' }>;

/** One status vocabulary for every step (codeg's, after Zed's): `pending` draws like `running`, `rejected` like `failed`. */
export type StepStatus = 'pending' | 'running' | 'awaiting' | 'succeeded' | 'failed' | 'rejected' | 'cancelled';

export const isLiveStatus = (status: StepStatus): boolean => status === 'pending' || status === 'running';
/** Only what went wrong: a step the author would not allow is their choice, not counted nor drawn as a failure (the author's call, 2026-12-01). */
export const isFailureStatus = (status: StepStatus): boolean => status === 'failed';

/** What kind of step a tool call is: its row's icon and layout, and the run it can join. */
export type StepKind = 'read' | 'search' | 'fetch' | 'web-search' | 'command' | 'edit' | 'delete' | 'move' | 'think' | 'mode' | 'subagents' | 'delegate' | 'generic';

export const EXPLORE_KINDS: ReadonlySet<StepKind> = new Set(['read', 'search', 'fetch', 'web-search']);
export const COMMAND_KINDS: ReadonlySet<StepKind> = new Set(['command']);
export const DELEGATE_KINDS: ReadonlySet<StepKind> = new Set(['delegate']);

/** What an exit other than 0 says (codeg's exit-meaning.ts): an answer (a search that found nothing) or a failure it names. */
export type ExitMeaning = 'noMatch' | 'commandNotFound' | 'notExecutable' | 'timedOut';

/** How the author answered a call's leave (codeg's ToolApproval, as its chip says it). */
export type Approval = { decision: 'allowOnce' | 'allowAlways' | 'rejected'; optionName: string };

/** A tool call as its row draws it (codeg's ToolDescriptor). */
export type ToolDescriptor = {
	kind: StepKind;
	status: StepStatus;
	/** What it acted on: a path, a pattern, an address, the command; `mono`, in the code face; `full`, all of it. */
	target: { text: string; full: string; path?: string; lines?: { from: number; to: number } } | null;
	/** Quieter words after it (where a search looked, a tool's argument). */
	detail: string | null;
	/** A command: its line, and the agent's own words of what it is for. */
	command: { display: string; lines: number; description: string | null } | null;
	/** An edit's lines put in and taken away; whether it made the file anew (one file) or emptied it. */
	diff: { additions: number; deletions: number; made: boolean; deleted: boolean; files: string[] } | null;
	exit: number | null;
	exitMeaning: ExitMeaning | null;
	approval: Approval | null;
};

/**
 * The status of a tool call. Leave asked and not answered yet: `awaiting` (the author's turn). Answered no: `rejected`.
 * A command that ran and only exited other than 0 with an answer in it (grep finding nothing): `succeeded`, the answer
 * said beside it.
 */
export function toolStatus(item: ToolItem, permission?: PermissionItem): StepStatus {
	if (permission && !permission.chosen && (item.status === 'pending' || item.status === 'in_progress')) return 'awaiting';
	const decision = permission ? approvalOf(permission) : null;
	switch (item.status) {
		case 'pending':
			return 'pending';
		case 'in_progress':
			return 'running';
		case 'completed':
			return 'succeeded';
		case 'interrupted':
			return 'cancelled';
		case 'failed': {
			if (decision?.decision === 'rejected') return 'rejected';
			const code = exitOf(item);
			// Ran and exited other than 0, not a failure of the call (126, 127 and past 128 are).
			if (code !== null && code > 0 && code < 126 && code !== 124) return 'succeeded';
			return 'failed';
		}
	}
}

/** How a leave was answered, if it was. */
export function approvalOf(permission: PermissionItem): Approval | null {
	if (!permission.chosen) return null;
	const option = permission.options.find((entry) => entry.optionId === permission.chosen);
	if (!option) return null;
	return { decision: option.kind === 'allow_always' ? 'allowAlways' : option.kind.startsWith('allow') ? 'allowOnce' : 'rejected', optionName: option.name };
}

/** The meaning of a command's exit (codeg's exit-meaning.ts): a search's 1 found nothing; 127, 126, 124 say what failed. */
function exitMeaningOf(kind: StepKind, command: string | null, code: number | null): ExitMeaning | null {
	if (code === null || code === 0) return null;
	if (code === 127) return 'commandNotFound';
	if (code === 126) return 'notExecutable';
	if (code === 124) return 'timedOut';
	if (code === 1 && (kind === 'search' || /^\s*(?:rg|grep|egrep|fgrep|ag|git grep)\b/u.test(command ?? ''))) return 'noMatch';
	return null;
}

const inputOf = (item: ToolItem) => (item.rawInput && typeof item.rawInput === 'object' ? (item.rawInput as Record<string, unknown>) : {});
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');
/** The last word of a title such as Claude Code's `Read src/a.ts`. */
const lastWord = (title: string) => title.trim().split(/\s+/u).at(-1) ?? '';

/** What kind of step a tool call is, by its ACP kind (and a fetch that searches, by its query). */
export function stepKindOf(item: ToolItem): StepKind {
	if (item.subagents) return 'subagents';
	switch (item.toolKind) {
		case 'read':
			return 'read';
		case 'search':
			return 'search';
		case 'fetch':
			return !text(inputOf(item).url) && !text(inputOf(item).uri) && text(inputOf(item).query) && !/https?:\/\//u.test(item.title ?? '') ? 'web-search' : 'fetch';
		case 'execute':
			return 'command';
		case 'edit':
			return 'edit';
		case 'delete':
			return 'delete';
		case 'move':
			return 'move';
		case 'think':
			return 'think';
		case 'switch_mode':
			return 'mode';
		default:
			return 'generic';
	}
}

/** An address shown short: without its scheme, `www.` and a trailing slash (codeg's fetch target). */
export function shortUrl(url: string): string {
	return url.replace(/^[a-z]+:\/\//iu, '').replace(/^www\./u, '').replace(/\/$/u, '');
}

/** A tool call described for its row (codeg's describe-tool-call.ts, for ACP's kinds). */
export function describeTool(item: ToolItem, permission?: PermissionItem, relative: (path: string) => string = (path) => path): ToolDescriptor {
	const kind = stepKindOf(item);
	const input = inputOf(item);
	const title = oneLine(item.title ?? '');
	const status = toolStatus(item, permission);
	const approval = permission ? approvalOf(permission) : null;
	const exit = exitOf(item);
	const base: ToolDescriptor = { kind, status, target: null, detail: null, command: null, diff: null, exit: exit && exit !== 0 ? exit : null, exitMeaning: null, approval };
	const pathOf = (): string | null => {
		const path = item.locations[0]?.path || text(input.file_path) || text(input.path) || text(input.notebook_path) || item.content.flatMap((content) => (content.type === 'diff' ? [content.path] : []))[0];
		if (path) return path;
		const word = lastWord(title);
		return word.includes('/') || word.includes('.') ? word : null;
	};
	switch (kind) {
		case 'command': {
			const command = commandOf(item) ?? title;
			const description = text(input.description) || null;
			return { ...base, target: { text: oneLine(command.split('\n')[0] ?? ''), full: command }, command: { display: command, lines: command.split('\n').length, description }, exitMeaning: exitMeaningOf(kind, command, exit) };
		}
		case 'read': {
			const path = pathOf();
			const shown = path ? relative(path) : title;
			// The lines it read: from where it began (its location's line, else its offset), as many as it asked for.
			const from = item.locations[0]?.line ?? (Number(input.offset) > 0 ? Number(input.offset) : null);
			const count = Number(input.limit) > 0 ? Number(input.limit) : 0;
			const lines = from ? { from, to: count > 1 ? from + count - 1 : from } : null;
			return { ...base, target: shown ? { text: shown, full: path ?? shown, ...(path ? { path } : {}), ...(lines ? { lines } : {}) } : null, detail: lines ? (lines.to > lines.from ? `L${lines.from}–${lines.to}` : `L${lines.from}`) : null };
		}
		case 'search': {
			const pattern = text(input.pattern) || text(input.query) || text(input.regex);
			const where = text(input.path) || text(input.glob) || text(input.include);
			return { ...base, target: pattern ? { text: oneLine(pattern), full: pattern } : title ? { text: title, full: title } : null, detail: where ? relative(where) : null, exitMeaning: exitMeaningOf(kind, null, exit) };
		}
		case 'fetch': {
			const url = text(input.url) || text(input.uri) || (/https?:\/\/\S+/u.exec(item.title ?? '')?.[0] ?? '');
			return { ...base, target: url ? { text: shortUrl(url), full: url } : title ? { text: title, full: title } : null };
		}
		case 'web-search': {
			const query = text(input.query);
			return { ...base, target: { text: oneLine(query), full: query } };
		}
		case 'edit':
		case 'delete':
		case 'move': {
			const diffs = item.content.flatMap((content) => (content.type === 'diff' ? [content] : []));
			const files = [...new Set([...item.locations.map((location) => location.path), ...diffs.map((diff) => diff.path)])];
			const path = files[0] ?? pathOf();
			const counts = diffs.reduce((sum, diff) => {
				const each = lineCounts(diff.oldText ?? '', diff.newText);
				return { additions: sum.additions + each.added, deletions: sum.deletions + each.removed };
			}, { additions: 0, deletions: 0 });
			const made = diffs.length > 0 && diffs.every((diff) => !diff.oldText);
			const deleted = kind === 'delete' || (diffs.length > 0 && diffs.every((diff) => diff.oldText && !diff.newText));
			return { ...base, target: path ? { text: relative(path), full: relative(path), path } : title ? { text: title, full: title } : null, diff: { ...counts, made, deleted, files: files.map(relative) } };
		}
		default: {
			// A tool's name, and the argument that says what it was for (codeg's generic row).
			const detail = toolDetail(item.rawInput, relative)?.text ?? null;
			return { ...base, target: { text: title || item.toolKind, full: item.title ?? '' }, detail: detail && detail !== title ? detail : null };
		}
	}
}

/* ---- Thoughts (codeg's thought.ts) ---- */

const MAX_TITLE_LENGTH = 60;
const BOLD_LINE = /^\s*(?:\*\*|__)(.+?)(?:\*\*|__)\s*:?\s*$/u;
const ATX_HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/u;
const SENTENCE_END = /[.!?。！？](?=\s|$)/u;

const cleanInline = (value: string) =>
	value
		.replace(/`([^`]*)`/gu, '$1')
		.replace(/\*\*|__/gu, '')
		.replace(/\s+/gu, ' ')
		.trim();
const clip = (value: string) => (value.length <= MAX_TITLE_LENGTH ? value : `${value.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`);

function headings(content: string): string[] {
	const found: string[] = [];
	let inFence = false;
	for (const line of content.split('\n')) {
		if (/^\s*(?:```|~~~)/u.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;
		const match = BOLD_LINE.exec(line) ?? ATX_HEADING.exec(line);
		const title = match ? cleanInline(match[1]!) : '';
		if (title) found.push(title);
	}
	return found;
}

function firstSentence(content: string): string | null {
	const line = content
		.split('\n')
		.map((each) => each.trim())
		.find((each) => each.length > 0 && !/^(?:```|~~~)/u.test(each));
	if (!line) return null;
	const plain = cleanInline(line.replace(/^[-*+>]\s+/u, ''));
	if (!plain) return null;
	const end = plain.search(SENTENCE_END);
	return end > 0 ? plain.slice(0, end) : plain;
}

/**
 * A thought in a line, so that folded it still says what it was about (「思考 · 读一下配置」): its heading (while it is
 * written its latest, once done its first), else its first sentence.
 */
export function thoughtTitle(content: string, streaming: boolean): string | null {
	if (!content.trim()) return null;
	const found = headings(content);
	if (found.length) return clip(streaming ? found.at(-1)! : found[0]!);
	const sentence = firstSentence(content);
	return sentence ? clip(sentence) : null;
}

/** The thought with the heading its row already shows taken off its top (the panel does not repeat the row). */
export function thoughtBodyWithoutTitle(content: string, title: string | null): string {
	if (!title) return content;
	const lines = content.split('\n');
	const first = lines.findIndex((line) => line.trim().length > 0);
	if (first < 0) return content;
	const match = BOLD_LINE.exec(lines[first]!) ?? ATX_HEADING.exec(lines[first]!);
	if (match && clip(cleanInline(match[1]!)) === title) return lines.slice(first + 1).join('\n');
	return content;
}

/**
 * A thought as it is shown: a paragraph said again right after itself, said once. Codex writes its thinking as summary
 * parts, each a 「**heading**」 (at times words under it), and may give two parts in a row the same: the row said the
 * heading, then its window and its body said it twice more (2026-12-03, 「Waiting for process logs」 three times). What
 * the agent sent is kept as it was (the conversation's record); only what is shown (and found, chat-find.ts) says it
 * once. Not inside a fence: a block of code may say a line twice on purpose.
 */
export function thoughtShown(content: string): string {
	if (!/\n[ \t]*\n/u.test(content)) return content;
	// Paragraphs, each with the blank lines after it.
	const parts = content.split(/(\n[ \t]*\n+)/u);
	const kept: string[] = [];
	let previous: string | null = null;
	let fenced = false;
	for (let at = 0; at < parts.length; at += 2) {
		const block = parts[at]!;
		const gap = parts[at + 1] ?? '';
		const fences = block.split('\n').filter((line) => /^\s*(?:```|~~~)/u.test(line)).length;
		const plain = !fenced && fences === 0;
		const said = block.trim();
		if (plain && said && said === previous) {
			// Left out, its gap in place of the one before it (the text ends as it did).
			if (kept.length) kept[kept.length - 1] = gap;
			continue;
		}
		kept.push(block, gap);
		if (fences % 2) fenced = !fenced;
		if (said) previous = plain ? said : null;
	}
	return kept.join('');
}

/* ---- Rows (codeg's group.ts) ---- */

export type GroupKind = 'explore' | 'command' | 'delegate';

/**
 * A task given to another AI (delegate_to_agent) as its step shows it: the latest try of it, and how many times it has
 * been tried (2: tried again once).
 */
export type DelegationShown = { record: Delegation; tries: number; first: string };

/**
 * A step of the timeline: an item as it is (a thought, words between the steps, a card), or a tool call with its
 * description; a call that gave a task to another AI, with that task (`delegation`: the step says the task, not the call).
 */
export type ActivityStep = { key: string; item: ConversationItem; tool?: ToolDescriptor; delegation?: DelegationShown };
/** What the timeline draws: a step, or a run of tool calls of a family as one row (two or more). */
export type ActivityItem = { type: 'step'; key: string; step: ActivityStep } | { type: 'group'; key: string; kind: GroupKind; steps: ActivityStep[]; status: StepStatus };

function familyOf(step: ActivityStep): GroupKind | null {
	if (!step.tool) return null;
	if (EXPLORE_KINDS.has(step.tool.kind)) return 'explore';
	if (COMMAND_KINDS.has(step.tool.kind)) return 'command';
	if (DELEGATE_KINDS.has(step.tool.kind)) return 'delegate';
	return null;
}

/** A group's status from its members': anything live wins, then waiting on the author, then a failure, then done. */
export function combineStatuses(statuses: StepStatus[]): StepStatus {
	if (statuses.some((status) => status === 'awaiting')) return 'awaiting';
	if (statuses.some((status) => status === 'running')) return 'running';
	if (statuses.some((status) => status === 'pending')) return 'pending';
	if (statuses.some((status) => status === 'failed')) return 'failed';
	if (statuses.some((status) => status === 'rejected')) return 'rejected';
	if (statuses.length && statuses.every((status) => status === 'cancelled')) return 'cancelled';
	return 'succeeded';
}

/**
 * What a run of commands says at its end: how many failed (red), else 「全部通过」 once every one of them ran and passed
 * and the run is over; nothing while one still runs or waits, or while the run may yet be joined (`current`: the last
 * row of the stretch being written, its foot turning): 「全部通过」 beside a turning ring said two things at once
 * (2026-12-03).
 */
export function commandsVerdict(statuses: StepStatus[], current: boolean): { failed: number } | 'passed' | null {
	const failed = statuses.filter(isFailureStatus).length;
	if (failed) return { failed };
	return !current && statuses.length > 0 && statuses.every((status) => status === 'succeeded') ? 'passed' : null;
}

/**
 * The rows of a run of steps: consecutive explorations (reads, searches, pages) one 「查看」 row, consecutive commands
 * one 「运行了 N 条命令」 row, a run needing two; anything else ends a run, a thought or words between the steps too (the
 * agent's own voice stands as a row of its own). A failed call stays in its run. A group's key is its first member's.
 */
export function groupActivitySteps(steps: ActivityStep[]): ActivityItem[] {
	const items: ActivityItem[] = [];
	type Run = { kind: GroupKind; members: ActivityStep[] };
	let run = null as Run | null;
	const flush = () => {
		if (!run) return;
		if (run.members.length >= 2) items.push({ type: 'group', key: run.members[0]!.key, kind: run.kind, steps: run.members, status: combineStatuses(run.members.map((member) => member.tool!.status)) });
		else for (const member of run.members) items.push({ type: 'step', key: member.key, step: member });
		run = null;
	};
	for (const step of steps) {
		const family = familyOf(step);
		if (family) {
			if (run?.kind === family) {
				run.members.push(step);
				continue;
			}
			flush();
			run = { kind: family, members: [step] };
			continue;
		}
		flush();
		items.push({ type: 'step', key: step.key, step });
	}
	flush();
	return items;
}

/**
 * The tasks given to other AIs a stretch of a timeline shows: by the call that gave each (`byCall`: the call's id, the
 * task shown), and those no call was found for, at the stretch's end (`extra`: the turn's last stretch only).
 */
export type StretchDelegations = { byCall: ReadonlyMap<string, DelegationShown>; extra: readonly DelegationShown[] };

/**
 * A task given to another AI as a step: its call's own (its description, its status the task's: at work while the task
 * is, failed if it failed), or one made for a task no call was found for (its id `delegation:<task>`).
 */
function delegationStep(shown: DelegationShown, item: ToolItem | null): ActivityStep {
	const record = shown.record;
	const made: ToolItem = item ?? { kind: 'tool', id: `delegation:${shown.first}`, title: 'delegate_to_agent', toolKind: 'other', status: 'completed', content: [], locations: [], rawInput: { agentId: record.agentId, task: record.task }, output: '', exitCode: null };
	const tool: ToolDescriptor = { kind: 'delegate', status: delegationStepStatus(record), target: { text: record.task, full: record.task }, detail: null, command: null, diff: null, exit: null, exitMeaning: null, approval: null };
	return { key: made.id, item: made, tool, delegation: shown };
}

/**
 * The steps of a run of items: a tool call described (with the leave it asked, answered: its approval, as its row's
 * chip says it; the answered leave itself is not a step of its own then); a call that gave a task to another AI, that
 * task (`delegations`); other items as they are.
 */
export function activitySteps(items: ConversationItem[], relative: (path: string) => string = (path) => path, delegations?: StretchDelegations): ActivityStep[] {
	const permissions = new Map<string, PermissionItem>();
	for (const item of items) if (item.kind === 'permission' && item.toolCallId) permissions.set(item.toolCallId, item);
	const tools = new Set(items.flatMap((item) => (item.kind === 'tool' ? [item.id] : [])));
	const steps: ActivityStep[] = [];
	for (const item of items) {
		const given = item.kind === 'tool' ? delegations?.byCall.get(item.id) : undefined;
		if (given) steps.push(delegationStep(given, item as ToolItem));
		else if (item.kind === 'tool') steps.push({ key: item.id, item, tool: describeTool(item, permissions.get(item.id), relative) });
		// Answered, the leave is said on its call's row (codeg's ApprovalChip); waiting, it is a row of its own.
		else if (item.kind === 'permission' && item.chosen && item.toolCallId && tools.has(item.toolCallId)) continue;
		else steps.push({ key: item.id, item });
	}
	for (const shown of delegations?.extra ?? []) steps.push(delegationStep(shown, null));
	// Its waits for them (get_delegation_status), beside the tasks' own steps: not rows of their own (each task's step says
	// how it is); one that failed is kept, as a failure is.
	if (!steps.some((step) => step.delegation)) return steps;
	return steps.filter((step) => !(step.item.kind === 'tool' && !step.delegation && isDelegationWait(step.item) && step.tool?.status !== 'failed'));
}

/* ---- What the turn did (codeg's summarize.ts) ---- */

export type ActivitySummary = {
	/** Tool calls (subagents among them). Thoughts, words, plans do not count. */
	steps: number;
	failed: number;
	/** Failures no later step redid. */
	unrecovered: number;
	interrupted: number;
	running: boolean;
	firstUnrecoveredKey: string | null;
	recoveredKeys: ReadonlySet<string>;
	/** What was done, by kind: the line a finished turn folds into (work-words.ts). */
	work: ActivityWork;
};

/** How much of each kind of work: the files and pages each counted once. */
export type ActivityWork = { edited: number; commands: number; read: number; searches: number; pages: number; delegated: number; other: number };

function countWork(steps: ActivityStep[]): ActivityWork {
	const edited = new Set<string>();
	const read = new Set<string>();
	const pages = new Set<string>();
	const work = { commands: 0, searches: 0, delegated: 0, other: 0 };
	for (const { key, tool } of steps) {
		if (!tool || tool.status === 'rejected' || tool.status === 'cancelled') continue;
		switch (tool.kind) {
			case 'edit':
			case 'delete':
			case 'move':
				for (const file of tool.diff?.files.length ? tool.diff.files : [tool.target?.path ?? tool.target?.full ?? key]) edited.add(file);
				break;
			case 'command': work.commands += 1; break;
			case 'read': read.add(tool.target?.path ?? tool.target?.full ?? key); break;
			case 'fetch': pages.add(tool.target?.full ?? key); break;
			case 'search':
			case 'web-search': work.searches += 1; break;
			case 'delegate':
			case 'subagents': work.delegated += 1; break;
			default: work.other += 1;
		}
	}
	return { ...work, edited: edited.size, read: read.size, pages: pages.size };
}

/** What makes a later call the same one tried again (codeg's retrySignature). */
function retrySignature(tool: ToolDescriptor): string | null {
	switch (tool.kind) {
		case 'command':
			return tool.command ? `command:${tool.command.display.replace(/\s+/gu, ' ').trim()}` : null;
		case 'edit':
		case 'delete':
		case 'move':
			return tool.diff?.files.length ? `edit:${[...tool.diff.files].sort().join('\n')}` : null;
		case 'read':
		case 'search':
		case 'fetch':
		case 'web-search':
			return tool.target ? `${tool.kind}:${tool.target.path ?? tool.target.full}` : null;
		case 'generic':
			return tool.target ? `generic:${tool.target.full}:${tool.detail ?? ''}` : null;
		default:
			return null;
	}
}

export function summarizeActivity(steps: ActivityStep[]): ActivitySummary {
	let count = 0;
	let interrupted = 0;
	let running = false;
	const failures: Array<{ key: string; signature: string | null; index: number }> = [];
	const successes = new Map<string, number>();
	steps.forEach((step, index) => {
		if (step.item.kind === 'thought' && !step.item.endedAt && step.item.startedAt) running = true;
		const tool = step.tool;
		if (!tool) return;
		count += 1;
		if (isLiveStatus(tool.status)) running = true;
		if (tool.status === 'cancelled') {
			interrupted += 1;
			return;
		}
		const signature = retrySignature(tool);
		if (isFailureStatus(tool.status)) failures.push({ key: step.key, signature, index });
		else if (tool.status === 'succeeded' && signature) successes.set(signature, index);
	});
	const recoveredKeys = new Set<string>();
	let firstUnrecoveredKey: string | null = null;
	for (const failure of failures) {
		const later = failure.signature !== null ? successes.get(failure.signature) : undefined;
		if (later !== undefined && later > failure.index) recoveredKeys.add(failure.key);
		else firstUnrecoveredKey ??= failure.key;
	}
	return { steps: count, failed: failures.length, unrecovered: failures.length - recoveredKeys.size, interrupted, running, firstUnrecoveredKey, recoveredKeys, work: countWork(steps) };
}

/** The keys to open so the step `key` is in view: its own, and its group's when it is folded into one. */
export function disclosureKeysFor(items: ActivityItem[], key: string): string[] {
	for (const item of items) if (item.type === 'group' && item.steps.some((step) => step.key === key)) return [`group:${item.key}`, key];
	return [key];
}
