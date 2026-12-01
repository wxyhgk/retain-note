import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { atomicWriteText } from '@blog/agents/atomic-write.mjs';
import { readSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { cutAnswer, MIN_WORDS, words } from '../../ai/answer-fold.ts';
import { foldPrompt, hashText, parseFold } from '../../ai/answer-fold-model.ts';
import { askModel, cheapModel } from './cheap-model.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

/**
 * 回答折叠 by a second model (after TextFold's textfold/ladder.py, Apache-2.0: THIRD_PARTY_NOTICES.md): an AI's answer
 * in the panel folded to its short levels by the cheap model (cheap-model.mjs), asked once an answer, when the author
 * reads at a level below 全文 and the answer is long enough; kept with the conversation (`chats/<id>/ai/answer-folds.json`,
 * by the answer's id, with the model, when, and a hash of the words it folded), read from there after. Never asked: none
 * set up (no DeepSeek key), turned off (`answerFold.model: false` in the settings), or not of this machine in tests; the
 * panel folds by the rules then (answer-fold.ts), and says so.
 *
 * Asked through `ask` and `ready` (askCheap, cheapReady below), the one place to change when the cheap model can be chosen (another service, or
 * an AI of the panel asked once).
 */

/** How long the model may take, and how much it may write (a long answer's units: a line or three each). */
const TIMEOUT = 60_000;
const MAX_TOKENS = 4000;

/**
 * The cheap model asked once, as feat/cheap-model-choice's `askCheap` (cheap-model.mjs) is: `system`, then `content`,
 * to its words. None to ask: refused (409) with `why` (`no-key`; `not-local`: not this machine's, in tests). Until that
 * is in main, by cheapModel + askModel (DeepSeek's key only); once it is, this and `cheapReady` below are replaced by
 * the import of its own (the one place to change).
 * @param {Record<string, any>} settings
 * @param {{ system: string, content: string, maxTokens?: number, timeout?: number, json?: boolean, localOnly?: boolean, fetch?: typeof fetch }} asked
 */
export async function askCheap(settings, { system, content, maxTokens = 1024, timeout = 60_000, json = false, localOnly = false, fetch } = /** @type {any} */ ({})) {
	const ready = cheapReady(settings, { localOnly });
	const model = cheapModel(settings);
	if (!ready.ready || !model) throw Object.assign(new Error(t('没有便宜的模型可用')), { statusCode: 409, why: ready.why });
	const words = await askModel(model, { system, content, maxTokens, timeout, ...(fetch ? { fetch } : {}) });
	if (!json) return words;
	const start = words.indexOf('{');
	const end = words.lastIndexOf('}');
	try {
		return JSON.parse(words.slice(start, end + 1));
	} catch {
		throw Object.assign(new Error(t('模型的回答里没有 JSON')), { statusCode: 502 });
	}
}

/**
 * Whether there is a cheap model to ask, and which (feat/cheap-model-choice's `cheapReady`, the part used here).
 * @param {Record<string, any>} settings
 * @param {{ localOnly?: boolean }} [options]
 */
export function cheapReady(settings, { localOnly = false } = {}) {
	const model = cheapModel(settings);
	if (!model) return { ready: false, model: '', why: 'no-key' };
	if (localOnly && !onThisMachine(model.baseUrl)) return { ready: false, model: '', why: 'not-local' };
	return { ready: true, model: model.model, why: '' };
}

/** Turned off for 回答折叠 (`answerFold.model: false` in the settings): folded by the rules only. */
const turnedOff = (settings) => Boolean(settings?.answerFold && typeof settings.answerFold === 'object' && settings.answerFold.model === false);

export class AnswerFolds {
	/** Folds being made, by `<conversation>/<answer>`: asked again meanwhile, the same one waited for. */
	#making = new Map();

	/**
	 * @param {{ settingsFile: string, chatsRoot: string, conversations: { find(id: string): Promise<any> }, localOnly?: boolean, ask?: typeof askCheap, ready?: typeof cheapReady }} options
	 */
	constructor({ settingsFile, chatsRoot, conversations, localOnly = false, ask = askCheap, ready = cheapReady }) {
		this.settingsFile = settingsFile;
		this.chatsRoot = chatsRoot;
		this.conversations = conversations;
		this.localOnly = localOnly;
		this.ask = ask;
		this.ready = ready;
	}

	/** @param {string} id */
	#file(id) {
		return join(this.chatsRoot, id, 'ai', 'answer-folds.json');
	}

	/** The folds kept for a conversation, by answer: {} when none. @param {string} id */
	async kept(id) {
		try {
			const value = JSON.parse(await readFile(this.#file(id), 'utf8'));
			return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
		} catch {
			return {};
		}
	}

	/**
	 * The model's fold of an answer: kept, or asked now. `{ fold }` (a ModelFold), or `{ fold: null, why }`: `off`,
	 * `no-model`, `short` (not worth one), `failed` (`error`: what went wrong); refused (404, 409) for an answer there is
	 * not, or one still being written.
	 * @param {string} id the conversation's
	 * @param {string} item the answer's
	 */
	async fold(id, item) {
		const session = await this.conversations.find(id);
		const items = session.items ?? [];
		const at = items.findIndex((each) => each.id === item);
		const answer = items[at];
		if (!answer || answer.kind !== 'message' || typeof answer.text !== 'string') throw Object.assign(new Error(t('没有这条回答')), { statusCode: 404 });
		if ((session.state === 'running' || session.state === 'starting') && at === items.length - 1) throw Object.assign(new Error(t('它还在写这条回答')), { statusCode: 409 });
		const text = answer.text;
		const hash = hashText(text);
		const kept = (await this.kept(id))[item];
		if (kept && kept.hash === hash) return { fold: kept, why: '' };
		if (words(text) < MIN_WORDS) return { fold: null, why: 'short' };
		const key = `${id}/${item}`;
		const going = this.#making.get(key);
		if (going) return going;
		const made = this.#make(id, item, text, hash).finally(() => this.#making.delete(key));
		this.#making.set(key, made);
		return made;
	}

	/** @param {string} id @param {string} item @param {string} text @param {string} hash */
	async #make(id, item, text, hash) {
		const settings = await readSettings(this.settingsFile);
		if (turnedOff(settings)) return { fold: null, why: 'off' };
		const ready = this.ready(settings, { localOnly: this.localOnly });
		if (!ready.ready) return { fold: null, why: 'no-model' };
		const cut = cutAnswer(text);
		const prompt = foldPrompt(cut);
		if (!prompt) return { fold: null, why: 'short' };
		let said;
		try {
			const reply = await this.ask(settings, { system: prompt.system, content: prompt.content, maxTokens: MAX_TOKENS, timeout: TIMEOUT, localOnly: this.localOnly });
			said = parseFold(String(reply), cut, prompt.asked);
		} catch (error) {
			if (/** @type {any} */ (error)?.statusCode === 409) return { fold: null, why: 'no-model' };
			return { fold: null, why: 'failed', error: error instanceof Error ? error.message : String(error) };
		}
		if (!said) return { fold: null, why: 'failed', error: t('模型的回答读不出来') };
		const fold = { source: 'model', model: ready.model, at: new Date().toISOString(), hash, takeaway: said.takeaway, units: said.units };
		// Kept with the others of the conversation (read again: another may have been kept meanwhile).
		const all = await this.kept(id);
		all[item] = fold;
		const file = this.#file(id);
		await mkdir(dirname(file), { recursive: true });
		await atomicWriteText(file, `${JSON.stringify(all, null, '\t')}\n`);
		return { fold, why: '' };
	}
}
