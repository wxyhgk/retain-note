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
