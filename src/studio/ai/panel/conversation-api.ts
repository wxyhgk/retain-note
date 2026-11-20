import {
	againConversation,
	answerConversation,
	answerQuestion,
	closeConversation,
	conversationChange,
	deleteConversation,
	followConversation,
	forkConversation,
	keepConversationFile,
	keepConversationPicture,
	listConversations,
	pageConversation,
	panelModels,
	piModels,
	rewindConversation,
	setConversationOption,
	startConversation,
	stopConversation,
	switchConversation,
	tellConversation,
	undoConversationChanges,
} from '../../api/conversations.ts';

/**
 * What the AI panel asks of the server (api/conversations.ts): its conversations, what is said in them, the services
 * and models it offers. createPanelState takes it (ai-panel.ts gives the server's), so that a test can give a stand-in.
 */
export type ConversationApi = {
	againConversation: typeof againConversation;
	answerConversation: typeof answerConversation;
	answerQuestion: typeof answerQuestion;
	closeConversation: typeof closeConversation;
	conversationChange: typeof conversationChange;
	deleteConversation: typeof deleteConversation;
	followConversation: typeof followConversation;
	forkConversation: typeof forkConversation;
	keepConversationFile: typeof keepConversationFile;
	keepConversationPicture: typeof keepConversationPicture;
	listConversations: typeof listConversations;
	pageConversation: typeof pageConversation;
	panelModels: typeof panelModels;
	piModels: typeof piModels;
	rewindConversation: typeof rewindConversation;
	setConversationOption: typeof setConversationOption;
	startConversation: typeof startConversation;
	stopConversation: typeof stopConversation;
	switchConversation: typeof switchConversation;
	tellConversation: typeof tellConversation;
	undoConversationChanges: typeof undoConversationChanges;
};

/** The server's, as the Studio uses it. */
export const serverConversations: ConversationApi = {
	againConversation,
	answerConversation,
	answerQuestion,
	closeConversation,
	conversationChange,
	deleteConversation,
	followConversation,
	forkConversation,
	keepConversationFile,
	keepConversationPicture,
	listConversations,
	pageConversation,
	panelModels,
	piModels,
	rewindConversation,
	setConversationOption,
	startConversation,
	stopConversation,
	switchConversation,
	tellConversation,
	undoConversationChanges,
};
