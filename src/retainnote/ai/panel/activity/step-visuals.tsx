import { ArrowRightLeft, Bot, Brain, Forward, FilePlus, FileText, FileX, Globe, Layers, ListChecks, Pencil, ShieldCheck, ShieldX, SquareTerminal, TextSearch, Wrench, type LucideIcon } from '../../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Approval, ExitMeaning, StepKind, StepStatus, ToolDescriptor } from './model';

/**
 * What a step's row shows of what kind it is and how it went: one glyph per kind of step (never swapped for one of its
 * status), the words for its status, and the figure at the end of its row: what failed in red (the exit's meaning when
 * it names one, the code on hover), 已拒绝, 已中断, 等你处理 in amber, an edit's +N in green and −M in red, how a
 * leave was answered.
 *
 * After codeg's src/components/message/activity/step-visuals.tsx (`toolIcon`, `StatusFigure`, `ToolFigure`,
 * `DiffFigure`, `useStatusText`) and approval-chip.tsx (`ApprovalChip`), Apache-2.0; THIRD_PARTY_NOTICES.md. The glyphs
 * OpenChamber's (message/parts/toolPresentation.tsx getToolIconName, its Remix icons as lucide's nearest).
 */

export function toolIcon(tool: ToolDescriptor): LucideIcon {
	switch (tool.kind) {
		case 'read':
			return FileText;
		case 'search':
			return TextSearch;
		case 'fetch':
		case 'web-search':
			return Globe;
		case 'command':
			return SquareTerminal;
		case 'edit':
			return tool.diff?.made ? FilePlus : tool.diff?.deleted ? FileX : Pencil;
		case 'delete':
			return FileX;
		case 'move':
			return ArrowRightLeft;
		case 'think':
			return Brain;
		case 'mode':
			return ArrowRightLeft;
		case 'subagents':
			return Bot;
		case 'delegate':
			return DELEGATE_ICON;
		case 'generic':
			return Wrench;
	}
}

export const THOUGHT_ICON = Brain;
export const PLAN_ICON = ListChecks;
/** A run of steps folded into one row (reads, commands). */
export const GROUP_ICON = Layers;
/** A task given to another AI (交给 Codex：…), and a run of them. */
export const DELEGATE_ICON = Forward;

const STATUS_WORDS: Record<StepStatus, string> = { succeeded: t('完成'), running: t('运行中'), pending: t('准备中'), awaiting: t('等你处理'), failed: t('失败'), rejected: t('已拒绝'), cancelled: t('已中断') };

/** A step's status in words (for its ring's label). */
export function statusText(status: StepStatus, exit?: number | null): string {
	if (status === 'failed' && exit != null) return t('失败，退出码 {code}', { code: exit });
	return STATUS_WORDS[status];
}

/** What a step's kind is called (its ring's label). */
export function kindText(kind: StepKind | 'thought' | 'plan' | 'explore' | 'other'): string {
	switch (kind) {
		case 'thought':
			return t('思考');
		case 'explore':
			return t('查看');
		case 'read':
			return t('读取文件');
		case 'search':
			return t('搜索');
		case 'fetch':
		case 'web-search':
			return t('联网查询');
		case 'command':
			return t('命令');
		case 'edit':
		case 'delete':
		case 'move':
			return t('编辑文件');
		case 'subagents':
			return t('子代理');
		case 'delegate':
			return t('交给别的 AI');
		case 'plan':
			return t('计划');
		case 'generic':
		case 'think':
		case 'mode':
			return t('工具调用');
		default:
			return t('步骤');
	}
}

const EXIT_WORDS: Record<ExitMeaning, string> = { noMatch: t('无匹配'), commandNotFound: t('命令不存在'), notExecutable: t('无法执行'), timedOut: t('超时') };

/**
 * The end figure for a step that did not simply finish: its failure (the exit's meaning, the code on hover), 已拒绝,
 * 已中断, 等你处理. Going on: 运行中, only under reduced motion (where its ring stops turning).
 */
export function StatusFigure({ status, exit, meaning }: { status: StepStatus; exit?: number | null; meaning?: ExitMeaning | null }) {
	switch (status) {
		case 'failed': {
			const code = exit != null ? `exit ${exit}` : null;
			const word = meaning ? EXIT_WORDS[meaning] : null;
			return (
				<span className="activity-tone-danger" title={word && code ? code : undefined}>
					{word ?? code ?? t('失败')}
				</span>
			);
		}
		case 'rejected':
			return <span>{t('已拒绝')}</span>;
		case 'cancelled':
			return <span>{t('已中断')}</span>;
		case 'awaiting':
			return <span className="activity-tone-warning">{t('等你处理')}</span>;
		case 'running':
		case 'pending':
			return <span className="activity-reduced-only">{t('运行中')}</span>;
		case 'succeeded':
			return null;
	}
}

export function DiffFigure({ additions, deletions }: { additions: number; deletions: number }) {
	return (
		<span className="activity-diff-figure" aria-label={t('加了 {added} 行，删了 {removed} 行', { added: additions, removed: deletions })}>
			{additions > 0 ? <span className="activity-tone-success">{`+${additions}`}</span> : null}
			{deletions > 0 ? <span className="activity-tone-danger">{`−${deletions}`}</span> : null}
		</span>
	);
}

/**
 * A tool row's end figure: a failure's word outranks the rest; a command whose exit answered it says the answer (无匹配)
 * or its code, in gray; an edit its +N −M.
 */
export function ToolFigure({ tool }: { tool: ToolDescriptor }) {
	if (tool.status !== 'succeeded') return <StatusFigure status={tool.status} exit={tool.exit} meaning={tool.exitMeaning} />;
	if (tool.exit !== null) return <span title={`exit ${tool.exit}`}>{tool.exitMeaning ? EXIT_WORDS[tool.exitMeaning] : `exit ${tool.exit}`}</span>;
	if (tool.diff && (tool.diff.additions || tool.diff.deletions)) return <DiffFigure additions={tool.diff.additions} deletions={tool.diff.deletions} />;
	return null;
}

const APPROVAL_WORDS: Record<Approval['decision'], string> = { allowOnce: t('已批准一次'), allowAlways: t('总是允许'), rejected: t('已拒绝') };

/** Whether a row shows its chip: one declined whose end already says 已拒绝 would say it twice. */
export const showsApproval = (approval: Approval | null, status: StepStatus): approval is Approval => Boolean(approval) && !(approval!.decision === 'rejected' && status === 'rejected');

/** 🛡 已批准一次: how the author answered the call's leave; its tip, the option as the agent worded it. */
export function ApprovalChip({ approval }: { approval: Approval }) {
	const rejected = approval.decision === 'rejected';
	const Icon = rejected ? ShieldX : ShieldCheck;
	return (
		<span className="activity-approval" data-decision={approval.decision} title={approval.optionName || undefined}>
			<Icon aria-hidden="true" />
			{APPROVAL_WORDS[approval.decision]}
		</span>
	);
}

/** The icon of a kind of tool call as ACP names it (a subagent's steps, which come as kind and title only). */
export function iconOfAcpKind(kind: string): LucideIcon {
	return ({ read: FileText, edit: Pencil, delete: FileX, move: ArrowRightLeft, execute: SquareTerminal, search: TextSearch, fetch: Globe, think: Brain, switch_mode: ArrowRightLeft } as Record<string, LucideIcon>)[kind] ?? Wrench;
}
