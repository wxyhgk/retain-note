import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { askModel, cheapModel, onThisMachine, plain } from './memory-suggest.mjs';

/**
 * 整理记忆 ("dreaming", after Anthropic's "Components of agent memory"): once a day, while the author sleeps, a cheap
 * model reads the AIs' memory (agent-memory.mjs) and the conversations had since the last time (chats/<id>/index.md,
 * the ground truth), and proposes changes: an entry the conversations show wrong or out of date fixed or taken out, one
 * worth keeping added, duplicates merged, detail moved out of the index (told every conversation, kept small) with a
 * pointer left. A wrong memory is worse than none: each proposal must quote its evidence word for word (from the
 * conversation it names, or from the memory itself for a tidy-up), and the lines it changes must be in the file as they
 * are; the rest are dropped in code, whatever the model says.
 *
 * Nothing is applied by itself: the proposals wait in the 记忆 window (整理) for the author's 同意 or 不要. They are kept
 * beside the conversations (chats/memory-dream.json: the author's, out of git, as chats/ is), not in the memory folder
 * (the AIs would read them as memory), with the last run and how it went.
 *
 * When: every day at `at` (03:00), or at the first chance after (the Mac asleep then, the Studio closed); by hand too
 * (现在整理). Asked only of DeepSeek's fast model when a DeepSeek key is set (memory-suggest.mjs cheapModel: never
 * another service, never Kimi), and not at all when no conversation was had since. On unless turned off (设置 › AI ›
 * 高级, `memoryDream.on`), as 记住这条？ is: it costs next to nothing and changes nothing without the author.
 */

/** What the model is told: the task, then the memory and the conversations. Chinese, as the author speaks (i18n-ignore: for the AI). */
const SYSTEM = [
	'你在一个写笔记的软件里替几个 AI 助手整理它们的「记忆」：一个放 Markdown 文件的文件夹，AI 在不同对话之间靠它记住事情。', // i18n-ignore
	'下面给你记忆文件现在的样子（<memory path="…">），和上次整理以来作者与 AI 的对话记录（<conversation id="…">：作者的话在 ```ask 块里，其余是 AI 的回答）。对话记录是事实依据。', // i18n-ignore
	'MEMORY.md 是索引，每次对话都整个读给 AI：要短，一条一行，像「- 2026-11-22 内容（来源 chat-xxxx；已确认）」或「（…；待确认）」。细节放到别的文件（如 projects/某项目.md、lessons.md），索引里只留一行指过去。preferences.md 是作者的偏好，也每次读给 AI。', // i18n-ignore
	'要做的：对话说明某条记忆错了或过时了，改掉或删掉；对话里有以后还用得着、笔记里又查不到的事（作者的偏好、项目做到哪一步、试过并证实的做法、东西放在哪），补上；重复的合并成一条；索引太长，把细节挪到别的文件、留一行指针（这是两条建议：一条改索引，一条加到别的文件）。', // i18n-ignore
	'不要做的：对话里没有依据的不记，不猜，不编；笔记文章里本来就写着的不记；一次性的要求、提问、闲聊不记；拿不准的标「待确认」；没什么可改，就一条也不提。', // i18n-ignore
	'每条建议是一个 JSON 对象：file：记忆文件夹里的相对路径（如 MEMORY.md、projects/x.md）；action：replace（把 old 换成 new）、add（把 new 加到文件末尾，没有这个文件就新建）、delete（删掉 old）；old：文件里现有的一行或几行，一字不差地照抄（replace、delete 才要）；new：要写进去的一行或几行（replace、add 才要）；why：一句话说为什么；source：依据在哪个对话（它的 id，如 chat-20261122-101500），只是整理记忆本身（合并重复、挪出细节）时写 "memory"；evidence：从那个对话（source 是 memory 时从记忆文件）里一字不差摘出的一句原话，能证明这条改动。', // i18n-ignore
	'新写的条目照现有的格式带日期和来源。最多 12 条，要紧的在前。', // i18n-ignore
	'只输出一个 JSON 对象，不要别的文字，不要代码围栏：{"proposals":[{"file":"MEMORY.md","action":"replace","old":"…","new":"…","why":"…","source":"chat-…","evidence":"…"}]}；没有就输出 {"proposals":[]}。', // i18n-ignore
].join('\n');

/** The most read of the conversations, all told: the newest first, the rest left for another day. */
const CHATS_MAX = 60_000;
/** The most read of one conversation: its end (what was said since). */
const CHAT_MAX = 24_000;
/** A conversation's part not worth sending (what is left of CHATS_MAX less than this: no more read). */
const CHAT_MIN = 2_000;
/** The most read of the memory files, all told (the index and the preferences first); the rest only named. */
const MEMORY_MAX = 40_000;
/** Read since this long ago the first time (no run before). */
const FIRST_SINCE = 7 * 24 * 60 * 60_000;
/** The most proposals taken from one run, and the most waiting. */
const PER_RUN = 12;
const PENDING_MAX = 40;
/** Those 不要 remembered (not proposed again), the latest. */
const REJECTED_MAX = 300;
const OLD_MAX = 4000;
const NEW_MAX = 2000;
const WHY_MAX = 300;
/** The fewest characters evidence may have (compared plain): a word or two proves nothing. */
const EVIDENCE_MIN = 4;
/** How often it looks whether a run is due; the first look a while after the server starts. */
const CHECK_EVERY = 10 * 60_000;
const FIRST_CHECK = 60_000;
/** A run that failed is tried again after this, not at every look. */
const RETRY_AFTER = 60 * 60_000;
const ASK_TIMEOUT = 120_000;

const ACTIONS = new Set(['replace', 'add', 'delete']);
const isChatId = (id) => typeof id === 'string' && /^chat-\d{8}-\d{6}(-\d+)?$/u.test(id);

/** A path of the memory folder as a proposal names it, written with /; null for one outside it, hidden, or not Markdown. */
export function memoryPath(path) {
	const parts = String(path ?? '').trim().replace(/\\/gu, '/').replace(/^\.\//u, '').split('/').filter(Boolean);
	if (!parts.length || parts.some((part) => part.startsWith('.')) || !/\.md$/iu.test(parts.at(-1))) return null;
	return parts.join('/');
}

/** Today as the memory dates its lines (2026-11-22), in this machine's time. */
const day = (now) => {
	const date = new Date(now);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** The last time `at` (hour, minute) came on this machine's clock, at `now` or before. */
export function lastDue(now, at) {
	const date = new Date(now);
	const today = new Date(date.getFullYear(), date.getMonth(), date.getDate(), at.hour, at.minute).getTime();
	return today <= now ? today : new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1, at.hour, at.minute).getTime();
}

/** What the model answered, as raw proposals; what is not JSON of that form, none. */
export function proposalsOf(answer) {
	const text = String(answer ?? '');
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) return [];
	try {
		const parsed = JSON.parse(text.slice(start, end + 1));
		return Array.isArray(parsed?.proposals) ? parsed.proposals.filter((entry) => entry && typeof entry === 'object') : [];
	} catch {
		return [];
	}
}

/** Lines as a proposal gives them: its line ends \n, no blank lines around. */
const linesText = (value) => (typeof value === 'string' ? value.replace(/\r\n?/gu, '\n').replace(/^\n+|\s+$/gu, '') : '');

/** Which proposal it is, to know one again (proposed twice, or 不要 before). */
const keyOf = ({ file, action, old, new: added }) => JSON.stringify([file, action, plain(old), plain(added)]);

/**
 * The proposals of `raw` that hold, the rest dropped: each names a Markdown file of the folder and one of the three
 * actions; the lines it replaces or deletes are in the file now, word for word; what it adds is not there already; its
 * evidence (enough of it) is in the conversation it names (or, for a tidy-up, in the memory), compared plain; none
 * proposed already, said 不要 to, or about lines another of these changes. At most `max`.
 * @param {unknown[]} raw the model's
 * @param {{ files: Map<string, string>, chats: Map<string, string>, known?: Set<string>, max?: number }} against
 *   `files`: the memory's texts now, by path; `chats`: what was read of each conversation, by id; `known`: the keys of
 *   those proposed or said 不要 to before
 * @returns {Array<{ file: string, action: 'replace' | 'add' | 'delete', old: string, new: string, why: string, source: string, evidence: string }>}
 */
export function validProposals(raw, { files, chats, known = new Set(), max = PER_RUN }) {
	const memoryText = plain([...files.values()].join('\n'));
	const kept = [];
	const seen = new Set(known);
	const touched = new Set();
	for (const entry of Array.isArray(raw) ? raw : []) {
		if (kept.length >= max) break;
		const file = memoryPath(entry?.file);
		const action = String(entry?.action ?? '').trim();
		if (!file || !ACTIONS.has(action)) continue;
		const old = action === 'add' ? '' : linesText(entry.old);
		const added = action === 'delete' ? '' : linesText(entry.new);
		const why = typeof entry.why === 'string' ? entry.why.replace(/\s+/gu, ' ').trim().slice(0, WHY_MAX) : '';
		const source = typeof entry.source === 'string' ? entry.source.trim() : '';
		const evidence = typeof entry.evidence === 'string' ? entry.evidence.trim().replace(/^[「“"'‘]+|[」”"'’]+$/gu, '').trim() : '';
		const text = files.get(file) ?? null;
		if (old.length > OLD_MAX || added.length > NEW_MAX || !why) continue;
		if (action !== 'add' && (!old || text === null || !text.includes(old))) continue;
		if (action !== 'delete' && !added) continue;
		if (action === 'replace' && plain(old) === plain(added)) continue;
		if (action === 'add' && text !== null && plain(text).includes(plain(added))) continue;
		// The evidence, really there: in the conversation named (one read this time), or in the memory for a tidy-up.
		const said = source === 'memory' ? memoryText : chats.has(source) ? plain(chats.get(source)) : null;
		const proof = plain(evidence);
		if (said === null || Array.from(proof).length < EVIDENCE_MIN || !said.includes(proof)) continue;
		// A tidy-up brings nothing new: what it moves is there already, what it takes out as a duplicate stays elsewhere,
		// what it merges no longer than the two it merges.
		if (source === 'memory') {
			if (action === 'add' && !memoryText.includes(plain(added))) continue;
			if (action === 'delete' && !plain([...files].map(([path, body]) => (path === file ? body.replace(old, '') : body)).join('\n')).includes(proof)) continue;
			if (action === 'replace' && plain(added).length > plain(old).length + proof.length) continue;
		}
		const proposal = { file, action, old, new: added, why, source, evidence };
		const key = keyOf(proposal);
		// Not twice, nor two changing the same lines (the second would find them gone).
		const lines = old ? `${file}\n${old}` : '';
		if (seen.has(key) || (lines && touched.has(lines))) continue;
		seen.add(key);
		if (lines) touched.add(lines);
		kept.push(proposal);
	}
	return kept;
}

/**
 * `proposal` applied to `text` (the file as it is now; null: there is none): the new text, or null when it no longer
 * holds (the lines it changes gone) — or the same text when what it adds is there already.
 */
export function applied(text, proposal) {
	if (proposal.action === 'add') {
		if (text === null || !text.trim()) return `${proposal.new}\n`;
		if (plain(text).includes(plain(proposal.new))) return text;
		return `${text.endsWith('\n') ? text : `${text}\n`}${proposal.new}\n`;
	}
	const at = text === null ? -1 : text.indexOf(proposal.old);
	if (at < 0) return null;
	if (proposal.action === 'replace') return text.slice(0, at) + proposal.new + text.slice(at + proposal.old.length);
	// Whole lines taken out with their line end, not left blank.
	let end = at + proposal.old.length;
	if (text[end] === '\n' && (at === 0 || text[at - 1] === '\n')) end += 1;
	return text.slice(0, at) + text.slice(end);
}

/**
 * @typedef {{ id: string, file: string, action: 'replace' | 'add' | 'delete', old: string, new: string, why: string, source: string, evidence: string, created: number }} DreamProposal
 * @typedef {{ started: number, ended: number | null, trigger: 'schedule' | 'manual', status: 'running' | 'proposed' | 'nothing-new' | 'nothing-found' | 'failed', read: number, proposed: number, error: string }} DreamRun
 * @typedef {{ lastRun: DreamRun | null, readThrough: number | null, proposals: DreamProposal[], rejected: string[] }} DreamState
 */

export class MemoryDream {
	#timer = null;
	#first = null;
	/** The run going on (one at a time). */
	#running = null;
	/** This process's changes to the file, one after another. */
	#queue = Promise.resolve();

	/**
	 * @param {{ settingsFile: string, memory: import('./agent-memory.mjs').AgentMemory, chatsRoot: string, file: string, localOnly?: boolean, fetch?: typeof fetch, now?: () => number, at?: { hour: number, minute: number }, checkEvery?: number }} options
	 * `memory`: the AIs' memory (agent-memory.mjs; its writes are the Studio's own, not the AI's); `chatsRoot`: chats/;
	 * `file`: where the proposals and the last run are kept (chats/memory-dream.json); `localOnly`: a model asked only at
	 * an address of this machine (the browser tests' server); `fetch`, `now`: for tests; `at`: the time of day it runs
	 */
	constructor({ settingsFile, memory, chatsRoot, file, localOnly = false, fetch: fetchImpl = globalThis.fetch, now = Date.now, at = { hour: 3, minute: 0 }, checkEvery = CHECK_EVERY }) {
		this.settingsFile = settingsFile;
		this.memory = memory;
		this.chatsRoot = chatsRoot;
		this.file = file;
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.now = now;
		this.at = at;
		this.checkEvery = checkEvery;
	}

	/** Whether it is on, and the model it would ask (none: null; one not of this machine for the browser tests: null too). */
	async #saved() {
		const settings = await readSettings(this.settingsFile);
		const own = settings.memoryDream && typeof settings.memoryDream === 'object' ? settings.memoryDream : {};
		const model = cheapModel(settings);
		return { on: own.on !== false, model: model && !(this.localOnly && !onThisMachine(model.baseUrl)) ? model : null };
	}

	/** @returns {Promise<DreamState>} */
	async #read() {
		try {
			const parsed = JSON.parse(await readFile(this.file, 'utf8'));
			return {
				lastRun: parsed?.lastRun && typeof parsed.lastRun === 'object' ? parsed.lastRun : null,
				readThrough: Number.isFinite(parsed?.readThrough) ? parsed.readThrough : null,
				proposals: Array.isArray(parsed?.proposals) ? parsed.proposals.filter((entry) => entry && typeof entry.id === 'string') : [],
				rejected: Array.isArray(parsed?.rejected) ? parsed.rejected.filter((entry) => typeof entry === 'string') : [],
			};
		} catch {
			return { lastRun: null, readThrough: null, proposals: [], rejected: [] };
		}
	}

	/** The file changed by `change` (given what it holds, changing it in place), one change at a time; what `change` returns. */
	#change(change) {
		const next = this.#queue.then(async () => {
			const state = await this.#read();
			const result = await change(state);
			await mkdir(dirname(this.file), { recursive: true });
			await atomicWriteText(this.file, `${JSON.stringify(state, null, '\t')}\n`);
			return result;
		});
		this.#queue = next.catch(() => {});
		return next;
	}

	/** What the 记忆 window shows: on or not, the model, a run going on, the last run, the proposals waiting (the oldest first). */
	async shown() {
		const [{ on, model }, state] = await Promise.all([this.#saved(), this.#read()]);
		return { on, model: model ? { service: model.name, model: model.model } : null, running: Boolean(this.#running), lastRun: state.lastRun, proposals: state.proposals };
	}

	/** Turned on or off. */
	async set(change) {
		if (typeof change?.on !== 'boolean') throw Object.assign(new Error(t('要说开还是关')), { statusCode: 400 });
		await updateSettings(this.settingsFile, (settings) => ({ ...settings, memoryDream: { ...(settings.memoryDream ?? {}), on: change.on } }));
		return this.shown();
	}

	/** Begins looking whether a run is due: a while after the server starts, then every `checkEvery`. */
	start() {
		const look = () => void this.tick().catch((error) => console.warn(`[studio] ${t('整理记忆')}: ${error instanceof Error ? error.message : error}`));
		this.#first = setTimeout(look, Math.min(FIRST_CHECK, this.checkEvery));
		this.#first.unref?.();
		this.#timer = setInterval(look, this.checkEvery);
		this.#timer.unref?.();
	}

	stop() {
		clearTimeout(this.#first);
		clearInterval(this.#timer);
		this.#first = this.#timer = null;
	}

	/**
	 * A run, if one is due: on, a model there, and not run since the last `at` (a failed one tried again an hour on).
	 * The run's record, or null.
	 */
	async tick() {
		if (this.#running) return null;
		const { on, model } = await this.#saved();
		if (!on || !model) return null;
		const now = this.now();
		const { lastRun } = await this.#read();
		const due = lastDue(now, this.at);
		if (lastRun && lastRun.started >= due && !(lastRun.status === 'failed' && now - lastRun.started >= RETRY_AFTER)) return null;
		return this.run({ trigger: 'schedule' });
	}

	/**
	 * 现在整理, or a run due: the conversations since the last run read with the memory, the model asked, its proposals
	 * that hold kept to wait for the author. Nothing new said since: the model not asked. A run going on: that one.
	 * Resolves with the run's record (its error in it: never throws, but for want of a model when asked by hand).
	 * @returns {Promise<DreamRun>}
	 */
	async run({ trigger = 'manual' } = {}) {
		if (this.#running) return this.#running;
		return this.#claim(trigger, await this.#modelOrRefuse());
	}

	/** 现在整理 from the page: a run begun (refused for want of a model), not waited for; what the window shows then. */
	async begin() {
		if (!this.#running) void this.#claim('manual', await this.#modelOrRefuse()).catch(() => {});
		return this.shown();
	}

	async #modelOrRefuse() {
		const { model } = await this.#saved();
		if (!model) throw Object.assign(new Error(t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），才能整理记忆')), { statusCode: 400 });
		return model;
	}

	/** The run going on, or one begun with `model`. */
	#claim(trigger, model) {
		this.#running ??= this.#run(model, trigger).finally(() => {
			this.#running = null;
		});
		return this.#running;
	}

	/** Once a run going on is over (tests, the page waiting on 现在整理). */
	async settled() {
		await this.#running?.catch(() => {});
	}

	async #run(model, trigger) {
		const started = this.now();
		/** @type {DreamRun} */
		const run = { started, ended: null, trigger, status: 'running', read: 0, proposed: 0, error: '' };
		const { readThrough, proposals: waiting, rejected } = await this.#change((state) => {
			state.lastRun = run;
			return { readThrough: state.readThrough, proposals: state.proposals, rejected: state.rejected };
		});
		let found = [];
		try {
			const chats = await this.#conversations(readThrough ?? started - FIRST_SINCE);
			run.read = chats.size;
			if (!chats.size) {
				run.status = 'nothing-new';
			} else {
				const files = await this.memory.snapshot();
				const answer = await askModel(model, { system: SYSTEM, content: this.#content(files, chats, started), maxTokens: 4000, timeout: ASK_TIMEOUT, fetch: this.fetch });
				const known = new Set([...waiting.map(keyOf), ...rejected]);
				found = validProposals(proposalsOf(answer), { files, chats, known });
				run.proposed = found.length;
				run.status = found.length ? 'proposed' : 'nothing-found';
			}
		} catch (error) {
			run.status = 'failed';
			run.error = error instanceof Error ? error.message : String(error);
		}
		run.ended = this.now();
		await this.#change((state) => {
			state.lastRun = run;
			// Read through when it began: what was said meanwhile is read next time. Failed: read again next time.
			if (run.status !== 'failed') state.readThrough = started;
			const made = found.map((proposal) => ({ id: `p-${randomUUID().slice(0, 8)}`, ...proposal, created: run.ended }));
			state.proposals = [...state.proposals, ...made].slice(-PENDING_MAX);
		});
		return run;
	}

	/** The conversations whose page changed after `since`, the newest first, each read (its end) while the most allows: by id. */
	async #conversations(since) {
		let names = [];
		try {
			names = (await readdir(this.chatsRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory() && isChatId(entry.name)).map((entry) => entry.name);
		} catch {
			return new Map();
		}
		const changed = [];
		for (const id of names) {
			const info = await stat(join(this.chatsRoot, id, 'index.md')).catch(() => null);
			if (info?.isFile() && info.mtimeMs > since) changed.push({ id, at: info.mtimeMs });
		}
		changed.sort((a, b) => b.at - a.at);
		const read = new Map();
		let left = CHATS_MAX;
		for (const { id } of changed) {
			if (left < CHAT_MIN) break;
			const text = (await readFile(join(this.chatsRoot, id, 'index.md'), 'utf8').catch(() => '')).trim();
			if (!text) continue;
			const most = Math.min(CHAT_MAX, left);
			const kept = text.length > most ? text.slice(text.length - most) : text;
			read.set(id, kept);
			left -= kept.length;
		}
		return read;
	}

	/** What the model is given: today, the memory files (the most allowed; the rest named), the conversations. */
	#content(files, chats, now) {
		const parts = [`今天是 ${day(now)}。`]; // i18n-ignore: for the AI
		let left = MEMORY_MAX;
		if (!files.size) parts.push('<memory>（记忆文件夹还是空的）</memory>'); // i18n-ignore: for the AI
		for (const [path, text] of files) {
			if (text.length <= left) {
				parts.push(`<memory path="${path}">\n${text.trimEnd()}\n</memory>`);
				left -= text.length;
			} else parts.push(`<memory path="${path}">（太长，没有给出内容；不要提改它的建议）</memory>`); // i18n-ignore: for the AI
		}
		for (const [id, text] of chats) parts.push(`<conversation id="${id}">\n${text}\n</conversation>`);
		return parts.join('\n\n');
	}

	/**
	 * A proposal answered: 同意 (`accept`) applies it to the file (as it is now: the lines it changes gone meanwhile, it
	 * is dropped and said so, 409), 不要 drops it, not to be proposed again. Either way it is no longer waiting.
	 */
	async answer(id, accept) {
		const { proposals } = await this.#read();
		const proposal = proposals.find((entry) => entry.id === id);
		if (!proposal) throw Object.assign(new Error(t('没有这条建议了')), { statusCode: 404 });
		const drop = (reject) =>
			this.#change((state) => {
				state.proposals = state.proposals.filter((entry) => entry.id !== id);
				if (reject) state.rejected = [...state.rejected.filter((key) => key !== keyOf(proposal)), keyOf(proposal)].slice(-REJECTED_MAX);
			});
		if (!accept) {
			await drop(true);
			return { id, accepted: false };
		}
		const before = await this.memory.read(proposal.file);
		const after = applied(before, proposal);
		if (after === null) {
			await drop(false);
			throw Object.assign(new Error(t('要改的那几行已经不在 {file} 里了（可能刚被改过），这条建议已去掉', { file: proposal.file })), { statusCode: 409 });
		}
		if (after !== before) await this.memory.write(proposal.file, after, { base: before, by: 'tidy', ...(proposal.source !== 'memory' ? { conversation: proposal.source } : {}) });
		await drop(false);
		return { id, accepted: true, file: proposal.file };
	}
}
