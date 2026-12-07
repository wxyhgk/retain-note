import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { askCheap, cheapAgentName, cheapChoice, cheapReady, cheapServices, useCheapAgent } from '../ai/cheap-model.mjs';
import { retainnoteSettingsFile } from '../locale-settings.mjs';
import { refuse } from '../api.mjs';

/** What 测试一下 asks: a word back. */
const TEST_SYSTEM = '只回答一两个字。'; // i18n-ignore: for the AI
const TEST_CONTENT = '说「好」。'; // i18n-ignore: for the AI
const TEST_TIMEOUT = 60_000;
const MODEL_MOST = 200;

/**
 * 设置 › 自动帮你做 › 便宜的模型 (ai/cheap-model.mjs): which model the RetainNote's own small jobs ask (自动, a service
 * the author has a key for and a model of it, or one of the AI panel's AIs), what it is now, a word asked to try it,
 * the models of one of the panel's AIs. And how the panel's AIs are asked for those jobs: once, through `inline`
 * (InlineAi.once: a session begun for it that only reads, with no tools of the RetainNote's, not listed, not kept,
 * closed after; one made ready after it for the next, a while), in an empty folder of its own (not the notes: what is
 * asked is all it is given; an agent there reads no AGENTS.md of the notes either).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'projectRoot' | 'testing' | 'agentSettings' | 'panel'>} retainnote
 * @param {import('@blog/agents/inline-ai.mjs').InlineAi} inline
 */
export function cheapModelRoutes(api, { projectRoot, testing, agentSettings, panel }, inline) {
	const settingsFile = retainnoteSettingsFile(projectRoot);
	const localOnly = Boolean(testing?.blog);
	/** @type {Promise<string> | null} */
	let folder = null;
	const emptyFolder = () => (folder ??= mkdtemp(join(tmpdir(), 'retainnote-cheap-')));
	useCheapAgent(async (agent, { prompt, model, timeout }) => inline.once(agent, prompt, { model, timeout, cwd: await emptyFolder(), keepWarm: true }));

	/** The panel's AIs (pi, those on). */
	const listed = async () => (await agentSettings.config(panel.used)).listed;

	const shown = async () => {
		const settings = await readSettings(settingsFile);
		const { target, ...now } = cheapReady(settings, { localOnly });
		return {
			choice: cheapChoice(settings),
			now,
			services: cheapServices(settings).map(({ id, name, api: kind, models }) => ({ id, name, api: kind, models })),
			agents: (await listed()).map((agent) => ({ id: agent.id, name: cheapAgentName(settings, agent.id) })),
		};
	};

	api.get('/cheap-model', () => shown());
	api.put('/cheap-model', async ({ json }) => {
		const asked = (await json()) ?? {};
		const text = (value) => (typeof value === 'string' ? value.trim() : '');
		const model = text(asked.model);
		if (model.length > MODEL_MOST) throw refuse(400, t('模型的名字太长了'));
		let choice;
		if (asked.use === 'auto') choice = { use: 'auto' };
		else if (asked.use === 'service') {
			const settings = await readSettings(settingsFile);
			if (!cheapServices(settings).some((service) => service.id === text(asked.service))) throw refuse(400, t('这个服务还没有填 key'));
			choice = { use: 'service', service: text(asked.service), model };
		} else if (asked.use === 'agent') {
			if (!(await listed()).some((agent) => agent.id === text(asked.agent))) throw refuse(400, t('AI 面板里没有这个 AI'));
			choice = { use: 'agent', agent: text(asked.agent), model, modelName: model ? text(asked.modelName).slice(0, MODEL_MOST) : '' };
		} else throw refuse(400, t('便宜的模型只能是自动、指定服务或 AI 面板里的 AI'));
		await updateSettings(settingsFile, (settings) => ({ ...settings, cheapModel: choice }));
		return shown();
	});
	// 测试一下: a word asked of it; what it said and how long it took (an AI of the panel: its start too).
	api.post('/cheap-model/test', async () => {
		const settings = await readSettings(settingsFile);
		const began = performance.now();
		const answer = await askCheap(settings, { system: TEST_SYSTEM, content: TEST_CONTENT, maxTokens: 32, timeout: TEST_TIMEOUT, localOnly });
		return { answer: String(answer).trim().slice(0, 200), ms: Math.round(performance.now() - began), label: cheapReady(settings, { localOnly }).label };
	});
	// The models of one of the panel's AIs (it begun to only read, and left ready for the asks after).
	api.get('/cheap-model/agent-models', async ({ query }) => {
		const agent = query.get('agent') ?? '';
		if (!(await listed()).some((entry) => entry.id === agent)) throw refuse(400, t('AI 面板里没有这个 AI'));
		return inline.models(agent, { cwd: await emptyFolder() });
	});
}
