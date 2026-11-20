import type { AsideRecord, Conversation, ConversationEvent, ConversationItem } from '@blog/agent-protocol/conversation.ts';

/** What the AI panel shows of the conversation it follows. */
export type Followed = { conversation: Conversation | null; items: ConversationItem[]; asides: AsideRecord[] };

/**
 * What an event of the conversation followed changes of what the panel shows (panel-state.ts `receive`): all of it at
 * once (`all`), an item new or changed (`item`, after `after` when given), items taken out with the 问问 asked of them
 * (`gone`), a 问问 kept (`aside`), the conversation's state (`session`). Null for those that change none of it here
 * (`append`: words streaming in, gathered by the frame; `lost`).
 */
export function followedAfter(now: Followed, event: ConversationEvent): Partial<Followed> | null {
	switch (event.type) {
		case 'all':
			return { conversation: event.session, items: [...event.items], asides: event.asides ?? [] };
		case 'aside': {
			const at = now.asides.findIndex((entry) => entry.id === event.aside.id);
			return { asides: at >= 0 ? now.asides.map((entry, index) => (index === at ? event.aside : entry)) : [...now.asides, event.aside] };
		}
		case 'item': {
			const { items } = now;
			const at = items.findIndex((entry) => entry.id === event.item.id);
			const after = event.after ? items.findIndex((entry) => entry.id === event.after) : -1;
			if (at >= 0) return { items: items.map((entry, index) => (index === at ? event.item : entry)) };
			if (after >= 0) return { items: [...items.slice(0, after + 1), event.item, ...items.slice(after + 1)] };
			return { items: [...items, event.item] };
		}
		case 'gone': {
			const gone = new Set(event.ids);
			return { items: now.items.filter((item) => !gone.has(item.id)), asides: now.asides.filter((aside) => !gone.has(aside.item)) };
		}
		case 'session':
			return { conversation: event.session };
		default:
			return null;
	}
}
