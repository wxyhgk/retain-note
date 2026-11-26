import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

import type { ToolItem } from './item-base';
import { oneLine, thoughtLine, toolDetail } from './live-title.ts';
import { commandOf } from './tool-words.ts';

/**
 * What a stretch of work is named by, as its row says it: done, by its most telling work first (files changed, then
 * commands run, counted and never quoted, then other calls, then what it read, searched and looked up), its plan last,
 * 思考 only when it did nothing else; going on, what it is doing (正在思考 · what the thought is about, 正在运行 a command).
 *
 * The order after opencode (MIT, Copyright (c) 2025 opencode): packages/session-ui/src/timeline-next/tools/activity-label.ts.
 * See THIRD_PARTY_NOTICES.md.
 */

/** What each kind of tool call did, counted. */
const TOOL_DONE: Record<string, (count: number) => string> = {
	read: (count) => t('读了 {count} 个文件', { count }),
	execute: (count) => t('运行了 {count} 个命令', { count }),
	search: (count) => t('搜索 {count} 次', { count }),
	fetch: (count) => t('查了 {count} 个网页', { count }),
	delete: (count) => t('删了 {count} 个文件', { count }),
	move: (count) => t('移动 {count} 个文件', { count }),
};
/** What a tool call going on is doing. */
const TOOL_DOING: Record<string, (what: string) => string> = {
	read: (what) => t('正在读 {what}', { what }),
	edit: (what) => t('正在改 {what}', { what }),
	execute: (what) => t('正在运行 {what}', { what }),
	search: (what) => t('正在搜索 {what}', { what }),
	fetch: (what) => t('正在查 {what}', { what }),
	delete: (what) => t('正在删除 {what}', { what }),
	move: (what) => t('正在移动 {what}', { what }),
};

/** Which comes first in a stretch's name: changing files, then running commands, then other calls, then looking. */
const KIND_ORDER = ['edit', 'delete', 'move', 'execute', 'other', 'read', 'search', 'fetch'];
const orderOf = (kind: string) => {
	const at = KIND_ORDER.indexOf(kind);
	return at === -1 ? KIND_ORDER.indexOf('other') : at;
};

/** The files a stretch changed, by name. */
function editedFiles(edits: ToolItem[], relative: (path: string) => string): string[] {
	return [...new Set(edits.flatMap((tool) => [...tool.locations.map((location) => location.path), ...tool.content.flatMap((content) => (content.type === 'diff' ? [content.path] : []))]).map((path) => relative(path).split('/').pop()!))];
}

/** A stretch done, named: 改了 index.md · 运行了 2 个命令 · 读了 3 个文件 · 计划 2/2. */
export function doneLabel(run: ConversationItem[], relative: (path: string) => string = (path) => path): string {
	const tools = run.filter((item): item is ToolItem => item.kind === 'tool');
	const byKind = new Map<string, ToolItem[]>();
	for (const tool of tools) byKind.set(tool.toolKind, [...(byKind.get(tool.toolKind) ?? []), tool]);
	// In the order of what tells most; of a weight, in the order they came.
	const kinds = [...byKind.keys()].sort((one, other) => orderOf(one) - orderOf(other));
	const parts = kinds.map((kind) => {
		const those = byKind.get(kind)!;
		if (kind !== 'edit') return (TOOL_DONE[kind] ?? ((count: number) => t('{count} 个其他操作', { count })))(those.length);
		const files = editedFiles(those, relative);
		const named = files.slice(0, 2).join('、');
		return files.length > 2 ? t('改了 {files} 等 {count} 个文件', { files: named, count: files.length }) : files.length ? t('改了 {files}', { files: named }) : t('改了 {count} 处', { count: those.length });
	});
	const plan = run.find((item): item is Extract<ConversationItem, { kind: 'plan' }> => item.kind === 'plan');
	if (plan) parts.push(t('计划 {done}/{total}', { done: plan.entries.filter((entry) => entry.status === 'completed').length, total: plan.entries.length }));
	if (!tools.length && !plan && run.some((item) => item.kind === 'thought')) parts.push(t('思考'));
	return parts.join(' · ') || t('过程');
}

/** A stretch going on, what it is doing now (its last step): 正在思考 · 先读配置, 正在运行 npm test. */
export function goingLabel(last: ConversationItem, relative: (path: string) => string = (path) => path): string {
	if (last.kind === 'tool') {
		// The first of its arguments that says what it does (a description before the command it is of); a command as it
		// is run (its words joined by spaces, its `cd` left out).
		const detail = toolDetail(last.rawInput, relative);
		const command = commandOf(last);
		const what = detail && detail.key !== 'command' && detail.key !== 'cmd' ? detail.text : command ? oneLine(command) : (detail?.text ?? oneLine(last.title ?? ''));
		return (TOOL_DOING[last.toolKind] ?? ((said: string) => t('正在做 {what}', { what: said })))(what || '…');
	}
	if (last.kind === 'plan') return t('正在定计划…');
	const about = last.kind === 'thought' ? thoughtLine(last.text, true) : '';
	return about ? t('正在思考 · {about}', { about }) : t('正在思考…');
}
