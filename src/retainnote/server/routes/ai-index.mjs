import { agentDelegationRoutes } from './agent-delegation.mjs';
import { aiSettingRoutes } from './ai-settings.mjs';
import { answerFoldRoutes } from './answer-folds.mjs';
import { assistantRoutes } from './assistant.mjs';
import { automationRoutes } from './automations.mjs';
import { chatFileRoutes } from './chat-files.mjs';
import { chatModelSetupRoutes } from './chat-model-setup.mjs';
import { chatTidyRoutes } from './chat-tidy.mjs';
import { cheapModelRoutes } from './cheap-model.mjs';
import { conversationRoutes } from './conversations.mjs';
import { digestRoutes } from './digest.mjs';
import { libraryRoutes } from './library.mjs';
import { memoryRoutes } from './memory.mjs';
import { noteToolRoutes } from './note-tools.mjs';
import { notifyRoutes } from './notify.mjs';
import { qqRoutes } from './qq.mjs';
import { reachRoutes } from './reach.mjs';
import { telegramRoutes } from './telegram.mjs';
import { welcomeRoutes } from './welcome.mjs';

export { AI_PREFIXES } from '../core/ai-prefixes.mjs';

/**
 * The AI side's routes (routes/index.mjs puts them with the main side's).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {import('./index.mjs').RetainNote} retainnote
 */
export function aiSideRoutes(api, retainnote) {
	const { inline } = conversationRoutes(api, retainnote);
	agentDelegationRoutes(api, retainnote);
	chatModelSetupRoutes(api, retainnote);
	noteToolRoutes(api, retainnote);
	chatFileRoutes(api, retainnote);
	welcomeRoutes(api, retainnote, inline);
	cheapModelRoutes(api, retainnote, inline);
	memoryRoutes(api, retainnote);
	libraryRoutes(api, retainnote);
	chatTidyRoutes(api, retainnote);
	digestRoutes(api, retainnote);
	answerFoldRoutes(api, retainnote);
	notifyRoutes(api, retainnote);
	assistantRoutes(api, retainnote);
	qqRoutes(api, retainnote);
	telegramRoutes(api, retainnote);
	reachRoutes(api, retainnote);
	automationRoutes(api, retainnote);
	aiSettingRoutes(api, retainnote);
}
