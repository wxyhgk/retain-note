import type { AsideRecord, ConversationGoal, ConversationItem, ConversationRecord, ForkOrigin } from '@blog/agent-protocol/conversation.ts';

type ConversationRecordInput = Omit<ConversationRecord, 'named' | 'aiTitled' | 'asides' | 'goal' | 'forkOrigin' | 'restarts' | 'imported' | 'queuedPrompts'> & {
	named?: boolean;
	aiTitled?: boolean;
	asides?: AsideRecord[];
	goal?: ConversationGoal | null;
	forkOrigin?: ForkOrigin;
	restarts?: number[];
	imported?: ConversationRecord['imported'];
	queuedPrompts?: ConversationRecord['queuedPrompts'];
};

/** Applies the canonical omission rules for records written by the panel and session importer. */
export function persistentConversationRecord(input: ConversationRecordInput): ConversationRecord {
	const { named, aiTitled, asides, goal, forkOrigin, restarts, imported, queuedPrompts, ...record } = input;
	return {
		...record,
		...(named ? { named: true } : aiTitled ? { aiTitled: true } : {}),
		...(asides?.length ? { asides } : {}),
		...(goal ? { goal } : {}),
		...(forkOrigin ? { forkOrigin } : {}),
		...(restarts?.length ? { restarts } : {}),
		...(imported ? { imported } : {}),
		...(queuedPrompts?.length ? { queuedPrompts } : {}),
	};
}
