import type { AsideRecord, ConversationGoal, ConversationItem, ConversationRecord, DelegatedFrom, ForkOrigin } from '@blog/agent-protocol/conversation.ts';

type ConversationRecordInput = Omit<ConversationRecord, 'named' | 'aiTitled' | 'asides' | 'goal' | 'forkOrigin' | 'delegatedFrom' | 'groupChat' | 'restarts' | 'imported' | 'queuedPrompts'> & {
	named?: boolean;
	aiTitled?: boolean;
	asides?: AsideRecord[];
	goal?: ConversationGoal | null;
	forkOrigin?: ForkOrigin;
	delegatedFrom?: DelegatedFrom;
	groupChat?: ConversationRecord['groupChat'];
	restarts?: number[];
	imported?: ConversationRecord['imported'];
	queuedPrompts?: ConversationRecord['queuedPrompts'];
};

/** Applies the canonical omission rules for records written by the panel and session importer. */
export function persistentConversationRecord(input: ConversationRecordInput): ConversationRecord {
	const { named, aiTitled, asides, goal, forkOrigin, delegatedFrom, groupChat, restarts, imported, queuedPrompts, ...record } = input;
	return {
		...record,
		...(named ? { named: true } : aiTitled ? { aiTitled: true } : {}),
		...(asides?.length ? { asides } : {}),
		...(goal ? { goal } : {}),
		...(forkOrigin ? { forkOrigin } : {}),
		...(delegatedFrom ? { delegatedFrom } : {}),
		...(groupChat ? { groupChat } : {}),
		...(restarts?.length ? { restarts } : {}),
		...(imported ? { imported } : {}),
		...(queuedPrompts?.length ? { queuedPrompts } : {}),
	};
}
