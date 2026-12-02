import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { atomicWriteText } from '@blog/agents/atomic-write.mjs';
import { readSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { cutAnswer, MIN_WORDS, words } from '@blog/answer-text/fold.ts';
import { foldPrompt, hashText, parseFold } from '@blog/answer-text/fold-model.ts';
import { askCheap, cheapReady } from './cheap-model.mjs';

/**
 * 回答折叠 by a second model (after TextFold's textfold/ladder.py, Apache-2.0: THIRD_PARTY_NOTICES.md): an AI's answer
 * in the panel folded to its short levels by the cheap model (cheap-model.mjs), asked once an answer, when the author
 * reads at a level below 全文 and the answer is long enough; kept with the conversation (`chats/<id>/ai/answer-folds.json`,
 * by the answer's id, with the model, when, and a hash of the words it folded), read from there after. Never asked: none
 * set up, turned off (`answerFold.model: false` in the settings), or not of this machine in tests; the
 * panel folds by the rules then (@blog/answer-text/fold.ts), and says so.
 *
 * Asked through cheap-model.mjs's askCheap (the cheap model the author chose in 设置 › 自动帮你做: a service, or an AI of
 * the panel asked once), whether there is one by its cheapReady; both given in its tests.
 */

/** How long the model may take, and how much it may write (a long answer's units: a line or three each). */
const TIMEOUT = 60_000;
const MAX_TOKENS = 4000;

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
