import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

/**
 * A plan the AI asks to be approved (Claude Code's ExitPlanMode: the tool's `rawInput.plan`, Markdown): which version
 * it is in the conversation, the one before it, what changed since, and the options as the author reads them.
 */

// From Kettu: src/renderer/src/features/session/entries/plan-diff.ts (as it is).
export type PlanLine = { kind: 'same'; count: number } | { kind: 'removed'; text: string } | { kind: 'added'; text: string };

/** The plan's lines as they read, without blank ones: no heading marks, emphasis or code ticks, only clutter in a comparison. */
function lines(markdown: string): string[] {
	return markdown
		.split('\n')
		.map((line) =>
			line
				.trim()
				.replace(/^#{1,6}\s+/u, '')
				.replace(/(\*\*|__|`)(.+?)\1/gu, '$2'),
		)
		.filter((line) => line !== '');
}

/**
 * The lines of `next` against `previous`: the removed and added ones in order, each run of unchanged lines folded into
 * a count. A longest common subsequence keeps it least.
 */
export function planDiff(previous: string, next: string): PlanLine[] {
	const a = lines(previous);
	const b = lines(next);
	const width = b.length + 1;
	const table = new Uint32Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
		}
	}
	const out: PlanLine[] = [];
	const same = () => {
		const last = out.at(-1);
		if (last?.kind === 'same') last.count++;
		else out.push({ kind: 'same', count: 1 });
	};
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			same();
			i++;
			j++;
		} else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
			out.push({ kind: 'removed', text: a[i++]! });
		} else {
			out.push({ kind: 'added', text: b[j++]! });
		}
	}
	while (i < a.length) out.push({ kind: 'removed', text: a[i++]! });
	while (j < b.length) out.push({ kind: 'added', text: b[j++]! });
	return out;
}

/** The plan a tool call carries (`rawInput.plan`, as Claude Code's ExitPlanMode gives it), or null. */
export function planOf(tool: ConversationItem | undefined): string | null {
	if (tool?.kind !== 'tool') return null;
	const plan = (tool.rawInput as { plan?: unknown } | null | undefined)?.plan;
	return typeof plan === 'string' && plan.trim() ? plan : null;
}

/**
 * The plan of the tool call `toolCallId` in the conversation: its text, its version (the plans put before it counted),
 * the one just before it (null: the first). Null: that call carries no plan.
 */
export function planHistory(items: readonly ConversationItem[], toolCallId: string | null): { plan: string; version: number; previous: string | null } | null {
	if (!toolCallId) return null;
	let previous: string | null = null;
	let version = 0;
	for (const item of items) {
		const plan = planOf(item);
		if (plan === null) continue;
		version += 1;
		if (item.id === toolCallId) return { plan, version, previous };
		previous = plan;
	}
	return null;
}

type Option = { optionId: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' };

/**
 * An option of a plan's approval as the author reads it: Claude Code's (claude-agent-acp's
 * buildExitPlanModePermissionOptions, English) in RetainNote's words; another agent's, as it says it. `hint`, how it
 * said it, on hover.
 */
export function planOptionWords(option: Option): { label: string; hint: string } {
	const name = option.name.trim();
	const said = (label: string) => ({ label, hint: name });
	if (option.kind.startsWith('reject')) return said(/keep planning/iu.test(name) || !name || /^no$/iu.test(name) ? t('继续计划') : name);
	const cleared = /clear context(?:\s*\((\d+)% used\))?/iu.exec(name);
	const mode = /auto mode/iu.test(name) ? t('自动模式') : /bypass/iu.test(name) ? t('不再问权限') : /auto-accept/iu.test(name) ? t('自动接受修改') : /manually approve/iu.test(name) ? t('修改逐个确认') : null;
	if (cleared) return said(mode ? t('清空上下文后开始做（{mode}）', { mode }) : t('清空上下文后开始做'));
	if (mode) return said(t('开始做（{mode}）', { mode }));
	return said(name || t('开始做'));
}
