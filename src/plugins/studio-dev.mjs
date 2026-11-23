import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { delimiter, dirname, resolve, sep } from 'node:path';
import { ArticleFiles } from '../studio/server/articles/article-files.mjs';
import { ArticleGit } from '../studio/server/articles/article-git.mjs';
import { ArticleHistory } from '../studio/server/articles/article-history.mjs';
import { ArticleTemplates } from '../studio/server/articles/templates.mjs';
import { ArticleLibrary } from '../studio/server/articles/article-library.mjs';
import { ArticleRepository } from '../studio/server/articles/article-repository.mjs';
import { ReadingBookmarks } from '../studio/server/articles/reading-bookmarks.mjs';
import { NotesIndex } from '../studio/server/articles/notes-index.mjs';
import { Repositories } from '../studio/server/repos/repositories.mjs';
import { RemoteAccess } from '../studio/server/remote/remote-access.mjs';
import { BlogWatcher } from '../studio/server/articles/blog-watcher.mjs';
import { textIndexFile } from '../studio/server/articles/text-index.mjs';
import { DiskBackups } from '../studio/server/articles/disk-backups.mjs';
import { CodeFilePreviews } from '../studio/server/articles/code-file-previews.mjs';
import { Drive } from '../studio/server/drive/drive.mjs';
import { DriveText, TEXT_FOLDER } from '../studio/server/drive/drive-text.mjs';
import { articleBundlePaths, chatsRootOf, preferencesFileOf, reposRootOf, resolveInside } from '../articles/bundle-paths.mjs';
import { ArticleFileManager, TRASH_FOLDER } from '../studio/server/files/file-manager.mjs';
import { FileRepository } from '../studio/server/files/file-repository.mjs';
import { TerminalHost } from '../studio/server/system/terminal-host.mjs';
import { AgentSettings } from '../studio/server/ai/agent-settings.mjs';
import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { TurnCheckpoints } from '@blog/agents/turn-checkpoints.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { AgentMemory } from '../studio/server/ai/agent-memory.mjs';
import { ChatLibrary, libraryFileOf } from '../studio/server/ai/chat-library.mjs';
import { ChatSettled } from '../studio/server/ai/chat-settled.mjs';
import { ChatFiling } from '../studio/server/ai/chat-filing.mjs';
import { ChatDigest } from '../studio/server/ai/chat-digest.mjs';
import { Notifier } from '../studio/server/notify/notifier.mjs';
import { NoticeInbox } from '../studio/server/notify/notice-inbox.mjs';
import { AiMessages } from '../studio/server/notify/ai-messages.mjs';
import { QQLink, untoldNotices } from '../studio/server/notify/qq-link.mjs';
import { SessionNotices } from '../studio/server/notify/session-notices.mjs';
import { automationNotice } from '../studio/server/notify/automation-notices.mjs';
import { articleSummary } from '../articles/schemas.mjs';
import { DailyBrief, scheduledToday, waitingIn } from '../studio/server/notify/daily-brief.mjs';
import { InterestFinder } from '../studio/server/notify/interest-finder.mjs';
import { MemoryDream } from '../studio/server/ai/memory-dream.mjs';
import { MemorySuggest } from '../studio/server/ai/memory-suggest.mjs';
import { studioChatPage, studioTell } from '../studio/server/ai/studio-agents.mjs';
import { PanelModels } from '../studio/server/ai/panel-models.mjs';
import { panelConversations } from '../studio/server/ai/panel-conversations.mjs';
import { Automations } from '../studio/server/ai/automations.mjs';
import { agentDispatch } from '../studio/server/ai/automation-dispatch.mjs';
import { MiniApps } from '../studio/server/apps/mini-apps.mjs';
import { ProjectApps } from '../studio/server/apps/project-apps.mjs';
import { AppCheckpoints } from '../studio/server/apps/app-checkpoints.mjs';
import { forwardUpgrade, proxyToApp } from '../studio/server/apps/app-proxy.mjs';
import { Tasks } from '@blog/process/tasks.mjs';
import { studioBlogRoot } from '../studio/server/articles/page-version.mjs';
import { atomicWriteText } from '../studio/server/files/atomic-write.mjs';
import { serverKernel } from '@blog/kernel/node.mjs';
import { LocaleSettings, studioSettingsFile } from '../studio/server/locale-settings.mjs';
import { notesRoot } from '../studio/server/notes-root.mjs';
import { PluginSettings } from '../studio/server/plugin-settings.mjs';
import { AiSettings } from '../studio/server/ai/ai-settings.mjs';
import { AiUsage } from '../studio/server/ai/ai-usage.mjs';
import { EmbeddingSettings } from '../studio/server/semantic/embedding-settings.mjs';
import { SemanticIndex, semanticIndexFile } from '../studio/server/semantic/semantic-index.mjs';
import { decodePathComponent, sendFile, sendJson } from '../studio/server/api.mjs';
import { studioApi } from '../studio/server/routes/index.mjs';
import { t } from '@blog/i18n/index.mjs';
import { bothEnv, ownEnv } from '../studio/server/own-names.mjs';

/**
 * The Studio on its server (src/studio/serve.mjs): its parts put together, the
 * files of articles and 小程序 served, and its API (src/studio/server/routes/,
 * every request checked in src/studio/server/api.mjs).
 * @param {{ site?: string }} [options] the blog's address, so links to its articles written in full count as theirs
 */
/**
 * Why the server ends, said where its output goes (.retainnote-cache/server.log, for RetainNote.app): who called `process.exit` (its
 * stack), the app gone (its stdin closed), an error nothing caught, its exit code. Said only: nothing is changed.
 */
let toldWhyItEnds = false;
function sayWhyItEnds() {
	if (toldWhyItEnds) return;
	toldWhyItEnds = true;
	const say = (what) => process.stderr.write(`[studio] ${new Date().toISOString()} 服务器要退出：${what}\n`); // i18n-ignore: developer log
	const exit = process.exit.bind(process);
	process.exit = (code) => {
		say(`process.exit(${code ?? ''})，调用它的是：\n${new Error('exit').stack?.split('\n').slice(2, 12).join('\n')}`); // i18n-ignore: developer log
		return exit(code);
	};
	// Listened to only where listening changes nothing: a listener for a signal, or for a rejection, would change how
	// the process ends (Node's own way, and tasks.mjs's, which looks at how many listen).
	process.stdin.prependListener?.('end', () => say('stdin 关了（RetainNote.app 退出了？）')); // i18n-ignore: developer log
	process.on('uncaughtExceptionMonitor', (error) => say(`没接住的错误：${error?.stack ?? error}`)); // i18n-ignore: developer log
	process.once('exit', (code) => say(`退出码 ${code}`)); // i18n-ignore: developer log
}

export default function studioDev({ site, builds } = {}) {
	return {
		name: 'local-article-studio',
		apply: 'serve',
		// The editor is hundreds of modules: made ready when the server starts, not when the Studio is first opened.
		// apps/ is the apps' own: a page app is reloaded in its window when its files change (below), a project app by its
		// own server; the Studio's page is not reloaded for them (an .html outside its modules would reload it all).
		// .retainnote-cache/ is the Studio's own (the last good version's copy among it), not its source.
		config: () => ({ server: { warmup: { clientFiles: ['./src/studio/main.ts'] }, watch: { ignored: ['**/apps/**', '**/.retainnote-cache/**', '**/.studio-cache/**'] } } }),
		// A plugin's file that nothing imports any more (its plugin was removed, and now it is written
		// again) is no dead end that would load the page again: the plugins' list (src/studio/plugin-modules.ts)
		// takes it in, and the Studio puts the plugin in without loading the page (src/studio/plugins.ts).
		// (Vite 8's hook for this: handleHotUpdate is not told of files made or removed.)
		hotUpdate({ file, modules }) {
			if (this.environment.name !== 'client' || !file.startsWith(resolve(this.environment.config.root, 'plugins') + sep)) return;
			return modules.filter((module) => module.importers.size > 0 || module.isSelfAccepting);
		},
		configureServer(server) {
			sayWhyItEnds();
			// Browser tests point the Studio at a copy of their fixtures instead of blog/.
			const testBlogRoot = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : null;
			// The author's notes (blog/, apps/, chats/, templates/, settings…), the code being here (notes-root.mjs).
			const notes = notesRoot(server.config.root);
			const blogRoot = studioBlogRoot(server.config.root);
			const history = new ArticleHistory(blogRoot);
			// What the Studio rewrites in other pages (links that follow a page) is kept as a version first; links
			// follow a title once it has stayed a few seconds as typed.
			// 书签 in the margin (reading-bookmarks.mjs): kept in the settings, following an article renamed.
			const readingBookmarks = new ReadingBookmarks(studioSettingsFile(server.config.root));
			// Search looks in the pages' words kept in the notes' .retainnote-cache/ (the browser tests': beside their blog/).
			const articles = new ArticleRepository(blogRoot, { keep: (slug, source) => history.keep(slug, source, 'before-change'), retitleAfter: 3000, searchCache: textIndexFile(testBlogRoot ?? notes), renamed: (from, to) => readingBookmarks.renamed(from, to) });
			const files = new FileRepository(blogRoot);
			const codeFiles = new CodeFilePreviews(files);
			// Removed files wait here, outside blog/ and ignored by git, until someone empties it.
			const manager = new ArticleFileManager(blogRoot, {
				trashRoot: testBlogRoot ? resolve(testBlogRoot, TRASH_FOLDER) : resolve(notes, TRASH_FOLDER),
			});
			const articleFiles = new ArticleFiles(articles, manager);
			// Page templates: the notes' templates/; the browser tests' beside their copy of blog/.
			const templates = new ArticleTemplates(testBlogRoot ? resolve(testBlogRoot, '.studio-templates') : resolve(notes, 'templates'));
			const articleGit = new ArticleGit(blogRoot);
			const library = new ArticleLibrary(blogRoot, articles);
			const watcher = new BlogWatcher(blogRoot);
			// Only the pages changed are read again for the next search; ready (from what was kept) before the first.
			const unwatchText = articles.textIndex.watch(watcher);
			void articles.textIndex.refresh().catch((error) => console.warn(`[studio] ${error instanceof Error ? error.message : error}`));
			// A page put under another by someone else (an AI editing its file): a page block for it there, as when it is
			// moved in the Studio.
			let stopped = false;
			let unfollow = () => {};
			// What an article was before an AI (or anything else) changed it on disk, kept whether it is open or not. Not for
			// the browser tests: each puts its article back from outside, and would find the last test's text kept.
			const backups = new DiskBackups(blogRoot, history, watcher);
			if (!testBlogRoot) void backups.start();
			server.httpServer?.on('close', () => {
				stopped = true;
				unfollow();
				unwatchText();
				backups.stop();
			});
			void articles.followParents().then(() => {
				if (stopped) return;
				unfollow = watcher.subscribe((changes) => {
					const written = changes.filter((change) => change.paths.includes('') || change.paths.includes('index.md')).map((change) => change.slug);
					if (written.length) articles.followParents(written).catch((error) => console.warn(`[studio] ${error instanceof Error ? error.message : error}`));
				});
			});
			// The author's own folder of files (资料库), chosen once and kept outside git; the browser tests bring their own.
			const testDriveRoot = ownEnv('DRIVE_DIR') ? resolve(ownEnv('DRIVE_DIR')) : null;
			const settingsFile = studioSettingsFile(server.config.root);
			const drive = new Drive({
				settingsFile,
				fixedRoot: testDriveRoot,
				forbidden: [server.config.root, notes, blogRoot],
			});
			// The drive's words, for search and for an AI to read: `.studio-text/` in the drive.
			const driveText = new DriveText(drive);
			const terminals = new TerminalHost(resolve(server.config.root, 'tools', 'studio-terminal'));
			// What the project's plugins do on this server (plugins/*/server.mjs): their API, under /api/retainnote/plugins/.
			const privateRoot = testBlogRoot ?? notes;
			// Those turned off in the Studio (插件) are not applied.
			const pluginSettings = new PluginSettings(settingsFile);
			// Which large model the Studio asks (AI 设置); its key stays on this machine.
			const aiSettings = new AiSettings(settingsFile);
			const agentSettings = new AgentSettings(settingsFile);
			// 小程序: the tools of the notes' apps/ and the Studio's own (代码库, 图片库…), each in a floating window.
			const appsFolder = resolve(notes, 'apps');
			const builtInApps = resolve(server.config.root, 'apps');
			const miniApps = new MiniApps(appsFolder, { builtIn: builtInApps });
			// Those that are projects of their own, each run by its own development server (docs/apps-design.md).
			const projectApps = new ProjectApps({ env: () => programEnv(null, null) });
			// Their code as it was before an AI changed it, in the Studio's cache (out of git).
			const appCheckpoints = new AppCheckpoints(resolve(server.config.root, '.retainnote-cache', 'app-checkpoints'));
			const tasks = new Tasks();
			// The AI panel's conversations, with the agents' ACP adapters of the project's dependencies.
			// Kept in chats/ beside blog/ (out of git), each a page (written as an article's draft: studio-agents.mjs);
			// the browser tests' beside their copy of blog/.
			const chats = new ChatStore(chatsRootOf(blogRoot), { page: studioChatPage });
			// 对话的整理: folders of the conversations and how each is placed, beside them (chats/library.json, out of git).
			const chatLibrary = new ChatLibrary({ file: libraryFileOf(chatsRootOf(blogRoot)) });
			// A conversation settled (its last turn over a while ago): its title, folder and 要点 tidied then.
			const settled = new ChatSettled();
			// The notes before and after each of their turns (what a turn changed, put back), in the Studio's cache (out of git).
			const checkpoints = new TurnCheckpoints(blogRoot, resolve(server.config.root, '.retainnote-cache', 'turn-checkpoints'));
			// The notes kept once, soon after it starts: the first turn then waits for what changed since, not for all of them.
			setTimeout(() => void checkpoints.take().catch(() => {}), 5000).unref();
			// pi served in this process (pi-agent.mjs), not started as pi-acp: its SDK loaded when first asked for.
			const inProcess = async (env) => (await import('../studio/server/ai/pi-agent.mjs')).piInProcess(env);
			// The agents told where the author is as the Studio says it (studio-agents.mjs: the article open, its ai/brief.md).
			// What each of their turns used, as the agent says it (设置 › AI › 用量), in the Studio's cache (out of git).
			const aiUsage = new AiUsage(resolve(server.config.root, '.retainnote-cache', 'ai-usage.jsonl'));
			// 记住这条？: after a turn, a preference the author said offered to be remembered in .agents/memory/preferences.md (memory-suggest.mjs).
			// The browser tests' asks only a stand-in on this machine: a key a test typed for DeepSeek is never tried on DeepSeek.
			// 主动告诉你: what the Studio tells the author of itself, at the Mac by the page, away by their channels (QQ);
			// what was sent kept (its keys) in the Studio's cache, so a restart does not say it again.
			// 消息: each of them kept for the author to read in the Studio, beside the conversations (chats/notices.json, out
			// of git), followed by the page (/events).
			const inbox = new NoticeInbox({ file: resolve(chatsRootOf(blogRoot), 'notices.json') });
			const notifier = new Notifier({ settingsFile, sentFile: resolve(server.config.root, '.retainnote-cache', 'notify-sent.json'), inbox });
			// What an AI writes to the author itself (tell_author), kept from being too many.
			const aiMessages = new AiMessages({ notifier });
			// Of the AI panel's conversations: a turn over, the AI waiting for leave or an answer (session-notices.mjs); the
			// conversations a scheduled task's run goes on in are told of by the task.
			const automating = new Set();
			// The conversations whose turn was asked from QQ: its end told there by QQLink, not again here.
			const fromQQ = new Set();
			const sessionNotices = new SessionNotices({ notifier, automating, fromQQ });
			// 记忆: what the AIs remember across conversations, beside the preferences (agent-memory.mjs): told as each turn
			// begins, what a turn wrote into it shown after it (记下了, to be undone); each change kept in 改动记录, beside the
			// conversations (chats/memory-history.json: out of git).
			const memory = new AgentMemory({ folder: dirname(preferencesFileOf(blogRoot)), settingsFile, historyFile: resolve(chatsRootOf(blogRoot), 'memory-history.json') });
			const memorySuggest = new MemorySuggest({ settingsFile, preferencesFile: preferencesFileOf(blogRoot), localOnly: Boolean(testBlogRoot), memory });
			// 整理记忆: each night the memory gone over with the day's conversations, changes proposed (memory-dream.mjs),
			// kept beside the conversations (chats/memory-dream.json). Not on its own in the browser tests (by hand only,
			// of a stand-in on this machine).
			const memoryDream = new MemoryDream({ settingsFile, memory, chatsRoot: chatsRootOf(blogRoot), notesRoot: blogRoot, file: resolve(chatsRootOf(blogRoot), 'memory-dream.json'), localOnly: Boolean(testBlogRoot) });
			if (!testBlogRoot) server.httpServer?.once('listening', () => memoryDream.start());
			const conversations = new AgentSessions({
				binFolder: resolve(server.config.root, 'node_modules', '.bin'),
				store: chats,
				checkpoints,
				inProcess,
				tell: studioTell,
				usage: aiUsage,
				afterTurn: (session, turn) => void memorySuggest.afterTurn(session, turn),
				// What the memory tells; the notices put in the conversation since it last spoke (QQ's: qq-link.mjs), told once.
				beforeTurn: async (session) => ({ ...(await memory.beforeTurn(session)), ...untoldNotices(session) }),
				// Which conversation an agent's program is of (tell_author's, `retainnote tell`'s, by default).
				envOf: (session) => bothEnv({ CONVERSATION: session.id }),
				turnOver: (session) => {
					void memory.turnOver(session);
					sessionNotices.turnOver(session);
					settled.turnOver(session);
					// Spoken in again: an archived conversation is in use, so out of the archive (kept as whoever archived it).
					void chatLibrary
						.placed(session.id)
						.then((placed) => (placed.archived ? chatLibrary.place([session.id], { archived: false }, { by: placed.by === 'ai' ? 'ai' : 'you' }) : null))
						.catch(() => {});
				},
				changed: (session, event) => sessionNotices.changed(session, event),
			});
			// 要点: what a conversation came to, made by the cheap model once it settles (chat-digest.mjs); the browser tests'
			// asks only a stand-in on this machine.
			const chatDigest = new ChatDigest({ settingsFile, library: chatLibrary, conversations, localOnly: Boolean(testBlogRoot) });
			settled.on((session) => chatDigest.settled(session));
			/** Where this server is, once it listens. */
			const ownUrl = () => {
				const address = server.httpServer?.address();
				if (!address || typeof address !== 'object') return null;
				const host = address.family === 'IPv6' ? `[${address.address === '::' ? '::1' : address.address}]` : address.address === '0.0.0.0' ? '127.0.0.1' : address.address;
				return `http://${host}:${address.port}/`;
			};
			/**
			 * The environment of a program the Studio runs for an AI (a terminal's shell, an agent of the AI panel):
			 * `retainnote …` (and `studio …`, its old name) on its PATH (the pages' operations), which article and where
			 * it is, the drive and its text, each as RETAINNOTE_… and as STUDIO_… (blog/AGENTS.md names these; older notes
			 * the old names).
			 */
			const programEnv = (slug, driveRoot) => ({
				PATH: `${resolve(server.config.root, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
				...bothEnv({
					NOTES_DIR: notes,
					// This server, for what only a running Studio does (tell_author, app_status): not another's
					// server.json found by the code's folder (a test server's programs would find the author's).
					...(ownUrl() ? { URL: ownUrl() } : {}),
					...(slug ? { ARTICLE: slug, ARTICLE_DIR: articleBundlePaths(blogRoot, slug).directory, ARTICLE_FILE: articleBundlePaths(blogRoot, slug).markdown } : {}),
					...(driveRoot ? { DRIVE_DIR: driveRoot, DRIVE_TEXT: resolve(driveRoot, TEXT_FOLDER) } : {}),
				}),
			});
			const panelModels = new PanelModels(settingsFile);
			// 对话整理: settled conversations titled and filed by the cheap model, old ones archived each day (chat-filing.mjs).
			// The browser tests' asks only a stand-in on this machine, and archives nothing on its own.
			const chatFiling = new ChatFiling({
				settingsFile,
				file: resolve(chatsRootOf(blogRoot), 'chat-filing.json'),
				library: chatLibrary,
				conversations,
				articleTitle: async (slug) => articleSummary(await readFile(articleBundlePaths(blogRoot, slug).markdown, 'utf8'), '').title || null,
				localOnly: Boolean(testBlogRoot),
			});
			settled.on((session) => chatFiling.settled(session));
			if (!testBlogRoot) server.httpServer?.once('listening', () => chatFiling.start());
			// How the AI panel's conversations are begun and gone on with: by its routes, and by the scheduled tasks.
			const panel = panelConversations({ blogRoot, conversations, agentSettings, panelModels, drive, programEnv });
			// 定时任务: kept beside the conversations they go on in (chats/automations.json: the author's, out of the
			// public repository's git, as chats/ is), not in .retainnote-cache (the code's, thrown away with it). Looked for
			// once the server listens; the browser tests' only with their stand-in AIs, never a real one.
			// A run that found something, or failed, told the author where they are ([quiet]: not; automation-notices.mjs).
			const automations = new Automations({
				file: resolve(chatsRootOf(blogRoot), 'automations.json'),
				dispatch: agentDispatch({ panel, conversations, running: automating }),
				ended: (task, run, outcome) => {
					const notice = automationNotice(task, run, outcome);
					if (notice) void notifier.send(notice);
				},
			});
			// QQ (设置 › 连接 › QQ 和主动消息): the author's bot, a channel of the notices and a way to talk to the AI from the
			// phone; connected once the server listens. The browser tests' speaks only to a stand-in on this machine.
			// Its conversation pinned in the sidebar with a QQ mark (chatLibrary).
			const qq = new QQLink({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary, asking: fromQQ, localOnly: Boolean(testBlogRoot) });
			server.httpServer?.once('listening', () => void qq.start().catch((error) => server.config.logger.warn(`[studio] qq: ${error instanceof Error ? error.message : error}`)));
			if (!testBlogRoot || ownEnv('TERMINAL_AGENT_DIR')) {
				server.httpServer?.once('listening', () => void automations.start().catch((error) => server.config.logger.warn(`[studio] ${error instanceof Error ? error.message : error}`)));
			}
			// 每天简报 and 找你可能感兴趣的: each morning (or week), of the cheap model, sent by the notifier when the author is
			// away; kept beside the conversations (chats/briefs/, chats/found/, their state in chats/*.json: out of git). Not
			// on their own in the browser tests (by hand only, of stand-ins on this machine).
			const dailyBrief = new DailyBrief({ settingsFile, chatsRoot: chatsRootOf(blogRoot), blogRoot, memory, notifier, waiting: () => waitingIn(conversations), scheduled: (now) => scheduledToday(automations, now), localOnly: Boolean(testBlogRoot) });
			const interestFinder = new InterestFinder({ settingsFile, chatsRoot: chatsRootOf(blogRoot), blogRoot, memory, notifier, localOnly: Boolean(testBlogRoot) });
			if (!testBlogRoot) {
				server.httpServer?.once('listening', () => {
					dailyBrief.start();
					interestFinder.start();
				});
			}
			const plugins = pluginSettings.disabled().then((disabled) => serverKernel(server.config.root, {
				projectRoot: server.config.root,
				blogRoot,
				settingsFile,
				privateFile: (name) => resolve(privateRoot, name),
				testing: Boolean(testBlogRoot),
				files: { articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory, inside: resolveInside, writeText: atomicWriteText },
				logger: server.config.logger,
				// What a plugin tells the author of itself (a calculation over: plugins/job), as the Studio's other notices.
				notify: (notice) => notifier.send(notice),
				articleTitle: async (slug) => articleSummary(await readFile(articleBundlePaths(blogRoot, slug).markdown, 'utf8'), '').title || null,
			}, { warn: (message) => server.config.logger.warn(`[studio] ${message}`), disabled }));
			// A page app's file changed: its windows load it again (a project app's own server does that for it).
			const changedApps = new Map();
			const appListeners = new Set();
			const appChanges = { subscribe: (listener) => (appListeners.add(listener), () => appListeners.delete(listener)) };
			const appsWatchers = [];
			for (const folder of new Set([appsFolder, builtInApps])) {
				try {
					const appsWatcher = watch(folder, { recursive: true }, (_event, name) => {
						const id = String(name ?? '').split(sep, 1)[0];
						if (!id || changedApps.has(id)) return;
						changedApps.set(id, setTimeout(() => {
							changedApps.delete(id);
							void miniApps.get(id).then((app) => {
								if (app?.kind === 'page') for (const listener of appListeners) listener(id);
							});
						}, 150));
					});
					appsWatcher.unref?.();
					appsWatchers.push(appsWatcher);
				} catch {
					// No apps/ there yet.
				}
			}
			// A project app's development server's live line (its HMR), under its address.
			server.httpServer?.on('upgrade', (request, socket, head) => {
				const id = (request.url ?? '').match(/^\/studio-apps\/([^/?]+)\//u)?.[1];
				const port = id ? projectApps.port(decodePathComponent(id)) : null;
				if (port) forwardUpgrade(request, socket, head, port);
			});
			server.httpServer?.on('close', () => {
				for (const appsWatcher of appsWatchers) appsWatcher.close();
				for (const timer of changedApps.values()) clearTimeout(timer);
				projectApps.closeAll();
				watcher.close();
				terminals.close();
				automations.stop();
				memoryDream.stop();
				dailyBrief.stop();
				interestFinder.stop();
				notifier.stop();
				settled.stop();
				chatFiling.stop();
				qq.stop();
				sessionNotices.stop();
				conversations.closeAll();
				// What runs in the background stops with the server (an AI left alone would go on writing).
				for (const task of tasks.list()) if (task.state === 'running') tasks.cancel(task.id);
				void plugins.then((kernel) => kernel.dispose());
				void remote.stop();
			});
			// A plugin's file made or removed: what Vite kept of it is forgotten, so that one written again where one was is read anew.
			const pluginsFolder = resolve(server.config.root, 'plugins') + sep;
			const forgetPluginFile = (file) => {
				if (!file.startsWith(pluginsFolder)) return;
				const graph = server.environments?.client?.moduleGraph ?? server.moduleGraph;
				for (const module of graph?.getModulesByFile(file) ?? []) graph.invalidateModule(module, new Set(), Date.now(), true);
			};
			server.watcher?.on('add', forgetPluginFile);
			server.watcher?.on('unlink', forgetPluginFile);

			// The code and pictures scattered in the notes, gathered (studio.notes.* of the 小程序); the fences plugins claim
			// (molecules, jobs: not code) as the blog's build has them, once that is loaded (never in the way of starting).
			let blockFences = [];
			import('./markdown-pipeline.mjs').then((pipeline) => { blockFences = pipeline.blockFences; }, () => {});
			const notesIndex = new NotesIndex(blogRoot, { fences: () => blockFences });
			// 代码仓库: the Studio's own (repos/ beside blog/) and those of this machine added; the browser tests' own,
			// and no home of the author's looked through for them.
			// 其他设备访问: a door of its own for the author's other devices, off unless turned on (remote-access.mjs). The browser
			// tests' on a port the system gives and on this machine only.
			const remote = new RemoteAccess({
				settingsFile,
				folder: resolve(privateRoot, '.retainnote-cache', 'remote'),
				target: () => server.httpServer?.address()?.port ?? null,
				// Open: the Studio built for the devices to come (client-build.mjs), before the first one asks.
				opened: () => builds?.want(),
				...(testBlogRoot ? { port: 0, listenHost: '127.0.0.1' } : {}),
			});
			server.httpServer?.once('listening', () => void remote.resume().catch((error) => server.config.logger.warn(`[studio] ${error instanceof Error ? error.message : error}`)));
			const repositories = new Repositories({ ownRoot: reposRootOf(blogRoot), settingsFile, home: testBlogRoot ? `${blogRoot}-home` : undefined });
			// 按意思搜: the notes, the drive's words and the conversations, given vectors by the model of 设置 › AI › 按意思搜 (none
			// set: nothing done), in the background, kept in the notes' .retainnote-cache/ (the browser tests' beside their blog/).
			const semantic = new SemanticIndex({
				file: semanticIndexFile(privateRoot),
				settings: new EmbeddingSettings(settingsFile),
				blogRoot,
				chatsRoot: chatsRootOf(blogRoot),
				driveText,
				warn: (message) => server.config.logger.warn(`[studio] ${message}`),
			});
			// After an edit (a page, a conversation), once it has stayed a moment; as it starts, once it has settled.
			const unwatchPages = watcher.subscribe(() => semantic.schedule());
			let chatsWatcher = null;
			try {
				chatsWatcher = watch(chatsRootOf(blogRoot), { recursive: true }, () => semantic.schedule());
				chatsWatcher.unref?.();
				chatsWatcher.on('error', () => chatsWatcher?.close());
			} catch {
				// No chats/ yet: the next pass after an edit finds those begun meanwhile.
			}
			setTimeout(() => semantic.schedule(0), testBlogRoot ? 0 : 8000).unref();
			server.httpServer?.on('close', () => {
				unwatchPages();
				chatsWatcher?.close();
				semantic.close();
			});

			const api = studioApi({
				site,
				projectRoot: server.config.root,
				notesRoot: notes,
				blogRoot,
				testing: { blog: Boolean(testBlogRoot), drive: Boolean(testDriveRoot) },
				articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory,
				programEnv,
				articles,
				history,
				templates,
				files,
				codeFiles,
				manager,
				articleFiles,
				articleGit,
				library,
				watcher,
				appChanges,
				drive,
				driveText,
				terminals,
				tasks,
				miniApps,
				projectApps,
				appCheckpoints,
				pluginSettings,
				localeSettings: new LocaleSettings(settingsFile),
				readingBookmarks,
				aiSettings,
				aiUsage,
				agentSettings,
				conversations,
				panelModels,
				panel,
				automations,
				notifier,
				inbox,
				aiMessages,
				qq,
				dailyBrief,
				interestFinder,
				memory,
				memoryDream,
				chatLibrary,
				chatFiling,
				chatDigest,
				settled,
				memorySuggest,
				plugins,
				notesIndex,
				repositories,
				remote,
				semantic,
			});

			server.middlewares.use(async (request, response, next) => {
				const rawPathname = (request.url ?? '/').split('?', 1)[0];
				// A 小程序's files, for its frame: the Studio's own origin, not sandboxed (the author's own tools).
				const appFileMatch = rawPathname.match(/^\/studio-apps\/([^/]+)\/(.*)$/u);
				if (appFileMatch) {
					// Only to the Studio's own pages (its frames, the app's own files) and to the author typing the address:
					// not sandboxed, an app opened by another site would act as the Studio.
					const site = request.headers['sec-fetch-site'];
					if (site && site !== 'same-origin' && site !== 'none') return sendJson(response, 403, { error: t('小程序只能在 RetainNote 里打开') });
					const id = decodePathComponent(appFileMatch[1]);
					// A project app: what its own development server answers, once it runs (its window starts it).
					const port = projectApps.port(id);
					if (port) return proxyToApp(request, response, port);
					if (await miniApps.dev(id)) return sendJson(response, 503, { error: t('这个应用还没有启动：在它的窗口里点「重启」') });
					if (request.method !== 'GET') return next();
					try {
						const found = await miniApps.file(decodePathComponent(appFileMatch[1]), decodePathComponent(appFileMatch[2]));
						if (!found) return sendJson(response, 404, { error: t('没有这个小程序文件') });
						response.writeHead(200, {
							'Content-Type': found.type,
							'Cache-Control': 'no-store',
							'X-Content-Type-Options': 'nosniff',
						});
						return response.end(found.body);
					} catch (error) {
						const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
						return sendJson(response, status, { error: error instanceof Error ? error.message : t('读不到小程序文件') });
					}
				}
				const publicFileMatch = rawPathname.match(/^\/article-assets\/([^/]+)\/([^/]+)\/(.+)$/u);
				if (publicFileMatch && request.method === 'GET') {
					try {
						const slug = decodePathComponent(publicFileMatch[1]);
						const root = decodePathComponent(publicFileMatch[2]);
						const resourcePath = decodePathComponent(publicFileMatch[3]);
						return await sendFile(response, await files.stream(slug, root, resourcePath, { range: request.headers.range }));
					} catch (error) {
						const message = error instanceof Error ? error.message : t('页面资源读取失败');
						const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
						return sendJson(response, status, { error: message });
					}
				}
				if (!(await api.handle(request, response))) next();
			});
		},
	};
}
