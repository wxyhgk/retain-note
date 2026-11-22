import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { MIN_INTERVAL, skipReason } from '@blog/agents/memory-gate.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { holds, plain } from './memory-compare.mjs';
import { withoutCitations } from '../../ai/note-citations.ts';
import presets from './model-presets.json' with { type: 'json' };

/**
 * 记住这条？: after a turn of the AI panel, a cheap model asked whether the author said a preference meant to last
 * (「以后 Python 都用四格缩进」「公式不要自动编号」「别用 kimi-k3」); each it finds, in the author's own words, put after the turn
 * as a `memory` item, to be remembered (记住: a line added to `.agents/memory/preferences.md`, which every agent reads
 * first) or not (不用: taken out, and that one not offered again). Nothing is written unless the author says so.
 *
 * Asked only when it is worth it (@blog/agents/memory-gate.mjs: not small talk, not too short, not again too soon), of
 * DeepSeek's fast model when a DeepSeek key is set (for Claude Code or for pi, 设置 › AI › 模型和账号): never another
 * service, never Kimi. No such key: it says nothing. Turned off in 设置 › AI › 高级 (`memorySuggest.on`).
 *
 * On unless turned off: nothing reaches the file without the author's 记住, it is asked only of a DeepSeek key the
 * author gave the Studio for its AIs, and seldom (one turn in a few minutes at most, small talk never), so it costs
 * next to nothing; off by default, a feature that only shows itself when it has something to say would never be found.
 */

/** What is asked of the model: the instructions, then the turn. Chinese, as the author speaks (i18n-ignore: for the AI). */
const SYSTEM = [
	'你在一个写笔记的软件里帮作者记住偏好。下面是作者和 AI 助手刚说完的一轮话。', // i18n-ignore
	'找出作者自己明确说出、以后长期都要遵守的偏好或规矩：写法、格式、排版、用什么工具和模型、什么不要做。例如「以后 Python 都用四格缩进」「公式不要自动编号」「别用 kimi-k3」。', // i18n-ignore
	'这些不算：只针对这一次的要求（「这段改短一点」「把图放大」）、提问、闲聊、客气话；AI 说的话和 AI 的建议（除非作者自己明确说以后都这样）。', // i18n-ignore
	'quote：作者的原话，从 <author> 里一字不差地摘出能说明这条偏好的那一句或半句；不能改写，不能摘 AI 的话。', // i18n-ignore
	'text：要记进偏好文件的一条，一句中文，直接写规矩本身（像「Python 代码一律用四个空格缩进。」），不超过 60 个字，不写日期，不写「作者说」。', // i18n-ignore
	'confidence：high 表示作者明确说了以后、一律、都、总是、别、不要这类长期适用的话；拿不准的写 medium 或 low，或者干脆不列。', // i18n-ignore
	'只输出一个 JSON 对象，不要别的文字，不要代码围栏：{"candidates":[{"text":"…","quote":"…","confidence":"high"}]}；一条也没有就输出 {"candidates":[]}。', // i18n-ignore
].join('\n');

/** How much of the AI's answer goes with the turn: enough to know what the author answers to, no more. */
const ANSWER_MAX = 800;
/** How much of what the author said goes. */
const SAID_MAX = 4000;
/** The most offered after one turn. */
const PER_TURN = 3;
/** The longest entry taken. */
const TEXT_MAX = 200;
/** The fewest characters a quote may have: a word or two is no evidence. */
const QUOTE_MIN = 4;
/** Those 不用 remembered, the latest. */
const DECLINED_MAX = 300;
const ASK_TIMEOUT = 45_000;

/** For comparing (memory-compare.mjs): case, spaces, punctuation aside, numbers and basis sets as they are. */
export { plain };

/** Today as the preferences file dates its lines (2026-11-22), in this machine's time. */
const today = (now) => {
	const date = new Date(now);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/**
 * The cheap model of the services the author has a key for: DeepSeek's fast one, by Anthropic's API (as Claude Code
 * asks it, panel-models.mjs), with the key saved for Claude Code's DeepSeek, else pi's. None: null.
 * @param {Record<string, any>} settings the Studio's settings
 * @returns {{ name: string, baseUrl: string, apiKey: string, keyStyle: string, model: string } | null}
 */
export function cheapModel(settings) {
	const preset = presets.claudeCode.find((entry) => entry.id === 'deepseek');
	if (!preset) return null;
	const text = (value) => (typeof value === 'string' ? value.trim() : '');
	const panel = settings?.panelModels && typeof settings.panelModels === 'object' ? settings.panelModels : {};
	const own = panel.services?.deepseek ?? {};
	const apiKey = text(own.apiKey) || text(panel.pi?.keys?.deepseek);
	if (!apiKey) return null;
	// pi's key is used at the preset's address and model (pi has its own; the service is the same).
	const fromClaude = Boolean(text(own.apiKey));
	const model = (fromClaude && text(own.fast)) || preset.fast;
	const baseUrl = (fromClaude && text(own.baseUrl)) || preset.baseUrl;
	// Never Kimi (dear), whatever was typed for the fast model.
	if (!model || /kimi/iu.test(model)) return null;
	return { name: preset.name, baseUrl, apiKey, keyStyle: preset.keyStyle, model };
}

/**
 * What the model answered, as candidates; what is not JSON of that form, none.
 * @returns {Array<{ text: string, quote: string, confidence: unknown }>}
 */
export function candidatesOf(answer) {
	const text = String(answer ?? '');
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) return [];
	try {
		const parsed = JSON.parse(text.slice(start, end + 1));
		return Array.isArray(parsed?.candidates) ? parsed.candidates.filter((entry) => entry && typeof entry.text === 'string' && typeof entry.quote === 'string') : [];
	} catch {
		return [];
	}
}

/** Whether `address` is of this machine (a stand-in's). */
export const onThisMachine = (address) => {
	try {
		return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(address).hostname);
	} catch {
		return false;
	}
};

/**
 * `model` (cheapModel's) asked once, by Anthropic's API (DeepSeek's is that too): `system`, then `content` said by the
 * user; its words (its text blocks; its thinking left out). Refused: an error saying the service and status.
 * @param {{ name: string, baseUrl: string, apiKey: string, keyStyle: string, model: string }} model
 * @param {{ system: string, content: string, maxTokens: number, timeout: number, fetch?: typeof fetch }} asked
 */
export async function askModel(model, { system, content, maxTokens, timeout, fetch: fetchImpl = globalThis.fetch }) {
	const headers = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', ...(model.keyStyle === 'bearer' ? { authorization: `Bearer ${model.apiKey}` } : { 'x-api-key': model.apiKey }) };
	const response = await fetchImpl(`${model.baseUrl.replace(/\/+$/u, '')}/v1/messages`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ model: model.model, max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content }] }),
		signal: AbortSignal.timeout(timeout),
	});
	const body = await response.text();
	if (!response.ok) throw new Error(`${model.name} ${response.status}: ${body.slice(0, 200)}`);
	const parsed = JSON.parse(body);
	return (parsed.content ?? []).map((block) => (block?.type === 'text' ? block.text : '')).join('');
}

/** Whether the model was sure: `high`, or a number of 0.8 and more. */
const sure = (confidence) => (typeof confidence === 'number' ? confidence >= 0.8 : String(confidence ?? '').trim().toLowerCase() === 'high');

export class MemorySuggest {
	/** One asked at a time, whatever conversation: the others skip. */
	#busy = false;
	/** Each conversation's last asked: which thing said (its item's id) and when. */
	#last = new Map();
	/** Lines added to the file one after another. */
	#writing = Promise.resolve();

	/**
	 * @param {{ settingsFile: string, preferencesFile: string, localOnly?: boolean, fetch?: typeof fetch, now?: () => number, minInterval?: number }} options
	 * `preferencesFile`: the notes' .agents/memory/preferences.md (preferencesFileOf); `localOnly`: a model asked only
	 * at an address of this machine (the browser tests' server: a key a test typed is never tried on the real service);
	 * `fetch`, `now`: for tests
	 */
	constructor({ settingsFile, preferencesFile, localOnly = false, fetch: fetchImpl = globalThis.fetch, now = Date.now, minInterval = MIN_INTERVAL, memory = null }) {
		this.settingsFile = settingsFile;
		/** The AIs' memory (agent-memory.mjs), told of each line added, for 改动记录; none: not told. */
		this.memory = memory;
		this.preferencesFile = preferencesFile;
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.now = now;
		this.minInterval = minInterval;
	}

	async #saved() {
		const settings = await readSettings(this.settingsFile);
		const own = settings.memorySuggest && typeof settings.memorySuggest === 'object' ? settings.memorySuggest : {};
		return { settings, on: own.on !== false, declined: Array.isArray(own.declined) ? own.declined.filter((entry) => typeof entry === 'string') : [] };
	}

	/** What the page shows: whether it is on, and the model it asks (null: none, so it says nothing). */
	async shown() {
		const { settings, on } = await this.#saved();
		const model = cheapModel(settings);
		return { on, model: model ? { service: model.name, model: model.model } : null };
	}

	/** Turned on or off. */
	async set(change) {
		if (typeof change?.on !== 'boolean') throw Object.assign(new Error(t('要说开还是关')), { statusCode: 400 });
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, memorySuggest: { ...(settings.memorySuggest ?? {}), on: change.on } }));
		return this.shown();
	}

	/**
	 * A turn of `session` over (@blog/agents AgentSessions' `afterTurn`): asked about if it is worth it, what is found put
	 * after it. Never throws; resolves with the items added (for tests).
	 * @param {any} session an AgentSession
	 * @param {Array<Record<string, any>>} turn its items, what the author said first
	 */
	async afterTurn(session, turn) {
		try {
			return await this.#afterTurn(session, turn);
		} catch (error) {
			console.warn(`[studio] memory suggestion: ${error instanceof Error ? error.message : error}`);
			return [];
		}
	}

	async #afterTurn(session, turn) {
		const asked = turn[0];
		if (asked?.kind !== 'user') return [];
		// The author's own words in it (what they said while it worked too); not what they quoted of the AI, nor pasted.
		const said = turn.filter((item) => item.kind === 'user').map((item) => String(item.text ?? '').trim()).filter(Boolean).join('\n').slice(0, SAID_MAX);
		// Its citations of the notes' lines (`[hf#L12]`) left out: what to remember is in its words, never where it read them.
		const answer = withoutCitations(turn.findLast((item) => item.kind === 'message' && item.text.trim())?.text ?? '');
		if (!answer) return [];
		const last = this.#last.get(session.id);
		const now = this.now();
		if (skipReason({ said, key: asked.id, lastKey: last?.key, lastAt: last?.at, busy: this.#busy, now, minInterval: this.minInterval })) return [];
		// Claimed before anything is awaited: another turn over meanwhile skips.
		this.#busy = true;
		try {
			const { settings, on, declined } = await this.#saved();
			const model = on ? cheapModel(settings) : null;
			if (!model || (this.localOnly && !onThisMachine(model.baseUrl))) return [];
			this.#last.set(session.id, { key: asked.id, at: now });
			const found = candidatesOf(await this.#ask(model, said, answer.slice(0, ANSWER_MAX)));
			// Gone back from meanwhile (回退): nothing to put after it.
			if (!found.length || !session.item(asked.id)) return [];
			const kept = plain(await readFile(this.preferencesFile, 'utf8').catch(() => ''));
			const refused = new Set(declined);
			const saidPlain = plain(said);
			const offered = new Set(session.items.filter((item) => item.kind === 'memory').map((item) => plain(item.text)));
			const added = [];
			for (const candidate of found) {
				if (added.length >= PER_TURN) break;
				const text = candidate.text.replace(/\s+/gu, ' ').trim();
				const quote = candidate.quote.trim().replace(/^[「“"'‘]+|[」”"'’]+$/gu, '').trim();
				const textPlain = plain(text);
				const quotePlain = plain(quote);
				// The author's words, really (never the AI's): the quote is in what they said.
				if (!sure(candidate.confidence) || !textPlain || text.length > TEXT_MAX || Array.from(quote).length < QUOTE_MIN || !quotePlain || !holds(saidPlain, quotePlain)) continue;
				// Not one 不用 was said to, not one already there, not one offered already.
				if (refused.has(textPlain) || refused.has(quotePlain) || holds(kept, textPlain) || offered.has(textPlain)) continue;
				offered.add(textPlain);
				const item = { kind: 'memory', id: randomUUID(), text, quote };
				// After the turn: after its last item, though the author may have said something since.
				session.addItem(item, turn.at(-1)?.id ?? null);
				added.push(item);
			}
			return added;
		} finally {
			this.#busy = false;
		}
	}

	/** The model asked (askModel): its words. */
	#ask(model, said, answer) {
		const content = `<author>\n${said}\n</author>\n\n<assistant>\n${answer}\n</assistant>`;
		return askModel(model, { system: SYSTEM, content, maxTokens: 1500, timeout: ASK_TIMEOUT, fetch: this.fetch });
	}

	/**
	 * 记住: the suggestion `id` of `session` added to the preferences file (a line `- 2026-11-22 …`, as the file has
	 * them; the file begun if there is none), the item then said to be kept.
	 */
	async remember(session, id) {
		const item = this.#suggestion(session, id);
		if (item.kept) return item;
		// Said by the author, so known: where it is from, and confirmed (agent-memory.mjs's entries say so).
		const line = `- ${today(this.now())} ${item.text}（来源 ${session.id}；已确认）`; // i18n-ignore: written into the file
		const write = this.#writing.then(async () => {
			const before = await readFile(this.preferencesFile, 'utf8').catch((error) => {
				if (error?.code === 'ENOENT') return null;
				throw error;
			});
			// Already there (remembered twice, or written by an agent meanwhile): not again.
			if (before !== null && holds(plain(before), plain(item.text))) return;
			await mkdir(dirname(this.preferencesFile), { recursive: true });
			const head = before === null || !before.trim() ? '# 作者的偏好\n\n' : before.endsWith('\n') ? before : `${before}\n`; // i18n-ignore: the file's title, as the agents read it
			const after = `${head}${line}\n`;
			await atomicWriteText(this.preferencesFile, after);
			await this.memory?.noted([{ path: basename(this.preferencesFile), before, after }], { by: 'remember', conversation: session.id }).catch(() => {});
		});
		this.#writing = write.catch(() => {});
		await write;
		const kept = { ...item, kept: true };
		session.putItem(kept);
		return kept;
	}

	/** 不用: the suggestion taken out, and neither its words nor its quote offered again. */
	async decline(session, id) {
		const item = this.#suggestion(session, id);
		const gone = [plain(item.text), plain(item.quote)].filter(Boolean);
		await updateSettings(this.settingsFile, (settings) => {
			const own = settings.memorySuggest && typeof settings.memorySuggest === 'object' ? settings.memorySuggest : {};
			const declined = [...(Array.isArray(own.declined) ? own.declined : []).filter((entry) => !gone.includes(entry)), ...gone].slice(-DECLINED_MAX);
			return { ...settings, memorySuggest: { ...own, declined } };
		});
		session.removeItem(id);
		return { id };
	}

	#suggestion(session, id) {
		const item = session.item(id);
		if (item?.kind !== 'memory') throw Object.assign(new Error(t('没有这条建议')), { statusCode: 404 });
		return item;
	}
}
