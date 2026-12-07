import { RetainNoteApi } from '../api.mjs';
import { controlTreeRoutes } from './control-tree.mjs';
import { capabilityGovernanceRoutes } from './capability-governance.mjs';
import { aiRoutes } from './ai.mjs';
import { assistantRoutes } from './assistant.mjs';
import { articleFileRoutes } from './article-files.mjs';
import { articleRoutes } from './articles.mjs';
import { automationRoutes } from './automations.mjs';
import { bookmarkRoutes } from './bookmarks.mjs';
import { chatFileRoutes } from './chat-files.mjs';
import { chatModelSetupRoutes } from './chat-model-setup.mjs';
import { chatTidyRoutes } from './chat-tidy.mjs';
import { cheapModelRoutes } from './cheap-model.mjs';
import { conversationRoutes } from './conversations.mjs';
import { agentDelegationRoutes } from './agent-delegation.mjs';
import { digestRoutes } from './digest.mjs';
import { answerFoldRoutes } from './answer-folds.mjs';
import { driveRoutes } from './drive.mjs';
import { libraryRoutes } from './library.mjs';
import { memoryRoutes } from './memory.mjs';
import { notifyRoutes } from './notify.mjs';
import { notionRoutes } from './notion.mjs';
import { reachRoutes } from './reach.mjs';
import { pluginRoutes } from './plugins.mjs';
import { prefRoutes } from './prefs.mjs';
import { deviceRoutes } from './devices.mjs';
import { modsRoutes } from './mods.mjs';
import { ruleExtensionRoutes } from './rule-extensions.mjs';
import { qqRoutes } from './qq.mjs';
import { telegramRoutes } from './telegram.mjs';
import { repoRoutes } from './repos.mjs';
import { semanticRoutes } from './semantic.mjs';
import { settingRoutes } from './settings.mjs';
import { appDataRoutes } from './app-data.mjs';
import { appPackageRoutes } from './app-packages.mjs';
import { taskRoutes } from './tasks.mjs';
import { upkeepRoutes } from './upkeep.mjs';
import { webRoutes } from './web.mjs';
import { welcomeRoutes } from './welcome.mjs';

/**
 * What the RetainNote's server is made of, as the routes use it (put together in
 * src/plugins/retainnote-dev.mjs).
 * @typedef {object} RetainNote
 * @property {string | undefined} site the blog's address, so links to its articles written in full count as theirs
 * @property {string} projectRoot the RetainNote's code
 * @property {string} notesRoot the author's notes: blog/, apps/, chats/, templates/, settings (notes-root.mjs)
 * @property {string} blogRoot
 * @property {{ tasks: Promise<unknown>, apps: Promise<unknown>, ruleExtensions: Promise<unknown> }} [startupReady]
 * @property {() => void} onPageStarted the RetainNote's page started (the AI's first snapshot taken a while after)
 * @property {{ blog: boolean, drive: boolean }} testing browser tests' own blog/ and drive: no windows opened
 * @property {(slug: string) => string} articleFolder
 * @property {(slug: string | null, driveRoot: string | null) => Record<string, string>} programEnv
 * @property {import('../articles/article-repository.mjs').ArticleRepository} articles
 * @property {import('../articles/open-page.mjs').OpenPage} [openPage] the page the author has open, as the RetainNote's page says
 * @property {import('../collab/live-articles.mjs').LiveArticles} [liveArticles] 实时协同's shared documents (told the scribe's writes)
 * @property {import('../articles/article-history.mjs').ArticleHistory} history
 * @property {import('../articles/databases.mjs').Databases} [databases] 数据库: the rows' values written one after another per page
 * @property {import('../articles/ai-columns.mjs').AiColumns} [aiColumns] AI 列: a database's column whose cells the cheap model fills
 * @property {import('../articles/templates.mjs').ArticleTemplates} templates page templates (templates/)
 * @property {import('../files/file-repository.mjs').FileRepository} files
 * @property {import('../articles/code-file-previews.mjs').CodeFilePreviews} codeFiles
 * @property {import('../files/file-manager.mjs').ArticleFileManager} manager
 * @property {import('../articles/article-files.mjs').ArticleFiles} articleFiles
 * @property {import('../articles/article-git.mjs').ArticleGit} articleGit
 * @property {import('../articles/article-library.mjs').ArticleLibrary} library
 * @property {import('../articles/blog-watcher.mjs').BlogWatcher} watcher
 * @property {{ subscribe(listener: (id: string) => void): () => void }} appChanges a page app's files changed (its windows load it again)
 * @property {import('../drive/drive.mjs').Drive} drive
 * @property {import('../drive/drive-text.mjs').DriveText} driveText
 * @property {import('../articles/article-files-text.mjs').ArticleFilesText} articleFilesText the words of the files attached to the pages, for ⌘K
 * @property {import('../system/terminal-host.mjs').TerminalHost} terminals
 * @property {import('@blog/process/tasks.mjs').Tasks} tasks
 * @property {import('../apps/mini-apps.mjs').MiniApps} miniApps
 * @property {import('../apps/app-packages.mjs').AppPackages} appPackages
 * @property {import('../apps/app-capabilities.mjs').AppCapabilities} appCapabilities
 * @property {import('../apps/app-data.mjs').AppData} appData
 * @property {import('../apps/project-apps.mjs').ProjectApps} projectApps the project apps' development servers
 * @property {import('../apps/app-checkpoints.mjs').AppCheckpoints} appCheckpoints the apps' code as it was before an AI changed it
 * @property {import('../plugin-settings.mjs').PluginSettings} pluginSettings
 * @property {import('../locale-settings.mjs').LocaleSettings} localeSettings the language the RetainNote speaks
 * @property {import('../appearance-settings.mjs').AppearanceSettings} appearanceSettings
 * @property {import('../devices-here.mjs').DevicesHere} [devicesHere] who has the RetainNote open (this machine's windows, other devices) and what each looks at
 * @property {import('../author-prefs.mjs').AuthorPrefs} authorPrefs what follows the author from device to device: the starred models, the left column, the unsent words
 * @property {import('../articles/reading-bookmarks.mjs').ReadingBookmarks} readingBookmarks 书签 in the margin: places in the articles, kept out of them
 * @property {import('../ai/ai-settings.mjs').AiSettings} aiSettings
 * @property {import('../ai/ai-usage.mjs').AiUsage} aiUsage what the AI panel's conversations used (设置 › AI › 用量)
 * @property {import('../ai/agent-settings.mjs').AgentSettings} agentSettings
 * @property {import('@blog/agents/agent-sessions.mjs').AgentSessions} conversations the AI panel's
 * @property {import('../../../../packages/agents/delegation-manager.mjs').DelegationManager} [delegations] cross-Agent delegated tasks
 * @property {import('../ai/delegation-access.mjs').DelegationAccess} [delegationAccess] which conversation an AI's RetainNote MCP is of, for its delegation tools
 * @property {(session: any, options?: { readOnly?: boolean }) => Promise<any[]>} [delegationToolsFor] a conversation's delegation tools (delegation-tools.mjs)
 * @property {import('../../../../packages/agents/group-chat-manager.mjs').GroupChatManager} [groupChats] shared multi-Agent rooms
 * @property {ReturnType<typeof import('../ai/panel-conversations.mjs').panelConversations>} panel how the AI panel's conversations are begun and gone on with
 * @property {import('../ai/answer-rendering.mjs').AnswerRendering} answerRendering completed AI answer HTML cache
 * @property {import('../ai/automations.mjs').Automations} automations 定时任务: prompts an AI is told at set times
 * @property {import('../notify/notifier.mjs').Notifier} notifier 主动告诉你: what the RetainNote tells the author of itself, where they are
 * @property {import('../notify/notice-inbox.mjs').NoticeInbox} inbox 消息: every notice told, kept for the author to read in the RetainNote (chats/notices.json)
 * @property {ReturnType<typeof import('../capabilities/settings.mjs').createSettingsCapability>['undo']} [undoCapabilitySetting]
 * @property {ReturnType<typeof import('../capabilities/settings.mjs').createSettingsCapability>['hasUndo']} [hasCapabilitySettingUndo]
 * @property {import('../capabilities/registry.mjs').CapabilityRegistry} capabilities
 * @property {import('../capabilities/audit.mjs').CapabilityAudit} capabilityAudit
 * @property {import('../capabilities/package-settings.mjs').CapabilitySettings} capabilitySettings
 * @property {import('../capabilities/rule-extensions.mjs').RuleExtensions} ruleExtensions
 * @property {(token: unknown) => boolean} [desktopReview]
 * @property {(session: import('@blog/agents/agent-session.mjs').AgentSession, desktop: boolean) => void} [markDesktopTurn]
 * @property {import('../articles/to-review.mjs').ToReview} toReview 待看: the pages an AI made or changed that the author has not looked at (chats/to-review.json)
 * @property {import('../notify/ai-messages.mjs').AiMessages} aiMessages what an AI writes to the author (tell_author), kept from being too many
 * @property {import('../notify/assistant.mjs').Assistant} assistant 助手: the conversation talked to from the phone or its page, every notice put in it, and what goes back to the phone
 * @property {import('../notify/qq-link.mjs').QQLink} qq the author's QQ bot: one of the assistant's channels
 * @property {import('../notify/telegram-link.mjs').TelegramLink} telegram the author's Telegram bot: another of them
 * @property {import('../ai/chat-library.mjs').ChatLibrary} chatLibrary 对话的整理: folders of the conversations, each placed (chats/library.json)
 * @property {import('../ai/chat-filing.mjs').ChatFiling} chatFiling 对话整理: conversations titled and filed by a cheap model, old ones archived
 * @property {import('../ai/chat-digest.mjs').ChatDigest} chatDigest 要点: what each conversation came to, made once it settles (kept in chats/library.json)
 * @property {import('../ai/answer-folds.mjs').AnswerFolds} answerFolds 回答折叠 by the cheap model, asked as an answer is read folded (kept in chats/<id>/ai/answer-folds.json)
 * @property {import('../ai/chat-settled.mjs').ChatSettled} settled told when a conversation has settled (its title, folder, 要点 tidied then)
 * @property {import('../ai/agent-memory.mjs').AgentMemory} memory 记忆: the folder the AIs remember in across conversations
 * @property {import('../ai/memory-dream.mjs').MemoryDream} memoryDream 整理记忆: the memory gone over each night, changes proposed to the author
 * @property {import('../notify/daily-brief.mjs').DailyBrief} dailyBrief 每天简报: a short brief each morning, kept in chats/briefs/, sent when away
 * @property {import('../notify/interest-finder.mjs').InterestFinder} interestFinder 论文推荐: new papers near the author's interests, kept in chats/found/
 * @property {import('../ai/memory-suggest.mjs').MemorySuggest} memorySuggest 记住这条？: preferences the author said, offered to be remembered after a turn
 * @property {import('../ai/ai-services.mjs').AiServices} aiServices the services the panel's AIs talk to (设置 › AI › 服务)
 * @property {ReturnType<typeof import('../ai/acp-agent-catalog.mjs').createAcpAgentCatalogCapability>} acpCatalog the official ACP registry's AIs, searched and connected
 * @property {import('../ai/opencode-program.mjs').OpenCodeProgram} opencode OpenCode on its free models: RetainNote's own, else the one on this machine
 * @property {import('../ai/opencode-credentials.mjs').OpenCodeCredentials} opencodeCredentials reads OpenCode Provider status through its own loopback API
 * @property {import('../ai/deepseek-account.mjs').DeepSeekAccount} deepseekAccount RetainNote's DeepSeek Harness: downloaded, signed in to a DeepSeek account
 * @property {Promise<any>} plugins the plugins' kernel on this server
 * @property {import('../articles/notes-index.mjs').NotesIndex} notesIndex the code and pictures of all the notes, gathered
 * @property {import('../remote/remote-access.mjs').RemoteAccess} remote 其他设备访问: the door other devices of the author's come in by
 * @property {import('../repos/repositories.mjs').Repositories} repositories 代码仓库: the git repositories the author keeps code in
 * @property {import('../semantic/semantic-index.mjs').SemanticIndex} semantic 按意思搜: the notes, the drive and the conversations by meaning
 * @property {import('../mods/mods.mjs').Mods} [mods] 改装: changes to the RetainNote itself, each a version (.retainnote-mods/)
 * @property {(session: any) => boolean} [isDesktopTurn] whether a conversation is at a turn the author began here (not QQ's, not a scheduled task's)
 */

/** The RetainNote's API (/api/retainnote/…), every route of it. */
export function retainnoteApi(retainnote) {
	const api = new RetainNoteApi();
	controlTreeRoutes(api, retainnote.capabilities);
	capabilityGovernanceRoutes(api, retainnote);
	articleRoutes(api, retainnote);
	articleFileRoutes(api, retainnote);
	driveRoutes(api, retainnote);
	aiRoutes(api, retainnote);
	taskRoutes(api, retainnote);
	appDataRoutes(api, retainnote);
	appPackageRoutes(api, retainnote);
	const { inline } = conversationRoutes(api, retainnote);
	agentDelegationRoutes(api, retainnote);
	chatModelSetupRoutes(api, retainnote);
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
	pluginRoutes(api, retainnote);
	modsRoutes(api, retainnote);
	ruleExtensionRoutes(api, retainnote.ruleExtensions, retainnote.desktopReview, retainnote.startupReady?.ruleExtensions);
	settingRoutes(api, retainnote);
	prefRoutes(api, retainnote);
	deviceRoutes(api, retainnote);
	repoRoutes(api, retainnote);
	notionRoutes(api, retainnote);
	webRoutes(api, retainnote);
	semanticRoutes(api, retainnote);
	bookmarkRoutes(api, retainnote);
	upkeepRoutes(api, retainnote);
	return api;
}
