import { forwardAi } from '../agent-process/forward.live.mjs';
import { AgentSettings } from '../ai/agent-settings.mjs';
import { agentProcess } from '../agent-process/launcher.mjs';
import { askCheap, cheapReady, noCheapSaid } from '../ai/cheap-model.mjs';
import { AiSettings } from '../ai/ai-settings.mjs';
import { ownEnv } from '../own-names.mjs';
import { aiRoutes } from '../routes/ai.mjs';
import { aiSideRoutes } from '../routes/ai-index.mjs';

export const aiModule = {
	name: 'ai',
	handoff: {
		version: 1, forward: ['aiEvents'],
		acquire: acquireAi,
		methods: {
			aiProcess: ['loop', 'replace'], aiSide: ['conversation', 'turnOf'], cheap: ['ask', 'ready', 'noneSaid'],
		},
		functions: ['notify', 'onPageStarted'],
	},
	live: { forwardAi, aiSideRoutes },
	requires: [
		'projectRoot', 'notesRoot', 'testing', 'blogRoot', 'privateRoot', 'settingsFile', 'testBlogRoot',
		'httpServer', 'ownUrl', 'desktopReview', 'warn', 'capabilities', 'setApprovalHandler', 'programEnv',
		'articles', 'articleFolder', 'repositories', 'toReview', 'drive', 'watcher', 'localeSettings',
		'appearanceSettings', 'pluginSettings', 'embeddingSettings',
	],
	provides: [
		'aiSettings', 'agentSettings', 'aiEvents', 'answering', 'aiProcess', 'aiSide', 'notify',
		'onPageStarted', 'cheap',
	],
	install: installAi,
	routes: [
		{ register: aiRoutes, requires: ['articles', 'files', 'aiSettings', 'history'] },
	],
};

async function acquireAi({
	projectRoot, blogRoot, privateRoot, settingsFile, testBlogRoot, httpServer, ownUrl, desktopReview, warn,
	capabilities, setApprovalHandler, programEnv, articles, articleFolder, repositories, toReview, drive, watcher,
	localeSettings, appearanceSettings, pluginSettings, embeddingSettings,
}, life, previous) {
	// Which large model the RetainNote asks (AI 设置); its key stays on this machine.
	const aiSettings = previous?.aiSettings ?? new AiSettings(settingsFile);
	const agentSettings = previous?.agentSettings ?? new AgentSettings(settingsFile);
	// What the AI uses of the rest (ai/assemble.mjs's MainSide): only this, so that it can be asked across processes.
	const mainSide = { capabilities, programEnv, articles, articleFolder, repositories, toReview, drive };
	// The AI: in a process of its own (agent-process/launcher.mjs: the main side started again, its conversations go
	// on), unless RETAINNOTE_AI_PROCESS=0, or there is no HTTP server (Vite in middleware mode, a test of the
	// routes): here, as before (ai/assemble.mjs). Either way the main side has only its AiSide (`ai`): the same
	// calls, asked across processes or not.
	const aiHere = previous ? Boolean(previous.inProcess) : ownEnv('AI_PROCESS') === '0' || !httpServer;
	let inProcess = previous?.inProcess ?? null;
	if (aiHere && !inProcess) {
		const [{ assembleAi }, { assembleNotify }] = await Promise.all([
			import('../ai/assemble.mjs'),
			import('../notify/assemble.mjs'),
		]);
		const notices = (shared) => assembleNotify({ projectRoot, blogRoot, settingsFile, testing: Boolean(testBlogRoot), warn, ...shared });
		inProcess = assembleAi({ projectRoot, blogRoot, settingsFile, testing: Boolean(testBlogRoot), agentSettings, aiSettings, localeSettings, appearanceSettings, pluginSettings, embeddingSettings, notices, warn, main: mainSide });
	}
	const session = previous?.session ?? {};
	const aiProcess = aiHere ? null : agentProcess({
		projectRoot,
		privateRoot,
		testing: Boolean(testBlogRoot),
		mainUrl: ownUrl,
		main: { capabilities, articles, repositories, toReview, appearanceSettings },
		warn,
	}, session);
	const ai = inProcess ?? aiProcess.aiSide;
	const host = inProcess ?? aiProcess;
	life.onShutdown(() => host.stop());
	if (aiProcess) life.onClose(() => aiProcess.retire());
	if (aiProcess || !previous) life.onStart(() => host.start());
	life.onActive(() => setApprovalHandler(ai.approveCapability));
	// Only --desktop-review owns this channel. On Windows the pipe isn't a
	// FIFO, and Electron's preloaded EOF listener terminates this process
	// synchronously. Record the quit first, while the agent can still see it.
	if (aiProcess && desktopReview && !process.stdin.isTTY) {
		const quit = () => aiProcess.quitting();
		life.onActive(() => process.stdin.prependOnceListener('end', quit));
		life.onClose(() => process.stdin.off('end', quit));
	}
	// An AI's watch_page (timer-tools.mjs): told of the pages changed, whoever changed them.
	life.onActive(() => {
		const unwatchForAi = watcher.subscribe((changes) => void Promise.resolve(ai.pagesChanged(changes, () => articles.list())).catch((error) => warn(error instanceof Error ? error.message : String(error))));
		life.onClose(unwatchForAi);
	});
	// A change to several pages finished after a crash, but for a page changed since: whichever program finished it, the
	// author is told here, in 消息.
	life.onStart(() => {
		let telling = false;
		const tell = () => {
			// The AI's process may be long in answering: one at a time, else the same thing is said twice.
			if (telling) return;
			telling = true;
			void articles.tellInterrupted((notice) => ai.notify({ kind: 'ai-message', ...notice }))
				.catch((error) => warn(error instanceof Error ? error.message : String(error)))
				.finally(() => { telling = false; });
		};
		const looking = setInterval(tell, 30_000);
		looking.unref?.();
		life.onClose(() => clearInterval(looking));
		tell();
	});
	const answering = previous?.answering ?? (inProcess ? () => inProcess.parts.conversations.live().filter(summary => summary.state === 'running').length : null);
	return { session, aiSettings, agentSettings, aiProcess, ai, inProcess, answering };
}

function installAi({ projectRoot, notesRoot, blogRoot, testing, capabilities, articles, articleFolder, repositories }, life) {
	const { aiSettings, agentSettings, aiProcess, ai, inProcess, answering } = life.acquired;
	if (aiProcess) {
		life.use((request, response, path, live) => aiProcess.handle(request, response, live.forwardAi));
	} else {
		life.onRoutes((api, live) => live.aiSideRoutes(api, {
			projectRoot, notesRoot, blogRoot, testing, agentSettings, aiSettings,
			capabilities, articles, articleFolder, repositories, ...inProcess.parts,
		}));
	}
	return {
		aiSettings, agentSettings, aiEvents: ai.events, answering,
		aiProcess: aiProcess && {
			loop: () => aiProcess.loop(),
			replace: (version, code) => aiProcess.replace(version, code),
		},
		aiSide: {
			conversation: id => ai.conversation(id),
			turnOf: (id, token) => ai.turnOf(id, token),
		},
		notify: notice => ai.notify(notice),
		onPageStarted: inProcess?.parts.onPageStarted ?? ai.onPageStarted,
		cheap: { ask: askCheap, ready: cheapReady, noneSaid: noCheapSaid },
	};
}
