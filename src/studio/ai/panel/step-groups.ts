import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';

import type { ToolItem } from './item-base';

/**
 * A stretch's steps as they are shown: a run of two tool calls or more together (a height of its own, scrolled in: the
 * thinking after it a little way down, not pages of reads and searches away), the rest each as it is.
 */
export function stepGroups(run: ConversationItem[]): Array<{ item: ConversationItem } | { tools: ToolItem[] }> {
	const groups: Array<{ item: ConversationItem } | { tools: ToolItem[] }> = [];
	for (const item of run) {
		const last = groups.at(-1);
		if (item.kind !== 'tool') groups.push({ item });
		else if (last && 'tools' in last) last.tools.push(item);
		else if (last && 'item' in last && last.item.kind === 'tool') groups[groups.length - 1] = { tools: [last.item, item] };
		else groups.push({ item });
	}
	return groups;
}
