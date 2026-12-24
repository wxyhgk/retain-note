import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { AgentSession } from './agent-session.mjs';
import { progressOf } from './progress.mjs';
import { spokenTo, titledBy } from './session-record.mjs';

type SummaryDetails = Pick<Conversation, 'title' | 'configOptions' | 'service' | 'serviceId' | 'canSteer' | 'seesPictures' | 'shellSandbox'>;

export function liveConversationSummary(session: AgentSession, details: SummaryDetails): Conversation {
	const { id, agent, slug, cwd, state, error, created, updated, modes, commands, usage, pageThrough, goal, forkOrigin, delegatedFrom, groupChat } = session;
	return {
		id, agent, slug, cwd, state, error, created, updated, modes, commands, usage, pageThrough, goal,
		...details,
		historyVersion: session.historyVersion,
		...(session.pendingModel ? { pendingModel: session.pendingModel } : {}),
		...(session.modelSwitchFailed ? { modelSwitchFailed: true } : {}),
		...(session.contextOverflow ? { contextOverflow: session.contextOverflow } : {}),
		shellSandbox: session.shellSandbox,
		...titledBy(session),
		...(forkOrigin ? { forkOrigin } : {}),
		...(delegatedFrom ? { delegatedFrom } : {}),
	...(groupChat ? { groupChat } : {}),
		onPage: session.madePage || spokenTo(session),
		...(session.queuedPrompts.length ? { queuedPrompts: session.queuedPrompts.map(({ id, text, createdAt, delivery }) => ({ id, text, createdAt, delivery })) } : {}),
		...progressOf(session.items, { running: state === 'running' }),
	};
}
