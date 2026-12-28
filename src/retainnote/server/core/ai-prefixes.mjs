/**
 * The first part of each address the AI side answers (under /api/retainnote): the AI panel's conversations and all
 * around them, the notices (消息, QQ, Telegram, the 助手, briefs), 设置 › AI. None is the main side's, so that once the AI
 * has a process of its own the main side passes on whatever starts so, as it is (docs/plans/agent-process.md).
 * ai-index.test.mjs keeps the two apart. Apart from ai-index.mjs, so the main side knows them without loading the AI's routes.
 */
export const AI_PREFIXES = Object.freeze([
	'agent-delegation', 'agents', 'ai', 'ai-services', 'asides', 'assistant', 'automations', 'brief', 'chat-files',
	'chat-model-setup', 'chat-tidy', 'cheap-model', 'conversations', 'deepseek-account', 'found', 'group-chats', 'inline',
	'library', 'memory', 'memory-suggest', 'note-tools', 'notices', 'notify', 'opencode', 'panel-models', 'presence', 'qq', 'telegram',
	'trial', 'welcome',
]);
