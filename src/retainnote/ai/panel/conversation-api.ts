import {
	againConversation,
	answerConversation,
	answerMemory,
	answerQuestion,
	approveDelegation,
	cancelDelegation,
	closeConversation,
	conversationChange,
	conversationItem,
	conversationSummary,
	delegateTo,
	reviewTeam,
	retryDelegation,
	deleteConversation,
	followConversation,
	forkConversation,
	keepConversationFile,
	keepConversationPicture,
	listConversations,
	pageConversation,
	servicesFor,
	rewindConversation,
	setConversationGoal,
	setConversationOption,
	startConversation,
	startGroupChat,
	stopConversation,
	switchConversation,
	tellConversation,
	tellGroupChat,
	undoConversationChanges,
	undoRemembered,
} from '../../api/conversations.ts';
import { listArticles } from '../../api/articles.ts';

/**
 * What the AI panel asks of the server (api/conversations.ts): its conversations, what is said in them, the services
 * and models it offers; the pages as they are now (整理成笔记 finds the one made). createPanelState takes it (ai-panel.ts gives the server's), so that a test can give a stand-in.
 */
export type ConversationApi = {
	againConversation: typeof againConversation;
	answerConversation: typeof answerConversation;
	answerMemory: typeof answerMemory;
	answerQuestion: typeof answerQuestion;
	approveDelegation: typeof approveDelegation;
	cancelDelegation: typeof cancelDelegation;
	closeConversation: typeof closeConversation;
	/** Codex's services (the model menu lists their models); left out by a stand-in that has none. */
	conversationChange: typeof conversationChange;
	conversationItem: typeof conversationItem;
	conversationSummary: typeof conversationSummary;
	delegateTo: typeof delegateTo;
	reviewTeam: typeof reviewTeam;
	retryDelegation: typeof retryDelegation;
	deleteConversation: typeof deleteConversation;
	followConversation: typeof followConversation;
	forkConversation: typeof forkConversation;
	keepConversationFile: typeof keepConversationFile;
	keepConversationPicture: typeof keepConversationPicture;
	listArticles: typeof listArticles;
	listConversations: typeof listConversations;
	pageConversation: typeof pageConversation;
	servicesFor: typeof servicesFor;
	rewindConversation: typeof rewindConversation;
	setConversationGoal: typeof setConversationGoal;
	setConversationOption: typeof setConversationOption;
	startConversation: typeof startConversation;
	startGroupChat: typeof startGroupChat;
	stopConversation: typeof stopConversation;
	switchConversation: typeof switchConversation;
	tellConversation: typeof tellConversation;
	tellGroupChat: typeof tellGroupChat;
	undoConversationChanges: typeof undoConversationChanges;
	undoRemembered: typeof undoRemembered;
};

/** The server's, as the RetainNote uses it. */
export const serverConversations: ConversationApi = {
	againConversation,
	answerConversation,
	answerMemory,
	answerQuestion,
	approveDelegation,
	cancelDelegation,
	closeConversation,
	conversationChange,
	conversationItem,
	conversationSummary,
	delegateTo,
	reviewTeam,
	retryDelegation,
	deleteConversation,
	followConversation,
	forkConversation,
	keepConversationFile,
	keepConversationPicture,
	listArticles,
	listConversations,
	pageConversation,
	servicesFor,
	rewindConversation,
	setConversationGoal,
	setConversationOption,
	startConversation,
	startGroupChat,
	stopConversation,
	switchConversation,
	tellConversation,
	tellGroupChat,
	undoConversationChanges,
	undoRemembered,
};
