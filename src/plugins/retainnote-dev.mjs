import { mkdirSync, watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { ArticleFiles } from '../retainnote/server/articles/article-files.mjs';
import { ArticleGit } from '../retainnote/server/articles/article-git.mjs';
import { ArticleHistory } from '../retainnote/server/articles/article-history.mjs';
import { ArticleTemplates } from '../retainnote/server/articles/templates.mjs';
import { ArticleLibrary } from '../retainnote/server/articles/article-library.mjs';
import { ArticleRepository } from '../retainnote/server/articles/article-repository.mjs';
import { ReadingBookmarks } from '../retainnote/server/articles/reading-bookmarks.mjs';
import { NotesIndex } from '../retainnote/server/articles/notes-index.mjs';
import { Repositories } from '../retainnote/server/repos/repositories.mjs';
import { RemoteAccess } from '../retainnote/server/remote/remote-access.mjs';
import { BlogWatcher } from '../retainnote/server/articles/blog-watcher.mjs';
import { Databases } from '../retainnote/server/articles/databases.mjs';
import { AiColumns } from '../retainnote/server/articles/ai-columns.mjs';
import { textIndexFile } from '../retainnote/server/articles/text-index.mjs';
import { DiskBackups } from '../retainnote/server/articles/disk-backups.mjs';
import { ToReview } from '../retainnote/server/articles/to-review.mjs';
import { CodeFilePreviews } from '../retainnote/server/articles/code-file-previews.mjs';
import { Drive } from '../retainnote/server/drive/drive.mjs';
import { DriveText } from '../retainnote/server/drive/drive-text.mjs';
import { ArticleFilesText, articleFilesTextFolder } from '../retainnote/server/articles/article-files-text.mjs';
import { articleSummary } from '../articles/schemas.mjs';
import { articleBundlePaths, chatsRootOf, reposRootOf, resolveInside } from '../articles/bundle-paths.mjs';
import { ArticleFileManager, TRASH_FOLDER } from '../retainnote/server/files/file-manager.mjs';
import { FileRepository } from '../retainnote/server/files/file-repository.mjs';
import { TerminalHost } from '../retainnote/server/system/terminal-host.mjs';
import { AgentSettings } from '../retainnote/server/ai/agent-settings.mjs';
import { AppCapabilities } from '../retainnote/server/apps/app-capabilities.mjs';
import { MiniApps } from '../retainnote/server/apps/mini-apps.mjs';
import { AppData } from '../retainnote/server/apps/app-data.mjs';
import { ProjectApps } from '../retainnote/server/apps/project-apps.mjs';
import { AppCheckpoints } from '../retainnote/server/apps/app-checkpoints.mjs';
import { AppPackages } from '../retainnote/server/apps/app-packages.mjs';
import { forwardUpgrade, proxyToApp } from '../retainnote/server/apps/app-proxy.mjs';
import { Tasks } from '@blog/process/tasks.mjs';
import { retainnoteBlogRoot } from '../retainnote/server/articles/page-version.mjs';
import { atomicWriteText } from '../retainnote/server/files/atomic-write.mjs';
import { serverKernel } from '@blog/kernel/node.mjs';
import { RuleExtensions } from '../retainnote/server/capabilities/rule-extensions.mjs';
import { CapabilityRegistry } from '../retainnote/server/capabilities/registry.mjs';
import { CapabilityAudit } from '../retainnote/server/capabilities/audit.mjs';
import { createBrowserCapability } from '../retainnote/server/capabilities/browser.mjs';
import { createElectronBrowserCapability } from '../retainnote/server/capabilities/electron-browser.mjs';
import { createPagesCapability } from '../retainnote/server/capabilities/pages.mjs';
import { OpenPage } from '../retainnote/server/articles/open-page.mjs';
import { createRetainNoteOps } from '../retainnote/ops/retainnote-ops.mjs';
import { createUpdateBackend } from '../retainnote/server/updates/backend.mjs';
import { Mods, modsRoot } from '../retainnote/server/mods/mods.mjs';
import { createModsCapability } from '../retainnote/server/mods/mods-capability.mjs';
import { agentProcess } from '../retainnote/server/agent-process/launcher.mjs';
import { askCheap, cheapReady, noCheapSaid } from '../retainnote/server/ai/cheap-model.mjs';
import { LocaleSettings, retainnoteSettingsFile } from '../retainnote/server/locale-settings.mjs';
import { notesRoot } from '../retainnote/server/notes-root.mjs';
import { programEnvOf } from '../retainnote/server/program-env.mjs';
import { PluginSettings } from '../retainnote/server/plugin-settings.mjs';
import { AiSettings } from '../retainnote/server/ai/ai-settings.mjs';
import { EmbeddingSettings } from '../retainnote/server/semantic/embedding-settings.mjs';
import { CapabilitySettings } from '../retainnote/server/capabilities/package-settings.mjs';
import { AgentSkills } from '../retainnote/server/capabilities/skills.mjs';
import { AppearanceSettings } from '../retainnote/server/appearance-settings.mjs';
import { AuthorPrefs } from '../retainnote/server/author-prefs.mjs';
import { DevicesHere } from '../retainnote/server/devices-here.mjs';
import { LiveArticles } from '../retainnote/server/collab/live-articles.mjs';
import { ShareHub } from '../retainnote/server/sharing/hub.mjs';
import { SemanticIndex, semanticIndexFile } from '../retainnote/server/semantic/semantic-index.mjs';
import { decodePathComponent, sendFile, sendJson } from '../retainnote/server/api.mjs';
import { retainnoteApi } from '../retainnote/server/routes/index.mjs';
import { t } from '@blog/i18n/index.mjs';
import { cacheFolder, codeCache, ownEnv } from '../retainnote/server/own-names.mjs';
import { trackRequest, watchLoop } from '../retainnote/server/loop-delay.mjs';
import { cpuSampler } from '../retainnote/server/loop-profile.mjs';

/**
 * The RetainNote on its server (src/retainnote/serve.mjs): its parts put together, the
 * files of articles and 小程序 served, and its API (src/retainnote/server/routes/,
 * every request checked in src/retainnote/server/api.mjs).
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
	const say = (what) => process.stderr.write(`[retainnote] ${new Date().toISOString()} 服务器要退出：${what}\n`); // i18n-ignore: developer log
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

function deferred() {
	let resolve;
	const promise = new Promise((done) => { resolve = done; });
	return { promise, resolve };
}

export default function retainnoteDev({ site, builds, desktopReview } = {}) {
	return {
		name: 'local-article-retainnote',
		apply: 'serve',
		// The editor is hundreds of modules: made ready when the server starts, not when the RetainNote is first opened.
		// apps/ is the apps' own: a page app is reloaded in its window when its files change (below), a project app by its
		// own server; the RetainNote's page is not reloaded for them (an .html outside its modules would reload it all).
		// .retainnote-cache/ is the RetainNote's own (the last good version's copy among it), not its source.
		config: () => ({ server: { warmup: { clientFiles: ['./src/retainnote/main.ts'] }, watch: { ignored: ['**/apps/**', '**/app-data/**', '**/.retainnote-cache/**'] } } }),
		// A plugin's file that nothing imports any more (its plugin was removed, and now it is written
		// again) is no dead end that would load the page again: the plugins' list (src/retainnote/plugin-modules.ts)
		// takes it in, and the RetainNote puts the plugin in without loading the page (src/retainnote/plugins.ts).
		// (Vite 8's hook for this: handleHotUpdate is not told of files made or removed.)
		hotUpdate({ file, modules }) {
			if (this.environment.name !== 'client' || !file.startsWith(resolve(this.environment.config.root, 'plugins') + sep)) return;
			return modules.filter((module) => module.importers.size > 0 || module.isSelfAccepting);
		},
		async configureServer(server) {
			sayWhyItEnds();
			// Browser tests point the RetainNote at a copy of their fixtures instead of blog/.
			const testBlogRoot = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : null;
			// The author's notes (blog/, apps/, chats/, templates/, settings…), the code being here (notes-root.mjs).
			const notes = notesRoot(server.config.root);
			const blogRoot = retainnoteBlogRoot(server.config.root);
			// A fresh notes folder (a bundled app's first run) has no blog/ yet: make it, or the watcher and the
			// repositories below fail on a folder that is not there.
			mkdirSync(blogRoot, { recursive: true });
			const history = new ArticleHistory(blogRoot);
			// What the RetainNote rewrites in other pages (links that follow a page) is kept as a version first; links
			// follow a title once it has stayed a few seconds as typed.
			// 书签 in the margin (reading-bookmarks.mjs): kept in the settings, following an article renamed.
			const readingBookmarks = new ReadingBookmarks(retainnoteSettingsFile(server.config.root));
			// Search looks in the pages' words kept in the notes' .retainnote-cache/ (the browser tests': beside their blog/).
			const articles = new ArticleRepository(blogRoot, { keep: (slug, source) => history.keep(slug, source, 'before-change'), retitleAfter: 3000, searchCache: textIndexFile(testBlogRoot ?? notes), renamed: (from, to) => Promise.all([readingBookmarks.renamed(from, to), backups.renamed(from, to), toReview.renamed(from, to)]) });
			const files = new FileRepository(blogRoot);
			const codeFiles = new CodeFilePreviews(files);
			// Removed files wait here, outside blog/ and ignored by git, until someone empties it.
			const manager = new ArticleFileManager(blogRoot, {
				trashRoot: testBlogRoot ? resolve(testBlogRoot, TRASH_FOLDER) : resolve(notes, TRASH_FOLDER),
			});
			const articleFiles = new ArticleFiles(articles, manager);
			// Page templates: the notes' templates/; the browser tests' beside their copy of blog/.
			const templates = ArticleTemplates.forNotes(notes, testBlogRoot);
			const articleGit = new ArticleGit(blogRoot);
			const library = new ArticleLibrary(blogRoot, articles);
			const watcher = new BlogWatcher(blogRoot);
			// Only the pages changed are read again for the next search; ready (from what was kept) before the first.
			const unwatchText = articles.textIndex.watch(watcher);
			void articles.textIndex.refresh().catch((error) => console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`));
			// A page put under another by someone else (an AI editing its file): a page block for it there, as when it is
			// moved in the RetainNote.
			let stopped = false;
			let unfollow = () => {};
			// What an article was before an AI (or anything else) changed it on disk, kept whether it is open or not. Not for
			// the browser tests: each puts its article back from outside, and would find the last test's text kept.
			// 待看 (to-review.mjs): the pages an AI made or changed, till the author has looked at them; kept beside the
			// conversations (chats/to-review.json, out of git), nothing written into the pages. Those changed outside
			// RetainNote (an AI in the terminal, retainnote, MCP) told by the backups; the AI panel's by its turns (assemble.mjs).
			const toReview = new ToReview({ file: resolve(chatsRootOf(blogRoot), 'to-review.json'), blogRoot });
			const backups = new DiskBackups(blogRoot, history, watcher, { outside: (slug, files) => void toReview.touched(slug, { files, by: { outside: true } }).catch(() => {}) });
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
					if (written.length) articles.followParents(written).catch((error) => console.warn(`[retainnote] ${error instanceof Error ? error.message : error}`));
				});
			});
			// The author's own folder of files (资料库), chosen once and kept outside git; the browser tests bring their own.
			const testDriveRoot = ownEnv('DRIVE_DIR') ? resolve(ownEnv('DRIVE_DIR')) : null;
			const settingsFile = retainnoteSettingsFile(server.config.root);
			const drive = new Drive({
				settingsFile,
				fixedRoot: testDriveRoot,
				forbidden: [server.config.root, notes, blogRoot],
			});
			// The drive's words, for search and for an AI to read: `.retainnote-text/` in the drive.
			const driveText = new DriveText(drive);
			const terminals = new TerminalHost(resolve(server.config.root, 'tools', 'retainnote-terminal'));
			// What the project's plugins do on this server (plugins/*/server.mjs): their API, under /api/retainnote/plugins/.
			const privateRoot = testBlogRoot ?? notes;
			// The words of the files attached to the pages (img/, assets/), for ⌘K: read once something is searched for.
			const articleFilesText = new ArticleFilesText(blogRoot, articleFilesTextFolder(privateRoot));
			// Those turned off in the RetainNote (插件) are not applied.
			const pluginSettings = new PluginSettings(settingsFile);
			// Which large model the RetainNote asks (AI 设置); its key stays on this machine.
			const aiSettings = new AiSettings(settingsFile);
			const agentSettings = new AgentSettings(settingsFile);
			// 小程序: the tools of the notes' apps/ and the RetainNote's own (代码库, 图片库…), each in a floating window.
			const appsFolder = resolve(notes, 'apps');
			const builtInApps = resolve(server.config.root, 'apps');
			const miniApps = new MiniApps(appsFolder, { builtIn: builtInApps });
			const appData = new AppData(resolve(privateRoot, 'app-data'));
			// Those that are projects of their own, each run by its own development server (docs/apps-design.md).
			const projectApps = new ProjectApps({ env: () => programEnv(null, null) });
			// Their code as it was before an AI changed it, in the RetainNote's cache (out of git).
			const appCheckpoints = new AppCheckpoints(codeCache(server.config.root, 'app-checkpoints'));
			const appPackages = new AppPackages(resolve(privateRoot, 'app-packages'));
			const tasks = new Tasks({
				stateFile: resolve(privateRoot, '.retainnote-cache', 'tasks.json'),
				warn: (message) => server.config.logger.warn(`[retainnote] ${message}`),
			});
			const tasksReady = tasks.ready;
			// How long this process's event loop is held up, and by what (loop-delay.mjs): `npm run retainnote:loop-delay`.
			// The AI's own process measures its own; here, the AI too when it runs here.
			// Not without a server of its own (Vite in middleware mode, a test of the routes): nothing would stop it.
			let aiHereToo = null;
			const loop = server.httpServer ? watchLoop({
				name: 'main',
				file: cacheFolder(privateRoot, 'loop-delay-main.jsonl'),
				// RETAINNOTE_LOOP_PROFILE=1: each stall put down to the functions it was spent in too (loop-profile.mjs).
				profile: ownEnv('LOOP_PROFILE') === '1' ? cpuSampler({ root: server.config.root }) : null,
				context: () => ({
					tasks: tasks.list().filter((task) => task.state === 'running').length,
					...(aiHereToo ? { answering: aiHereToo() } : {}),
				}),
			}) : null;
			/** Where this server is, once it listens. */
			const ownUrl = () => {
				const address = server.httpServer?.address();
				if (!address || typeof address !== 'object') return null;
				const host = address.family === 'IPv6' ? `[${address.address === '::' ? '::1' : address.address}]` : address.address === '0.0.0.0' ? '127.0.0.1' : address.address;
				return `http://${host}:${address.port}/`;
			};
			// The environment of a program the RetainNote runs for an AI (program-env.mjs).
			const programEnv = programEnvOf({ projectRoot: server.config.root, notes, blogRoot, url: ownUrl });
			// The AI: the panel's conversations and all around them (server/ai/assemble.mjs), begun once the server listens.
			const localeSettings = new LocaleSettings(settingsFile);
			const appearanceSettings = new AppearanceSettings(settingsFile);
			// What follows the author from device to device: the starred models, the left column, each conversation's unsent words.
			const authorPrefs = new AuthorPrefs({ settingsFile, draftsFile: resolve(chatsRootOf(blogRoot), 'drafts.json') });
			// Who has the RetainNote open now (this machine's windows, other devices) and what each looks at.
			const devicesHere = new DevicesHere();
			const embeddingSettings = new EmbeddingSettings(settingsFile);
			const capabilitySettings = new CapabilitySettings(settingsFile);
			const disabledCapabilities = await capabilitySettings.disabled();
			const appsDeferred = deferred();
			const extensionsDeferred = deferred();
			const startupReady = { tasks: tasksReady, apps: appsDeferred.promise, ruleExtensions: extensionsDeferred.promise };
			const warnAi = (message) => server.config.logger.warn(`[retainnote] ${message}`);
			// The title of an article, as its page says it (a plugin's notice).
			const articleTitle = async (slug) => articleSummary(await readFile(articleBundlePaths(blogRoot, slug).markdown, 'utf8'), '').title || null;
			// 代码仓库: the RetainNote's own (repos/ beside blog/) and those of this machine added; the browser tests' own,
			// and no home of the author's looked through for them.
			const repositories = new Repositories({ ownRoot: reposRootOf(blogRoot), settingsFile, home: testBlogRoot ? `${blogRoot}-home` : undefined });
			// What the AIs (and the 小程序, plugins, MCP) may use of the RetainNote, each use kept in the audit; whether the
			// author lets one be used, asked of the AI (its conversation's 允许/拒绝 card), once it is made.
			const capabilityAudit = new CapabilityAudit(resolve(dirname(settingsFile), '.retainnote-cache', 'capability-audit.jsonl'));
			let approveCapability = () => false;
			const capabilities = new CapabilityRegistry({
				disabled: disabledCapabilities,
				audit: (event) => capabilityAudit.record(event),
				approve: (request) => approveCapability(request),
			});
			// What the AI uses of the rest (ai/assemble.mjs's MainSide): only this, so that it can be asked across processes.
			const agentSkills = new AgentSkills(resolve(dirname(settingsFile), '.retainnote-skills.json'), capabilities);
			await agentSkills.load().catch(() => warnAi('未能加载技能库'));
			const mainSide = {
				capabilities,
				programEnv,
				articles,
				articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory,
				repositories,
				toReview,
				drive,
			};
			// The AI: in a process of its own (agent-process/launcher.mjs: the main side started again, its conversations go
			// on), unless RETAINNOTE_AI_PROCESS=0, or there is no HTTP server (Vite in middleware mode, a test of the
			// routes): here, as before (ai/assemble.mjs). Either way the main side has only its AiSide (`ai`): the same
			// calls, asked across processes or not.
			const aiHere = ownEnv('AI_PROCESS') === '0' || !server.httpServer;
			let inProcess = null;
			if (aiHere) {
				const [{ assembleAi }, { assembleNotify }] = await Promise.all([
					import('../retainnote/server/ai/assemble.mjs'),
					import('../retainnote/server/notify/assemble.mjs'),
				]);
				const notices = (shared) => assembleNotify({ projectRoot: server.config.root, blogRoot, settingsFile, testing: Boolean(testBlogRoot), warn: warnAi, ...shared });
				inProcess = assembleAi({ projectRoot: server.config.root, blogRoot, settingsFile, testing: Boolean(testBlogRoot), agentSettings, aiSettings, localeSettings, appearanceSettings, pluginSettings, embeddingSettings, notices, warn: warnAi, main: mainSide });
			}
			const aiProcess = aiHere ? null : agentProcess({
				projectRoot: server.config.root,
				privateRoot,
				testing: Boolean(testBlogRoot),
				mainUrl: ownUrl,
				main: { capabilities, articles, repositories, toReview, appearanceSettings },
				warn: warnAi,
			});
			const ai = inProcess ?? aiProcess.aiSide;
			if (inProcess) aiHereToo = () => inProcess.parts.conversations.live().filter((summary) => summary.state === 'running').length;
			// Only --desktop-review owns this channel. On Windows the pipe isn't a
			// FIFO, and Electron's preloaded EOF listener terminates this process
			// synchronously. Record the quit first, while the agent can still see it.
			if (aiProcess && desktopReview && !process.stdin.isTTY) {
				process.stdin.prependOnceListener('end', () => aiProcess.quitting());
			}
			approveCapability = ai.approveCapability;
			const appCapabilities = new AppCapabilities(capabilities, { miniApps, projectApps, appData });
			const syncApp = (id, app) => {
				try {
					appCapabilities.sync(id, app);
				} catch (error) {
					server.config.logger.warn(`[retainnote] ${error instanceof Error ? error.message : error}`);
				}
			};
			const ruleExtensions = new RuleExtensions(capabilities, resolve(privateRoot, '.retainnote-rule-extensions'));
			const restoreExtensions = () => ruleExtensions.restore().catch((error) => server.config.logger.warn(`[retainnote] ${error.message}`));
			server.httpServer?.once('listening', () => void (inProcess ? inProcess.start() : aiProcess.start()));
			// An AI's watch_page (timer-tools.mjs): told of the pages changed, whoever changed them.
			const unwatchForAi = watcher.subscribe((changes) => void Promise.resolve(ai.pagesChanged(changes, () => articles.list())).catch((error) => server.config.logger.warn(`[retainnote] ${error instanceof Error ? error.message : error}`)));
			server.httpServer?.on('close', () => unwatchForAi());
			server.httpServer?.once('listening', () => {
				void restoreExtensions().finally(() => extensionsDeferred.resolve());
				void Promise.all([miniApps.list(), appPackages.list()]).then(([apps, packages]) => {
					if (stopped) return;
					for (const app of [...apps, ...packages]) syncApp(app.id, app);
				}).catch((error) => server.config.logger.warn(`[retainnote] app capabilities: ${error instanceof Error ? error.message : error}`)).finally(() => appsDeferred.resolve());
			});
			const plugins = pluginSettings.disabled().then((disabled) => serverKernel(server.config.root, {
				projectRoot: server.config.root,
				jobProgram: (original) => updateBackend.program(original),
				blogRoot,
				settingsFile,
				privateFile: (name) => resolve(privateRoot, name),
				testing: Boolean(testBlogRoot),
				files: { articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory, inside: resolveInside, writeText: atomicWriteText },
				logger: server.config.logger,
				// What a plugin tells the author of itself (a calculation over: plugins/job), as the RetainNote's other notices.
				notify: (notice) => ai.notify(notice),
				articleTitle,
			}, { warn: (message) => server.config.logger.warn(`[retainnote] ${message}`), disabled, capabilities: capabilities }));
			// A page app's file changed: its windows load it again (a project app's own server does that for it).
			const changedApps = new Map();
			const appListeners = new Set();
			const appChanges = { subscribe: (listener) => (appListeners.add(listener), () => appListeners.delete(listener)) };
			const appsWatchers = [];
			const refreshApp = (id) => {
				if (!id) return;
				clearTimeout(changedApps.get(id));
				changedApps.set(id, setTimeout(() => {
					changedApps.delete(id);
					void appsDeferred.promise.then(() => miniApps.get(id)).then((app) => {
						syncApp(id, app);
						if (app?.kind === 'page') for (const listener of appListeners) listener(id);
					}).catch((error) => server.config.logger.warn(String(error)));
				}, 150));
			};
			const watchApps = (folder) => {
				try {
					const appsWatcher = watch(folder, { recursive: true }, (_event, name) => refreshApp(String(name ?? '').split(sep, 1)[0]));
					appsWatcher.unref?.();
					// The folder gone, or the Mac out of watches (EMFILE): the apps no longer followed, the server kept going.
					appsWatcher.on('error', (error) => {
						appsWatcher.close();
						server.config.logger.warn(String(error));
					});
					appsWatchers.push(appsWatcher);
					return true;
				} catch (error) {
					if (error.code !== 'ENOENT') server.config.logger.warn(String(error));
					return false;
				}
			};
			for (const folder of new Set([appsFolder, builtInApps])) {
				if (watchApps(folder) || folder !== appsFolder) continue;
				// A new notes folder can acquire its first apps directory after startup.
				const parent = watch(notes, (_event, name) => {
					if (name !== 'apps' || !watchApps(folder)) return;
					parent.close();
					void miniApps.list().then((apps) => {
						for (const app of apps) refreshApp(app.id);
					}).catch((error) => server.config.logger.warn(String(error)));
				});
				parent.unref?.();
				parent.on('error', () => parent.close());
				appsWatchers.push(parent);
			}
			// A project app's development server's live line (its HMR), under its address.
			server.httpServer?.on('upgrade', (request, socket, head) => {
				const id = (request.url ?? '').match(/^\/retainnote-apps\/([^/?]+)\//u)?.[1];
				const port = id ? projectApps.port(decodePathComponent(id)) : null;
				if (port) forwardUpgrade(request, socket, head, port);
			});
			server.httpServer?.on('close', () => {
				appsDeferred.resolve();
				extensionsDeferred.resolve();
				for (const appsWatcher of appsWatchers) appsWatcher.close();
				for (const timer of changedApps.values()) clearTimeout(timer);
				projectApps.closeAll();
				appPackages.close();
				watcher.close();
				terminals.close();
				if (inProcess) inProcess.stop();
				else aiProcess.stop();
				loop?.flush();
				loop?.stop();
				// What runs in the background stops with the server (an AI left alone would go on writing).
				for (const task of tasks.list()) if (task.state === 'running') tasks.cancel(task.id);
				void tasks.flush();
				void plugins.then((kernel) => kernel.dispose());
				void remote.stop();
			});
			// A plugin's file made or removed: what Vite kept of it is forgotten, so that one written again where one was is read anew.
			const pluginsFolder = resolve(server.config.root, 'plugins') + sep;
			const refreshServerPlugin = (file) => {
				if (!file.startsWith(pluginsFolder) || !/^[^/]+\/server\.mjs$/u.test(file.slice(pluginsFolder.length))) return;
				void plugins.then((kernel) => kernel.refresh()).catch((error) => server.config.logger.warn(`[plugins] ${error.message}`));
			};
			const forgetPluginFile = (file) => {
				if (!file.startsWith(pluginsFolder)) return;
				const graph = server.environments?.client?.moduleGraph ?? server.moduleGraph;
				for (const module of graph?.getModulesByFile(file) ?? []) graph.invalidateModule(module, new Set(), Date.now(), true);
			};
			server.watcher?.on('add', forgetPluginFile);
			server.watcher?.on('unlink', forgetPluginFile);
			server.watcher?.on('add', refreshServerPlugin);
			server.watcher?.on('change', refreshServerPlugin);
			server.watcher?.on('unlink', refreshServerPlugin);

			// Load publishing plugins only when indexing code or checking a page. Even the
			// first index needs the actual fences (a molecule or job is not source code).
			const notesIndex = new NotesIndex(blogRoot, {
				fences: () => import('../retainnote/server/articles/markdown-pipeline.mjs').then((pipeline) => pipeline.blockFences, () => []),
			});
			// 其他设备访问: a door of its own for the author's other devices, off unless turned on (remote-access.mjs). The browser
			// tests' on a port the system gives and on this machine only.
			const remote = new RemoteAccess({
				settingsFile,
				folder: resolve(privateRoot, '.retainnote-cache', 'remote'),
				target: () => server.httpServer?.address()?.port ?? null,
				// Open: the RetainNote built for the devices to come (client-build.mjs), before the first one asks.
				opened: () => builds?.want(),
				...(testBlogRoot ? { port: 0, listenHost: '127.0.0.1' } : {}),
			});
			server.httpServer?.once('listening', () => void remote.resume().catch((error) => server.config.logger.warn(`[retainnote] ${error instanceof Error ? error.message : error}`)));
			// 按意思搜: the notes, the drive's words and the conversations, given vectors by the model of 设置 › AI › 按意思搜 (none
			// set: nothing done), in the background, kept in the notes' .retainnote-cache/ (the browser tests' beside their blog/).
			const semantic = new SemanticIndex({
				file: semanticIndexFile(privateRoot),
				settings: embeddingSettings,
				blogRoot,
				chatsRoot: chatsRootOf(blogRoot),
				driveText,
				warn: (message) => server.config.logger.warn(`[retainnote] ${message}`),
			});
			const browserBridgeUrl = ownEnv('BROWSER_BRIDGE_URL');
			const browserBridgeToken = ownEnv('BROWSER_BRIDGE_TOKEN');
			if (browserBridgeUrl && browserBridgeToken) {
				capabilities.register(createElectronBrowserCapability({ url: browserBridgeUrl, token: browserBridgeToken }));
			} else {
				capabilities.register(createBrowserCapability());
			}
			// The page the author has open, as the RetainNote's page says (an AI asks it by /pages/open).
			const openPage = new OpenPage({ articles, blogRoot, articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory });
			capabilities.register(createPagesCapability(articles, createRetainNoteOps({ root: server.config.root, site }), openPage));
			const updateBackend = createUpdateBackend({
				capabilities, aiProcess, warn: warnAi,
				runtime: {
					semantic,
					tasks,
					loops: async () => [loop?.describe(), ...(aiProcess ? [await aiProcess.loop()] : [])].filter(Boolean),
				},
			});
			Object.assign(server, { updateBackend });
			server.httpServer?.once('close', () => void updateBackend.dispose());
			// 改装: changes to the RetainNote itself (by an AI of its panel, or by hand), kept beside its code, out of git
			// (RETAINNOTE_MODS_DIR elsewhere: the browser tests' are their own root's); each change a version, undoable.
			const mods = new Mods({ root: modsRoot(server.config.root), warn: (message) => server.config.logger.warn(`[retainnote] ${message}`) });
			capabilities.register(createModsCapability({ mods }));
			const unfollowMods = mods.follow();
			server.httpServer?.on('close', () => void unfollowMods.then((stop) => stop()));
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

			// 实时协同（试验）: the pages open with it on share one document per page (server/collab/), by a WebSocket on this
			// port; kept in the notes' .retainnote-cache/collab (the browser tests': beside their blog/).
			const liveArticles = new LiveArticles({
				folder: resolve(privateRoot, '.retainnote-cache', 'collab'),
				snapshot: (slug) => articles.snapshot(slug),
				watcher,
				log: (message) => server.config.logger.warn(message),
			});
			server.httpServer?.on('upgrade', (request, socket, head) => liveArticles.upgrade(request, socket, head));
			server.httpServer?.on('close', () => void liveArticles.close());

			const sharing = new ShareHub({
				articles, history, site, watcher, root: server.config.root, localOnly: Boolean(testBlogRoot),
				folder: resolve(privateRoot, '.retainnote-cache', 'page-sharing'),
				client: builds?.fixed ? builds.folder : null,
			});
			server.httpServer?.on('upgrade', (request, socket, head) => sharing.upgrade(request, socket, head));
			server.httpServer?.once('listening', () => void sharing.resume().catch(error => server.config.logger.warn(error.message)));
			server.httpServer?.on('close', () => void sharing.close());

			// 数据库 (databases.mjs), one for the routes and AI 列 (ai-columns.mjs: a column whose cells the cheap model fills,
			// again by itself once a row changes; the browser tests' only of a model on this machine).
			const databases = new Databases({ articles, history, site });
			const aiColumns = new AiColumns({ databases, articles, settingsFile, localOnly: Boolean(testBlogRoot), cheap: { ask: askCheap, ready: cheapReady, noneSaid: noCheapSaid } });
			const unwatchAiColumns = aiColumns.watch(watcher);
			server.httpServer?.on('close', () => unwatchAiColumns());

			const api = retainnoteApi({
				startupReady,
				site,
				projectRoot: server.config.root,
				notesRoot: notes,
				blogRoot,
				testing: { blog: Boolean(testBlogRoot), drive: Boolean(testDriveRoot) },
				articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory,
				programEnv,
				articles,
				openPage,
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
				articleFilesText,
				terminals,
				tasks,
				miniApps,
				appPackages,
				appData,
				projectApps,
				appCapabilities,
				appCheckpoints,
				pluginSettings,
				localeSettings,
				appearanceSettings,
				authorPrefs,
				devicesHere,
				readingBookmarks,
				aiSettings,
				agentSettings,
				// The AI's own parts for its routes, when it is here; in its own process, its routes are its (passed on to it).
				...(inProcess ? { ...inProcess.parts, aiRoutesHere: true } : { onPageStarted: ai.onPageStarted, aiRoutesHere: false }),
				aiEvents: ai.events,
				aiSide: ai,
				capabilities,
				capabilityAudit,
				capabilitySettings,
				agentSkills,
				ruleExtensions,
				desktopReview,
				toReview,
				plugins,
				notesIndex,
				repositories,
				remote,
				semantic,
				mods,
				liveArticles,
				sharing,
				databases,
				aiColumns,
			});

			server.middlewares.use(async (request, response, next) => {
				trackRequest(loop, request, response);
				// The AI's process: its calls to the main side, and the AI's addresses, passed on to it.
				if (aiProcess && (await aiProcess.handle(request, response))) return;
				const rawPathname = (request.url ?? '/').split('?', 1)[0];
				// A 小程序's files, for its frame: the RetainNote's own origin, not sandboxed (the author's own tools).
				const appFileMatch = rawPathname.match(/^\/retainnote-apps\/([^/]+)\/(.*)$/u);
				if (appFileMatch) {
					// Only to the RetainNote's own pages (its frames, the app's own files) and to the author typing the address:
					// not sandboxed, an app opened by another site would act as the RetainNote.
					const site = request.headers['sec-fetch-site'];
					if (site && site !== 'same-origin' && site !== 'none') return sendJson(response, 403, { error: t('小程序只能在 RetainNote 里打开') });
					const id = decodePathComponent(appFileMatch[1]);
					const tail = appFileMatch[2];
					// The notes' Inter for an app's page (mini-apps.mjs's injected style): one file, from the
					// package the host itself loads it through; absent (a bundled app), the stack falls back.
					if (id === 'fonts' && tail === 'inter-latin-wght-normal.woff2') {
						try {
							const body = await readFile(resolve(server.config.root, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));
							response.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
							return response.end(body);
						} catch {
							return sendJson(response, 404, { error: t('没有这个字体') });
						}
					}
					await appsDeferred.promise;
					if ((tail === 'api' || tail.startsWith('api/')) && (projectApps.ownsBackend(id) || (await miniApps.get(id))?.managedBackend)) {
						const port = projectApps.backendPort(id);
						if (!port) return sendJson(response, 503, { error: t('这个应用的后端暂不可用') });
						const path = tail.slice(3) || '/';
						return proxyToApp(request, response, port, path + (request.url ?? '').slice(rawPathname.length));
					}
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
