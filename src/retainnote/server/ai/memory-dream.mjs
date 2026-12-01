import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { parseFrontmatter } from '@astrojs/markdown-remark';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { holds, plain } from './memory-compare.mjs';
import { changeBudget, entriesChanged, entriesIn, noNewWords, preferencesAllow } from './memory-guards.mjs';
import { askModel, cheapModel } from './cheap-model.mjs';
import { onThisMachine } from '../on-this-machine.mjs';

/**
 * 整理记忆 ("dreaming", after Anthropic's "Components of agent memory"): once a day, while the author sleeps, a cheap
 * model reads the AIs' memory (agent-memory.mjs), the conversations had since the last time (chats/<id>/index.md,
 * the ground truth) and the notes the author changed since (blog/<slug>/index.md: what they work on, how), and
 * proposes changes: an entry the conversations show wrong or out of date fixed or taken out, one worth keeping added,
 * duplicates merged, detail moved out of the index (told every conversation, kept small) with a pointer left; from the notes (自动了解我), what an AI helping the author should know of them and is not in the memory
 * yet: what they research, the methods and programs they use, where their projects are, dates ahead, how they like
 * things (not the notes' content: the notes are there to be read). A wrong memory is worse than none: each proposal must
 * quote its evidence word for word (from the conversation or the note it names, or from the memory itself for a
 * tidy-up), and the lines it changes must be in the file as they are; a line rewritten brings no word that was not
 * there, the author's preferences are never taken out, a run changes a fifth of the entries at most (memory-guards.mjs);
 * numbers, signs, a basis set's stars compared as they are (memory-compare.mjs). The rest are dropped in code, whatever
 * the model says. What the notes suggest is never more than 待确认 till the author says so.
 *
 * Nothing is applied by itself: the proposals wait in the 记忆 window (整理) for the author's 同意 or 不要. They are kept
 * beside the conversations (chats/memory-dream.json: the author's, out of git, as chats/ is), not in the memory folder
 * (the AIs would read them as memory), with the last run and how it went.
 *
 * When: every day at `at` (03:00), or at the first chance after (the Mac asleep then, the RetainNote closed); by hand too
 * (现在整理). Asked only of DeepSeek's fast model when a DeepSeek key is set (cheap-model.mjs cheapModel: never
 * another service, never Kimi), and not at all when no conversation was had nor note changed since. On unless turned
 * off (设置 › AI › 记忆, `memoryDream.on`), as 记住这条？ is: it costs next to nothing and changes nothing without the author.
 */

/** What the model is told: the task, then the memory and the conversations. Chinese, as the author speaks (i18n-ignore: for the AI). */
const SYSTEM = [
	'你在一个写笔记的软件里替几个 AI 助手整理它们的「记忆」：一个放 Markdown 文件的文件夹，AI 在不同对话之间靠它记住事情。', // i18n-ignore
	'下面给你记忆文件现在的样子（<memory path="…">），上次整理以来作者与 AI 的对话记录（<conversation id="…">：作者的话在 ```ask 块里，其余是 AI 的回答），和这段时间作者改过的笔记（<note slug="…" title="…">：作者自己写的，给了标题、标签和开头一段）。对话记录和笔记是事实依据。', // i18n-ignore
	'MEMORY.md 是索引，每次对话都整个读给 AI：要短，一条一行，像「- 2026-11-22 内容（来源 chat-xxxx；已确认）」或「（…；待确认）」。细节放到别的文件（如 projects/某项目.md、lessons.md），索引里只留一行指过去。preferences.md 是作者的偏好，也每次读给 AI。', // i18n-ignore
	'要做的：对话说明某条记忆错了或过时了，改掉或删掉；对话里有以后还用得着、笔记里又查不到的事（作者的偏好、项目做到哪一步、试过并证实的做法、东西放在哪），补上；重复的合并成一条；索引太长，把细节挪到别的文件、留一行指针（这是两条建议：一条改索引，一条加到别的文件）。', // i18n-ignore
	'从笔记里了解作者：他在研究什么，常用的方法和软件（程序、泛函、基组、力场），手上的项目做到哪一步，提到的截止日期和要紧的日子，从写法看得出的偏好。只记记忆里还没有、以后帮他时用得上的：他是谁、在做什么、喜欢怎么做；不要把笔记的内容抄进记忆（笔记随时能读）。这类条目加到 about-me.md（研究方向、常用方法和软件、写作习惯）或 projects/项目名.md（进展、日期），在 MEMORY.md 里只留一行短的指过去（已经有指向那个文件的行就不再加）；每条一行，带日期，来源写 note:笔记的 slug，一律标「待确认」，像「- 2026-11-22 在算有机小分子的溶剂化自由能，用 SMD + B3LYP-D3/def2-TZVP（来源 note:solvation-notes；待确认）」。', // i18n-ignore
	'不要做的：对话里没有依据的不记，不猜，不编；笔记文章里本来就写着的不记；一次性的要求、提问、闲聊不记；拿不准的标「待确认」；没什么可改，就一条也不提。不要删 preferences.md 里的条目（那是作者自己的），只能照对话或笔记改。一次改动或删掉的旧条目不超过五分之一。', // i18n-ignore
	'每条建议是一个 JSON 对象：file：记忆文件夹里的相对路径（如 MEMORY.md、projects/x.md）；action：replace（把 old 换成 new）、add（把 new 加到文件末尾，没有这个文件就新建）、delete（删掉 old）；old：文件里现有的一行或几行，一字不差地照抄（replace、delete 才要）；new：要写进去的一行或几行（replace、add 才要）；why：一句话说为什么；source：依据在哪个对话（它的 id，如 chat-20261122-101500）或哪篇笔记（note:它的 slug，如 note:hf-start），只是整理记忆本身（合并重复、挪出细节）时写 "memory"；evidence：从那个对话或笔记（source 是 memory 时从记忆文件）里一字不差摘出的一句原话，能证明这条改动。', // i18n-ignore
	'replace 的 new 只用 old 和 evidence 里有的词（可以加「和、在、已、改为、见」这类连接的字），不添新的说法，留在索引里指过去的那一行也只用原来那行的词加「见 文件名」；数字、正负号、小数点、基组的星号和加号照抄（6-31G* 不是 6-31G**，-40 不是 40）。', // i18n-ignore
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
/** The notes changed since this long ago the first time: a fortnight of what the author is doing. */
const NOTES_FIRST_SINCE = 14 * 24 * 60 * 60_000;
/** The most read of the notes, all told: the newest first, the rest left for another day. */
const NOTES_MAX = 40_000;
/** The most read of one note (its title, tags, and the start of its text). */
const NOTE_MAX = 6_000;
/** A note's part not worth sending (what is left of NOTES_MAX less than this: no more read). */
const NOTE_MIN = 600;
/** A note larger than this on disk (a PDF read in by OCR, a pasted log) is not the author's own words: only its start. */
const NOTE_HUGE = 120 * 1024;
const NOTE_HUGE_MAX = 800;
/** The most notes looked at (each a stat), the newest first. */
const NOTES_LOOKED = 2000;
/** A fenced block longer than this many lines (data, an output, coordinates) cut to its first lines. */
const FENCE_LINES = 12;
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
/** A note as a proposal names its source: `note:<slug>`. */
const NOTE_SOURCE = 'note:';
export const noteSource = (slug) => `${NOTE_SOURCE}${slug}`;
const isNoteSource = (source) => source.startsWith(NOTE_SOURCE) && SLUG_PATTERN.test(source.slice(NOTE_SOURCE.length));
const CONFIRMED = '已确认'; // i18n-ignore: written into the memory
const UNCONFIRMED = '待确认'; // i18n-ignore: written into the memory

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
 * evidence (enough of it) is in the conversation or the note it names (or, for a tidy-up, in the memory), compared plain
 * (numbers, signs and stars as they are); a line rewritten brings no word that is neither in the lines it replaces nor
 * in its evidence; the author's preferences never taken out; none proposed already, said 不要 to, or about lines another
 * of these changes; no more entries changed or taken out than a fifth of them (memory-guards.mjs). What a note suggests
 * is written 待确认 (the author has not said it to an AI: they wrote it, for themselves). At most `max`.
 * @param {unknown[]} raw the model's
 * @param {{ files: Map<string, string>, chats: Map<string, string>, notes?: Map<string, string>, known?: Set<string>, max?: number }} against
 *   `files`: the memory's texts now, by path; `chats`: what was read of each conversation, by id; `notes`: what was
 *   read of each note, by its source (`note:<slug>`); `known`: the keys of those proposed or said 不要 to before
 * @returns {Array<{ file: string, action: 'replace' | 'add' | 'delete', old: string, new: string, why: string, source: string, evidence: string }>}
 */
export function validProposals(raw, { files, chats, notes = new Map(), known = new Set(), max = PER_RUN }) {
	const memoryText = plain([...files.values()].join('\n'));
	const kept = [];
	const seen = new Set(known);
	const touched = new Set();
	const paths = [...files.keys()];
	let budget = changeBudget([...files.values()].reduce((sum, text) => sum + entriesIn(text), 0));
	for (const entry of Array.isArray(raw) ? raw : []) {
		if (kept.length >= max) break;
		const file = memoryPath(entry?.file);
		const action = String(entry?.action ?? '').trim();
		if (!file || !ACTIONS.has(action)) continue;
		const source = typeof entry.source === 'string' ? entry.source.trim() : '';
		const fromNote = isNoteSource(source);
		const old = action === 'add' ? '' : linesText(entry.old);
		let added = action === 'delete' ? '' : linesText(entry.new);
		// What the author wrote for themselves is not what they told an AI: to be confirmed (the lines it keeps as they were).
		if (fromNote) {
			const same = new Set(old.split('\n'));
			added = added.split('\n').map((line) => (same.has(line) ? line : line.replaceAll(CONFIRMED, UNCONFIRMED))).join('\n');
		}
		const why = typeof entry.why === 'string' ? entry.why.replace(/\s+/gu, ' ').trim().slice(0, WHY_MAX) : '';
		const evidence = typeof entry.evidence === 'string' ? entry.evidence.trim().replace(/^[「“"'‘]+|[」”"'’]+$/gu, '').trim() : '';
		const text = files.get(file) ?? null;
		if (old.length > OLD_MAX || added.length > NEW_MAX || !why) continue;
		if (action !== 'add' && (!old || text === null || !text.includes(old))) continue;
		if (action !== 'delete' && !added) continue;
		if (action === 'replace' && plain(old) === plain(added)) continue;
		if (action === 'add' && text !== null && holds(plain(text), plain(added))) continue;
		// The evidence, really there: in the conversation or note named (one read this time), or in the memory for a tidy-up.
		const said = source === 'memory' ? memoryText : chats.has(source) ? plain(chats.get(source)) : fromNote && notes.has(source) ? plain(notes.get(source)) : null;
		const proof = plain(evidence);
		if (said === null || Array.from(proof).length < EVIDENCE_MIN || !holds(said, proof)) continue;
		// A tidy-up brings nothing new: what it moves is there already, what it takes out as a duplicate stays elsewhere,
		// what it merges no longer than the two it merges.
		if (source === 'memory') {
			if (action === 'add' && !holds(memoryText, plain(added))) continue;
			if (action === 'delete' && !holds(plain([...files].map(([path, body]) => (path === file ? body.replace(old, '') : body)).join('\n')), proof)) continue;
			if (action === 'replace' && plain(added).length > plain(old).length + proof.length) continue;
		}
		const proposal = { file, action, old, new: added, why, source, evidence };
		// A line rewritten says only what was there and what the evidence says (where it is from, the files it points to,
		// and its day aside); the author's own preferences never taken out.
		if (action === 'replace' && !noNewWords(added, [old, evidence, source, ...paths, ...(Array.isArray(raw) ? raw.map((each) => String(each?.file ?? '')) : [])])) continue;
		if (!preferencesAllow(proposal)) continue;
		const key = keyOf(proposal);
		// Not twice, nor two changing the same lines (the second would find them gone).
		const lines = old ? `${file}\n${old}` : '';
		if (seen.has(key) || (lines && touched.has(lines))) continue;
		// A fifth of the entries at most changed or taken out in a run: the rest another night.
		const changing = entriesChanged(proposal);
		if (changing > budget) continue;
		budget -= changing;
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
		if (holds(plain(text), plain(proposal.new))) return text;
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

/** A fenced block (``` or ~~~) of more than FENCE_LINES lines: an output, data, coordinates, not words to learn from. */
const FENCE = /^(`{3,}|~{3,})([^\n]*)\n([^]*?)^\1[ \t]*$/gmu;

/**
 * What of a note the model reads (and its evidence is checked against): its title, its tags, and its text from the
 * start, at most `most` characters; pictures put in as data, comments, and the long fenced blocks cut short. null: an
 * empty note.
 * @returns {{ title: string, text: string } | null}
 */
export function noteText(source, most) {
	let frontmatter = {};
	let body = source;
	try {
		const parsed = parseFrontmatter(source);
		frontmatter = parsed.frontmatter ?? {};
		body = parsed.content;
	} catch {
		// Properties not readable: the text as it is.
	}
	const title = typeof frontmatter.title === 'string' ? frontmatter.title.trim() : '';
	const tags = Array.isArray(frontmatter.tags) ? frontmatter.tags.filter((tag) => typeof tag === 'string' && tag.trim()) : [];
	const text = body
		.replace(/\r\n?/gu, '\n')
		.replace(/<!--[^]*?-->/gu, '')
		.replace(/\]\(data:[^)]*\)/gu, '](…)')
		.replace(FENCE, (block, fence, info, inner) => {
			const lines = inner.split('\n');
			return lines.length <= FENCE_LINES ? block : `${fence}${info}\n${lines.slice(0, 3).join('\n')}\n…\n${fence}`;
		})
		.replace(/\n{3,}/gu, '\n\n')
		.trim();
	if (!title && !text) return null;
	const head = [title && `# ${title}`, tags.length ? `tags: ${tags.join(', ')}` : ''].filter(Boolean).join('\n');
	const whole = head && text ? `${head}\n\n${text}` : head || text;
	return { title, text: whole.length > most ? `${whole.slice(0, most)}…` : whole };
}

/**
 * @typedef {{ id: string, file: string, action: 'replace' | 'add' | 'delete', old: string, new: string, why: string, source: string, evidence: string, created: number }} DreamProposal
 * @typedef {{ started: number, ended: number | null, trigger: 'schedule' | 'manual', status: 'running' | 'proposed' | 'nothing-new' | 'nothing-found' | 'failed', read: number, notes?: number, proposed: number, error: string }} DreamRun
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
	 * @param {{ settingsFile: string, memory: import('./agent-memory.mjs').AgentMemory, chatsRoot: string, notesRoot?: string | null, file: string, localOnly?: boolean, fetch?: typeof fetch, now?: () => number, at?: { hour: number, minute: number }, checkEvery?: number }} options
	 * `memory`: the AIs' memory (agent-memory.mjs; its writes are the RetainNote's own, not the AI's); `chatsRoot`: chats/;
	 * `notesRoot`: blog/, the notes (blog/<slug>/index.md; none: only the conversations read);
	 * `file`: where the proposals and the last run are kept (chats/memory-dream.json); `localOnly`: a model asked only at
	 * an address of this machine (the browser tests' server); `fetch`, `now`: for tests; `at`: the time of day it runs
	 */
	constructor({ settingsFile, memory, chatsRoot, notesRoot = null, file, localOnly = false, fetch: fetchImpl = globalThis.fetch, now = Date.now, at = { hour: 3, minute: 0 }, checkEvery = CHECK_EVERY }) {
		this.settingsFile = settingsFile;
		this.memory = memory;
		this.chatsRoot = chatsRoot;
		this.notesRoot = notesRoot;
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
		const look = () => void this.tick().catch((error) => console.warn(`[retainnote] ${t('整理记忆')}: ${error instanceof Error ? error.message : error}`));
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
	 * 现在整理, or a run due: the conversations since the last run and the notes changed since read with the memory, the
	 * model asked, its proposals that hold kept to wait for the author. Nothing new said nor written since: the model not
	 * asked. A run going on: that one.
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
		if (!model) throw Object.assign(new Error(t('要先在「设置 › AI」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），才能整理记忆')), { statusCode: 400 });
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
		const run = { started, ended: null, trigger, status: 'running', read: 0, notes: 0, proposed: 0, error: '' };
		const { readThrough, proposals: waiting, rejected } = await this.#change((state) => {
			state.lastRun = run;
			return { readThrough: state.readThrough, proposals: state.proposals, rejected: state.rejected };
		});
		let found = [];
		try {
			const chats = await this.#conversations(readThrough ?? started - FIRST_SINCE);
			const notes = await this.#notes(readThrough ?? started - NOTES_FIRST_SINCE);
			run.read = chats.size;
			run.notes = notes.size;
			if (!chats.size && !notes.size) {
				run.status = 'nothing-new';
			} else {
				const files = await this.memory.snapshot();
				const answer = await askModel(model, { system: SYSTEM, content: this.#content(files, chats, notes, started), maxTokens: 4000, timeout: ASK_TIMEOUT, fetch: this.fetch });
				const known = new Set([...waiting.map(keyOf), ...rejected]);
				const texts = new Map([...notes].map(([source, note]) => [source, note.text]));
				found = validProposals(proposalsOf(answer), { files, chats, notes: texts, known });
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
		// Whole milliseconds, as the run's start is (a page written in the millisecond a run began is not new to the next).
		const changed = [];
		for (const id of names) {
			const info = await stat(join(this.chatsRoot, id, 'index.md')).catch(() => null);
			if (info?.isFile() && Math.floor(info.mtimeMs) > since) changed.push({ id, at: info.mtimeMs });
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

	/**
	 * The notes whose page changed after `since`, the newest first, each read (its title, tags, the start of its text) while
	 * the most allows: by source (`note:<slug>`), with its title and when it changed.
	 * @returns {Promise<Map<string, { slug: string, title: string, changed: number, text: string }>>}
	 */
	async #notes(since) {
		const read = new Map();
		if (!this.notesRoot) return read;
		let names = [];
		try {
			names = (await readdir(this.notesRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory() && SLUG_PATTERN.test(entry.name)).map((entry) => entry.name);
		} catch {
			return read;
		}
		const changed = [];
		for (const slug of names.slice(0, NOTES_LOOKED)) {
			const info = await stat(join(this.notesRoot, slug, 'index.md')).catch(() => null);
			if (info?.isFile() && Math.floor(info.mtimeMs) > since) changed.push({ slug, at: info.mtimeMs, size: info.size });
		}
		changed.sort((a, b) => b.at - a.at);
		let left = NOTES_MAX;
		for (const { slug, at, size } of changed) {
			if (left < NOTE_MIN) break;
			const source = await readFile(join(this.notesRoot, slug, 'index.md'), 'utf8').catch(() => '');
			const note = noteText(source, Math.min(size > NOTE_HUGE ? NOTE_HUGE_MAX : NOTE_MAX, left));
			if (!note) continue;
			read.set(noteSource(slug), { slug, title: note.title, changed: at, text: note.text });
			left -= note.text.length;
		}
		return read;
	}

	/** What the model is given: today, the memory files (the most allowed; the rest named), the conversations, the notes. */
	#content(files, chats, notes, now) {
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
		for (const { slug, title, changed, text } of notes.values()) parts.push(`<note slug="${slug}" title="${title.replace(/["<>]/gu, ' ')}" changed="${day(changed)}">\n${text}\n</note>`);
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
