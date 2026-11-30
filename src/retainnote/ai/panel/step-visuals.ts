import { ArrowRightLeft, Bot, Brain, FilePen, FilePlus, FileText, FileX, Globe, Lightbulb, ListTodo, Search, SquareTerminal, Wrench, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { oneLine } from './live-title.ts';
import { commandOf } from './tool-words.ts';

/**
 * How a step of the AI's work is shown in its row: an icon for what kind of step it is (never swapped for one of how it
 * went: that is said beside it), and a few words of what it did on, not a sentence: the file's name, the command
 * itself, the pattern searched for, the page looked up. Pure.
 *
 * One glyph per kind of step after codeg's `toolIcon` (src/components/message/activity/step-visuals.tsx); what each row
 * names after Open Vetta's `toolLabel` (apps/desktop/src/renderer/domains/conversation/components/blocks/tool-views/
 * shared/parse-tool.ts: a file by its name, a pattern as /it/). Both Apache-2.0; THIRD_PARTY_NOTICES.md.
 */

type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;

/** The icon of each kind of tool call (ACP's kinds), of a thought, a plan, subagents. */
export const STEP_ICONS: Record<string, LucideIcon> = {
	read: FileText,
	edit: FilePen,
	delete: FileX,
	move: ArrowRightLeft,
	execute: SquareTerminal,
	search: Search,
	fetch: Globe,
	think: Lightbulb,
	switch_mode: ArrowRightLeft,
	other: Wrench,
	thought: Brain,
	plan: ListTodo,
	subagents: Bot,
};

/** The icon of a kind of step (an unknown one: a wrench). */
export const iconOfKind = (kind: string): LucideIcon => STEP_ICONS[kind] ?? Wrench;

/** A file made anew (a change with nothing before it): its icon a new file's. */
const made = (item: ToolItem) => item.content.some((content) => content.type === 'diff' && !content.oldText);

/** The icon of a tool call. */
export function stepIcon(item: ToolItem): LucideIcon {
	if (item.toolKind === 'edit' && made(item) && item.content.every((content) => content.type !== 'diff' || !content.oldText)) return FilePlus;
	return iconOfKind(item.toolKind);
}

/** The last part of a path. */
export const fileName = (path: string): string => path.split(/[\\/]/u).filter(Boolean).at(-1) ?? path;

const inputOf = (item: ToolItem) => (item.rawInput && typeof item.rawInput === 'object' ? (item.rawInput as Record<string, unknown>) : {});
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');

/** The paths a call is about: where it says it was, what it changed, what it was given. */
function pathsOf(item: ToolItem): string[] {
	const input = inputOf(item);
	const given = [text(input.file_path), text(input.path), text(input.notebook_path)].filter(Boolean);
	const changed = item.content.flatMap((content) => (content.type === 'diff' ? [content.path] : []));
	return [...new Set([...item.locations.map((location) => location.path), ...changed, ...given])];
}

/** A title such as `Read src/a.ts` (Claude Code's): its last word, a path. */
const lastWord = (title: string) => title.trim().split(/\s+/u).at(-1) ?? '';

/** An address shown short: its host and path, without the scheme and a trailing slash. */
function shortUrl(url: string): string {
	try {
		const parsed = new URL(url);
		return `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`;
	} catch {
		return url;
	}
}

/** What a row says of a step: its words; beside them, quieter, more of it; whether they are code; all of it (its tip). */
export type StepLabel = { text: string; sub: string; mono: boolean; full: string };

/**
 * A tool call in a few words: a file read or changed by its name (several: the first two, the rest counted), a command
 * as it is run, a search by what it looked for (where, beside it), a page by its address; anything else by its title.
 */
export function stepLabel(item: ToolItem, relative: (path: string) => string = (path) => path): StepLabel {
	const input = inputOf(item);
	const title = oneLine(item.title ?? '');
	const command = commandOf(item);
	if (command) return { text: oneLine(command), sub: '', mono: true, full: command };
	const paths = pathsOf(item);
	switch (item.toolKind) {
		case 'read':
		case 'edit':
		case 'delete':
		case 'move': {
			const named = paths.length ? paths : lastWord(title).includes('/') || lastWord(title).includes('.') ? [lastWord(title)] : [];
			if (!named.length) return { text: title || t('文件'), sub: '', mono: false, full: title };
			const names = [...new Set(named.map(fileName))];
			const line = item.toolKind === 'read' && item.locations[0]?.line ? `:${item.locations[0].line}` : '';
			const shown = names.length > 2 ? t('{names} 等 {count} 个', { names: names.slice(0, 2).join('、'), count: names.length }) : names.join('、');
			return { text: `${shown}${line}`, sub: '', mono: false, full: named.map(relative).join('\n') };
		}
		case 'search': {
			const pattern = text(input.pattern) || text(input.query) || text(input.regex);
			const where = text(input.path) || text(input.glob) || text(input.include);
			if (!pattern) return { text: title || t('搜索'), sub: '', mono: false, full: title };
			return { text: oneLine(pattern), sub: where ? relative(where) : '', mono: true, full: [pattern, where].filter(Boolean).join('  ') };
		}
		case 'fetch': {
			const url = text(input.url) || text(input.uri) || (/https?:\/\/\S+/u.exec(item.title ?? '')?.[0] ?? '');
			const query = text(input.query);
			if (url) return { text: shortUrl(url), sub: '', mono: false, full: url };
			if (query) return { text: oneLine(query), sub: '', mono: false, full: query };
			return { text: title || t('网页'), sub: '', mono: false, full: title };
		}
		default:
			return { text: title || t('工具'), sub: '', mono: false, full: item.title ?? '' };
	}
}

/** Kinds whose steps one after another are one row (读了 5 个文件), and the least of them that are. */
export const GROUPED_KINDS = new Set(['read', 'search', 'fetch']);

/** A run of steps of a kind, in a few words: 读了 5 个文件, 搜索了 3 次, 查了 2 个网页; beside it, what they were on. */
export function groupLabel(kind: string, steps: ToolItem[], relative: (path: string) => string = (path) => path): { text: string; sub: string } {
	const labels = steps.map((step) => stepLabel(step, relative).text.replace(/:\d+$/u, ''));
	const names = [...new Set(labels.filter(Boolean))];
	const sub = names.join('、');
	switch (kind) {
		case 'read':
			return names.length === 1 ? { text: t('读了 {name} {count} 次', { name: names[0]!, count: steps.length }), sub: '' } : { text: t('读了 {count} 个文件', { count: names.length }), sub };
		case 'search':
			return { text: t('搜索了 {count} 次', { count: steps.length }), sub };
		case 'fetch':
			return { text: t('查了 {count} 个网页', { count: steps.length }), sub };
		default:
			return { text: t('{count} 步', { count: steps.length }), sub };
	}
}
