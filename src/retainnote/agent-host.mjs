import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';

import { AgentSettings } from './server/ai/agent-settings.mjs';
import { AiSettings } from './server/ai/ai-settings.mjs';
import { aiSideMethods } from './server/ai/ai-side-rpc.mjs';
import { assembleAi } from './server/ai/assemble.mjs';
import { mainSideClient } from './server/ai/main-side-client.mjs';
import { callContexts, remoteRegistry } from './server/ai/remote-registry.mjs';
import { agentHostFile, aiCodeVersion, running } from './server/agent-host-file.mjs';
import { RetainNoteApi } from './server/api.mjs';
import { AppearanceSettings } from './server/appearance-settings.mjs';
import { retainnoteBlogRoot } from './server/articles/page-version.mjs';
import { reviveCapabilityError } from './server/capabilities/remote-package.mjs';
import { Drive } from './server/drive/drive.mjs';
import { LocaleSettings, retainnoteSettingsFile } from './server/locale-settings.mjs';
import { notesRoot } from './server/notes-root.mjs';
import { assembleNotify } from './server/notify/assemble.mjs';
import { trackRequest, watchLoop } from './server/loop-delay.mjs';
import { cpuSampler } from './server/loop-profile.mjs';
import { cacheFolder, ownEnv } from './server/own-names.mjs';
import { PluginSettings } from './server/plugin-settings.mjs';
import { aiSideRoutes } from './server/routes/ai-index.mjs';
import { RPC_HEADER, rpcClient, rpcServer, sameToken } from './server/rpc.mjs';
import { EmbeddingSettings } from './server/semantic/embedding-settings.mjs';

/**
 * The AI's process (docs/plans/agent-process.md): the AI panel's conversations and all around them (ai/assemble.mjs),
 * apart from the main side (src/retainnote/serve.mjs), so the main side can be started again without the conversations
 * being cut off. Started by the main side (agent-process/launcher.mjs), on this machine only:
 *
 *     node src/retainnote/agent-host.mjs
 *
 * with RETAINNOTE_AGENT_HOST_ROOT (the code's folder) and RETAINNOTE_AGENT_HOST_MAIN (`{ url, token, pid, quitFile }`:
 * where the main side is, and the file it writes as RetainNote.app quits: none for a browser test's, whose AI goes with
 * its server).
 *
 * It answers the AI's addresses (routes/ai-index.mjs) as the main side passes them on, and the main side's calls
 * (ai/ai-side-rpc.mjs), each with its token; it says where it is in agent-host.json. The main side gone: if it said
 * RetainNote.app quit (its quit file), this goes too; else it is being started again, and this waits for the next one,
 * a while (as long as a conversation is at work).
 */

/** The main side gone without saying RetainNote.app quit: waited for this long, longer while a conversation is at work. */
const MAIN_AWAY = 10 * 60_000;
/** How often the main side is looked at. */
const LOOK_EVERY = 2000;

const projectRoot = resolve(ownEnv('AGENT_HOST_ROOT') ?? process.cwd());
const testBlogRoot = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : null;
const testDriveRoot = ownEnv('DRIVE_DIR') ? resolve(ownEnv('DRIVE_DIR')) : null;
const notes = notesRoot(projectRoot);
const blogRoot = retainnoteBlogRoot(projectRoot);
const settingsFile = retainnoteSettingsFile(projectRoot);
const privateRoot = testBlogRoot ?? notes;
const warn = (message) => console.warn(`[retainnote ai] ${message}`);

/** Where the main side is: told at the start, and by each main side started again (`hello`). */
let mainAt = null;
try {
	mainAt = JSON.parse(ownEnv('AGENT_HOST_MAIN') ?? 'null');
} catch {
	mainAt = null;
}
const main = rpcClient(() => mainAt, { patience: 60_000, revive: reviveCapabilityError });

const token = randomUUID();
const version = ownEnv('AGENT_HOST_RELEASE') || aiCodeVersion(projectRoot);
let ai = null;
const contexts = callContexts({ conversations: { get: (id) => ai.parts.conversations.get(id) } });
const registry = remoteRegistry(main, contexts);
const drive = new Drive({ settingsFile, fixedRoot: testDriveRoot, forbidden: [projectRoot, notes, blogRoot] });
const mainSide = mainSideClient(main, { capabilities: registry, projectRoot, notes, blogRoot, mainUrl: () => mainAt?.url ?? null, drive });
const agentSettings = new AgentSettings(settingsFile);
const aiSettings = new AiSettings(settingsFile);
// A write or undo in this process cannot reach the other process's SSE subscribers directly.
// Send only an invalidation. The server reads the committed revision from its own settings file.
const appearanceSettings = new AppearanceSettings(settingsFile);
appearanceSettings.subscribe(() => {
	void main.call('appearance.changed').catch(() => warn('外观设置已保存，主窗口暂未收到更新'));
});
ai = assembleAi({
	projectRoot,
	blogRoot,
	settingsFile,
	testing: Boolean(testBlogRoot),
	agentSettings,
	aiSettings,
	localeSettings: new LocaleSettings(settingsFile),
	appearanceSettings,
	pluginSettings: new PluginSettings(settingsFile),
	embeddingSettings: new EmbeddingSettings(settingsFile),
	notices: (shared) => assembleNotify({ projectRoot, blogRoot, settingsFile, testing: Boolean(testBlogRoot), warn, ...shared }),
	warn,
	main: mainSide,
});

// How long this process's event loop is held up, and by what (loop-delay.mjs): `npm run retainnote:loop-delay`.
const loop = watchLoop({
	name: 'ai',
	file: cacheFolder(privateRoot, 'loop-delay-ai.jsonl'),
	profile: ownEnv('LOOP_PROFILE') === '1' ? cpuSampler({ root: projectRoot }) : null,
	context: () => ({ answering: ai.parts.conversations.live().filter((summary) => summary.state === 'running').length }),
});

// The AI's addresses, as the main side passes them on (with this process's token).
const api = new RetainNoteApi();
aiSideRoutes(api, /** @type {any} */ ({
	projectRoot,
	notesRoot: notes,
	blogRoot,
	testing: { blog: Boolean(testBlogRoot), drive: Boolean(testDriveRoot) },
	agentSettings,
	aiSettings,
	capabilities: registry,
	articles: mainSide.articles,
	articleFolder: mainSide.articleFolder,
	repositories: mainSide.repositories,
	...ai.parts,
}));

let stopping = false;
let pendingWrites = 0;
const file = agentHostFile(privateRoot);
function shutdown(why) {
	if (stopping) return;
	stopping = true;
	warn(`stopping: ${why}`);
	try {
		if (JSON.parse(readFileSync(file, 'utf8')).pid === process.pid) rmSync(file);
	} catch {
		// Not there, or another's.
	}
	loop.flush();
	loop.stop();
	try {
		ai.stop();
	} catch (error) {
		warn(String(error));
	}
	server.close();
	setTimeout(() => process.exit(0), 1500).unref();
}

const side = aiSideMethods({ ai, registry, contexts, pages: () => mainSide.articles.list() });
const rpc = rpcServer({
	token,
	methods: {
		...side.methods,
		/** A main side (started again) says where it is: what this registered, registered with it again. */
		hello: async (at) => {
			mainAt = at;
			await registry.registerAgain();
			return { pid: process.pid, version };
		},
		loop: () => loop.describe(),
		health: () => ({
			pid: process.pid, version, mainPid: mainAt?.pid ?? null, live: ai.parts.conversations.live().length,
			// The health POST itself is counted. This is a preflight only. Actual
			// shutdown still checks for new work after the owner disappears.
			canQuit: !stopping && pendingWrites === 1 && ai.parts.conversations.canReplaceHost(),
		}),
		// The idle check and shutdown run in one event-loop turn here in the
		// writer process. A separate health request followed by shutdown races
		// with the next user prompt, permission or scheduled task.
		shutdownIfIdle: (owner) => {
			if (stopping || owner !== mainAt?.pid || pendingWrites || !ai.parts.conversations.canReplaceHost()) return false;
			shutdown('agent update');
			return true;
		},
		shutdown: (why) => {
			setImmediate(() => shutdown(why ?? 'asked'));
			return true;
		},
	},
	streams: side.streams,
});

const server = createServer((request, response) => {
	if (stopping) {
		response.writeHead(503);
		return response.end();
	}
	if (request.method !== 'GET' && request.method !== 'HEAD' && !request.url?.startsWith('/rpc-stream/')
		&& request.url !== '/rpc/shutdownIfIdle') {
		pendingWrites++;
		response.once('close', () => { pendingWrites--; });
	}
	trackRequest(loop, request, response);
	void (async () => {
		if (await rpc(request, response)) return;
		// The AI's addresses: only as the main side passes them on.
		if (!sameToken(request.headers[RPC_HEADER], token)) {
			response.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
			return response.end(JSON.stringify({ error: 'RetainNote 的 AI 进程只接主进程转来的请求' })); // i18n-ignore: never shown to the author
		}
		if (!(await api.handle(request, response))) {
			response.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
			response.end(JSON.stringify({ error: 'RetainNote API 不存在' })); // i18n-ignore: never shown to the author
		}
	})().catch((error) => {
		warn(error instanceof Error ? error.stack ?? error.message : String(error));
		if (!response.headersSent) response.writeHead(500);
		response.end();
	});
});
server.listen(0, '127.0.0.1', () => {
	const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, JSON.stringify({ pid: process.pid, url: `http://127.0.0.1:${port}/`, token, version }), { mode: 0o600 });
	ai.start();
	console.log(`RetainNote AI: http://127.0.0.1:${port}/ (pid ${process.pid})`);
});

// The main side looked at: gone as RetainNote.app quit, or gone too long, this goes too.
let awaySince = null;
setInterval(() => {
	if (stopping || !mainAt) return;
	if (running(mainAt.pid)) {
		awaySince = null;
		return;
	}
	// A browser test's: it goes with its server.
	if (!mainAt.quitFile) return shutdown('the main side ended');
	try {
		if (readFileSync(mainAt.quitFile, 'utf8') === String(mainAt.pid)) {
			if (pendingWrites || !ai.parts.conversations.canReplaceHost()) return;
			rmSync(mainAt.quitFile, { force: true });
			return shutdown('RetainNote.app quit');
		}
	} catch {
		// No marker on a server restart. A new main may also have cleared it.
	}
	awaySince ??= Date.now();
	const atWork = ai.parts.conversations.live().some((summary) => summary.state === 'running' || summary.state === 'starting');
	if (!atWork && Date.now() - awaySince > MAIN_AWAY) shutdown('the main side has been away too long');
}, LOOK_EVERY).unref();

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
