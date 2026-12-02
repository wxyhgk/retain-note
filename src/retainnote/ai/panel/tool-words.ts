import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;

/**
 * The command a tool call runs, if it runs one; a leading `cd <its folder> &&` left out (the folder is the
 * conversation's), as vibex shows it: what is said is what was run.
 */
export function commandOf(item: ToolItem): string | null {
	const input = item.rawInput as { command?: unknown } | null;
	if (item.toolKind !== 'execute') return null;
	const command = typeof input?.command === 'string' ? input.command : Array.isArray(input?.command) ? input.command.join(' ') : item.title || null;
	return command && command.replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*/u, '');
}

/** How long a command took, when it took a while (2 seconds or more): beside it, as vibex says it; the short ones not. */
export function tookOf(item: ToolItem): number | null {
	if (item.toolKind !== 'execute' || !item.startedAt || !item.endedAt) return null;
	const took = item.endedAt - item.startedAt;
	return took >= 2000 ? took : null;
}

/** How pi says a command's end, on the last line of what it printed (pi-coding-agent's bash tool). */
const PI_EXIT = /(?:^|\n)Command exited with code (\d+)\s*$/u;

/**
 * What a command it ran exited with, if it said: Codex beside the call (its terminal's exit, or the call's raw output),
 * pi on the last line of what the command printed. Null when not said (not a command, still running, never ran).
 */
export function exitOf(item: ToolItem): number | null {
	if (typeof item.exitCode === 'number') return item.exitCode;
	const raw = (item as { rawOutput?: { exit_code?: unknown } | null }).rawOutput?.exit_code;
	if (typeof raw === 'number') return raw;
	const said = item.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' ? [content.content.text] : [])).join('\n');
	const code = PI_EXIT.exec(said)?.[1];
	return code === undefined ? null : Number(code);
}

/**
 * Failed only in that the command ran and exited other than 0 (grep finding nothing, `which` not finding a program, the
 * last of several commands): what it printed is there for the agent to read, and it goes on; not a failure of the call.
 * 126 and 127 (could not run it, no such command) and past 128 (killed by a signal) are failures still.
 */
export function exitedOnly(item: ToolItem): boolean {
	const code = exitOf(item);
	return item.status === 'failed' && code !== null && code > 0 && code < 126;
}

/** What is said of its exit beside a call that only exited other than 0: a search that found nothing (grep's 1) as that. */
export function exitWords(item: ToolItem, code: number): string {
	return item.toolKind === 'search' && code === 1 ? t('没找到') : t('退出码 {code}', { code });
}

/** How long, as a person says it: 42 秒, 3 分 05 秒 (under a second: 1 秒). */
export function lasted(ms: number): string {
	const seconds = Math.max(1, Math.round(ms / 1000));
	return seconds < 60 ? t('{seconds} 秒', { seconds }) : t('{minutes} 分 {seconds} 秒', { minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, '0') });
}

/** How long a step took (any kind), when it took a second or more: beside it. Going on: how long so far, from `now`. */
export function stepTook(item: { startedAt?: number; endedAt?: number; status?: string }, now = Date.now()): number | null {
	if (!item.startedAt) return null;
	const took = (item.endedAt ?? (item.status === 'in_progress' ? now : item.startedAt)) - item.startedAt;
	return took >= 1000 ? took : null;
}

/** How long a thought took, when that was kept (since 2026-11-30). */
export function thoughtTook(item: { startedAt?: number; endedAt?: number }): number | null {
	return item.startedAt && item.endedAt ? Math.max(0, item.endedAt - item.startedAt) : null;
}

/**
 * A tool call's name, as a slot knows its steps by (`ai.step:<tool>`, slots/Slot.tsx): an MCP tool's own name
 * (`mcp__retainnote__mods_write` → `mods_write`), else the first word of its title (`Read src/a.ts` → `Read`).
 */
export function toolNameOf(item: { title: string }): string {
	const title = item.title.trim();
	if (title.includes('__')) return title.split('__').at(-1)!.split(/\s/u)[0]!;
	const word = title.split(/\s/u)[0]?.replace(/:$/u, '') ?? '';
	return word || 'tool';
}
