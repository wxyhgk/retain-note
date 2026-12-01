import { splitQuiet } from '@blog/agents/quiet.mjs';
import { readSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';
import { askCheap, cheapReady, noCheapSaid } from './cheap-model.mjs';
import { withoutCitations } from '@blog/document/note-citations.ts';

/**
 * 要点: what a conversation of the AI panel came to, kept so the author need not read it again — its conclusions, the
 * numbers and parameters that matter (energies, basis sets, convergence settings…), the commands and code used, what
 * went wrong and how it was put right, what is still open. Shown in a card at the top of the conversation.
 *
 * Made by the cheap model the author chose (cheap-model.mjs askCheap; none, none made) once a
 * conversation has settled (chat-settled.mjs: its last turn over half an hour), again only if it grew since; or at
 * once, asked (现在整理, 更新要点). Only for conversations with something in them: two turns or more that are not one
 * line asked and one answered, nor a scheduled task's run that found nothing ([quiet]).
 *
 * The model is given the conversation as the author and the AI said it (thinking left out, commands in a line each,
 * what they printed only when they failed), a long one cut to its start, its end and the turns between most like to
 * hold numbers, commands and errors; each thing in it numbered ([u3], [a4], [t5]). Each line it answers says which one
 * it is from, and is kept only if that is so: a number or a command is kept only if it is in that one, exactly
 * (6-31G* is not 6-31G**, -40 is not 40). Kept in chats/library.json (chat-library.mjs), each line pointing back to the
 * item it is from (its id): what a later 精华 of a folder gathers from.
 */

/** The lists of a 要点, in the order shown. */
export const SECTIONS = /** @type {const} */ (['conclusions', 'numbers', 'commands', 'pitfalls', 'open']);
/** The most of each kept. */
const CAPS = { conclusions: 5, numbers: 8, commands: 6, pitfalls: 4, open: 4 };
/** The longest line kept (longer: cut). */
const TEXT_MAX = 160;
/** The longest command or code kept. */
const CODE_MAX = 400;
/** The longest number or parameter kept. */
const VALUE_MAX = 80;

/** How much of the conversation the model is given, at most (characters): what it costs is mostly this. */
export const INPUT_MAX = 32_000;
/** Of one turn, at most (a longer one: its start and end). */
const TURN_MAX = 6_000;
/** Of what the author said, at most. */
const SAID_MAX = 1_500;
/** Of an answer: its start and its end. */
const ANSWER_HEAD = 2_000;
const ANSWER_TAIL = 600;
/** Of a tool call: the command, and the start of what it printed when it failed. */
const TOOL_MAX = 240;
const FAILED_OUTPUT = 200;
/** The tool calls of a turn given, at most. */
const TOOLS_PER_TURN = 8;
/** Given whole however long: the first turns, the last. */
const KEEP_FIRST = 2;
const KEEP_LAST = 3;

/** The fewest turns with something in them for a 要点. */
export const LEAST_TURNS = 2;
/** An answer shorter than this, with no work, is a line answered: nothing to sum up. */
const ANSWER_LEAST = 60;
const ASK_TIMEOUT = 90_000;
const MAX_TOKENS = 2_500;

/** What is told the model (i18n-ignore: for the AI). */
const SYSTEM = [
	'你在一个写笔记的软件里，给作者和 AI 助手的一段对话整理「要点」，让作者以后不用重读整段对话。作者做计算化学。', // i18n-ignore
	'对话里每一条前面有编号：[u3] 是作者说的，[a4] 是 AI 的回答，[t5] 是 AI 运行的命令或做的操作。中间省略的部分不要猜。', // i18n-ignore
	'分五类整理，每类只列真正重要的，没有就给空数组；每条是一句简短的中文（不超过 60 个字），from 写它出自的那一条的编号：', // i18n-ignore
	'conclusions：结论（最后定下来的做法、得到的结果、判断），最多 5 条。', // i18n-ignore
	'numbers：关键数字和参数（能量、基组、泛函、收敛标准、温度、步数、电荷和多重度……）。value 是数字或参数本身，必须从 from 那一条里一字不差地抄（连同单位；正负号、小数位、星号都不能改：6-31G* 和 6-31G** 不同，-40 和 40 不同）；text 是包含这个 value 的一句话。最多 8 条。', // i18n-ignore
	'commands：用过的、以后还会用的命令或代码。code 从 from 那一条里一字不差地抄（一行或一小段）；text 说它做什么。最多 6 条。', // i18n-ignore
	'pitfalls：踩过的坑：problem 是出了什么问题，fix 是怎么解决的（没解决就写空字符串，并放进 open）。最多 4 条。', // i18n-ignore
	'open：还没解决、还要做的事。最多 4 条。', // i18n-ignore
	'只写对话里明确说了的，不要推测，不要编数字；客气话、过程性的话不要。', // i18n-ignore
	'只输出一个 JSON 对象，不要别的文字，不要代码围栏：{"conclusions":[{"text":"…","from":"a4"}],"numbers":[{"text":"…","value":"…","from":"a4"}],"commands":[{"text":"…","code":"…","from":"t5"}],"pitfalls":[{"problem":"…","fix":"…","from":"a6"}],"open":[{"text":"…","from":"u7"}]}', // i18n-ignore
].join('\n');

/** Words of the transcript given the model (i18n-ignore: for the AI). */
const SAID_BY = { user: '作者', message: 'AI', tool: '操作' }; // i18n-ignore
const LEFT_OUT = (from, to) => (from === to ? `（这里省略了第 ${from} 轮）` : `（这里省略了第 ${from}–${to} 轮）`); // i18n-ignore
const CUT = '…（中间省略）…'; // i18n-ignore

/** Turns between, by how likely they hold what a 要点 keeps: numbers with units, parameters, commands, errors. */
const TELLING = /-?\d+\.\d+|kcal|kJ|eV|hartree|Hartree|Å|\bK\b|基组|泛函|收敛|converge|SCF|opt\b|freq|B3LYP|ωB97|PBE|def2|6-31|cc-pV|```|error|Error|错误|报错|失败|不收敛|解决|原因|改成/gu;

/** Whitespace made one space, ends trimmed: all that is forgiven in what must be in an item exactly. */
const squash = (text) => String(text ?? '').replace(/\s+/gu, ' ').trim();
/** What sticks to a number or name: letters, digits, and the marks of a number or a basis set. */
const WORDISH = /[0-9A-Za-z_]/u;
const SIGN = /[-+−]/u;

/**
 * Whether `value` is in `source` exactly (whitespace aside), as itself: not part of a longer number or name.
 * 「-40」 is not in 「-401」 nor 「40」 in 「-40」; 「6-31G*」 is not in 「6-31G**」, 「2.5」 not in 「2.50」, 「B3LYP」 not in
 * 「B3LYP-D3」.
 */
export function verbatim(value, source) {
	const wanted = squash(value);
	const text = squash(source);
	if (!wanted) return false;
	const first = wanted[0];
	const last = wanted.at(-1);
	for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
		const before = text[at - 1] ?? '';
		const after = text[at + wanted.length] ?? '';
		const next = text[at + wanted.length + 1] ?? '';
		// Glued on before: a longer number or name; a sign before a number (40 of -40) or a decimal point.
		if (WORDISH.test(first) && (WORDISH.test(before) || before === '.')) continue;
		if (/\d/u.test(first) && SIGN.test(before)) continue;
		// Glued on after: more digits or letters, more stars (6-31G* of 6-31G**), more decimals (2.5 of 2.50), a
		// longer name (B3LYP of B3LYP-D3, 6-31 of 6-31+G).
		if (WORDISH.test(last) && WORDISH.test(after)) continue;
		if ((WORDISH.test(last) || last === '*') && after === '*') continue;
		if (/\d/u.test(last) && after === '.' && /\d/u.test(next)) continue;
		if (WORDISH.test(last) && (after === '-' || after === '+') && WORDISH.test(next)) continue;
		return true;
	}
	return false;
}

/** Whether an answer is a scheduled task's that found nothing ([quiet]). */
const quietAnswer = (item) => item.kind === 'message' && (typeof item.quiet === 'number' || splitQuiet(item.text).quiet);

/** A tool call's command (as the panel shows it: tool-words.ts commandOf), or its title. */
function commandOf(item) {
	const input = item.rawInput && typeof item.rawInput === 'object' ? item.rawInput : null;
	const command = typeof input?.command === 'string' ? input.command : Array.isArray(input?.command) ? input.command.join(' ') : '';
	return (command || item.title || '').replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*/u, '');
}

/** What a tool call printed (its output, the words of its content). */
function outputOf(item) {
	const words = (Array.isArray(item.content) ? item.content : []).map((part) => (part?.type === 'content' ? (part.content?.text ?? '') : '')).filter(Boolean);
	return [typeof item.output === 'string' ? item.output : '', ...words].filter(Boolean).join('\n');
}

/** All the words of an item a line of the 要点 may be from (what is checked against). */
export function wordsOf(item) {
	if (item.kind === 'user') return [item.text ?? '', ...(Array.isArray(item.pastes) ? item.pastes : [])].join('\n');
	// Its citations of the notes' lines (`[slug#L12-L18]`) are not words of it: not given the model, nor checked against.
	if (item.kind === 'message') return withoutCitations(item.text ?? '');
	if (item.kind === 'tool') return [item.title ?? '', commandOf(item), outputOf(item)].join('\n');
	return '';
}

/**
 * A conversation's turns: each begun by what the author said (not a 插话: that is of the turn it was said in), with
 * what came of it. What came before anything was said (none, mostly) is left out.
 * @param {Array<Record<string, any>>} items
 */
export function turnsOf(items) {
	const turns = [];
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) turns.push({ ask: item, items: [item] });
		else turns.at(-1)?.items.push(item);
	}
	return turns;
}

/** Whether a turn has something in it: not a scheduled task's that found nothing, not one line asked and one answered. */
export function substantive(turn) {
	const answers = turn.items.filter((item) => item.kind === 'message' && String(item.text ?? '').trim());
	if (!answers.length || answers.every(quietAnswer)) return false;
	const said = answers.filter((item) => !quietAnswer(item)).reduce((sum, item) => sum + String(item.text).trim().length, 0);
	const worked = turn.items.some((item) => item.kind === 'tool');
	return said >= ANSWER_LEAST || worked;
}

/** How many turns of `items` have something in them. */
export const turnsWorth = (items) => turnsOf(items).filter(substantive).length;

/** How many times the author has spoken since the item `upTo` (all of them if it is gone: gone back from). */
export function saidSince(items, upTo) {
	const from = items.findIndex((item) => item.id === upTo);
	return items.slice(from + 1).filter((item) => item.kind === 'user' && !item.steer).length;
}

/** `text` cut to `most`: its start and its end, what is between said to be left out. */
function cut(text, head, tail = 0) {
	const words = String(text ?? '').trim();
	if (words.length <= head + tail) return words;
	return `${words.slice(0, head)}\n${CUT}\n${tail ? words.slice(-tail) : ''}`.trimEnd();
}

/**
 * The conversation as the model is given it, within INPUT_MAX: each turn's lines, numbered; long turns cut to their
 * start and end; too many, the first and last kept and those between most likely to tell. `refs`: each number's item.
 * @param {Array<Record<string, any>>} items
 */
export function transcriptOf(items, { title = '', max = INPUT_MAX } = {}) {
	/** @type {Map<string, Record<string, any>>} */
	const refs = new Map();
	let counter = 0;
	const numbered = (item, prefix) => {
		counter += 1;
		const ref = `${prefix}${counter}`;
		refs.set(ref, item);
		return ref;
	};
	const turns = turnsOf(items);
	const rendered = turns.map((turn, index) => {
		const lines = [];
		let tools = 0;
		for (const item of turn.items) {
			if (item.kind === 'user') {
				const said = cut(item.text, SAID_MAX);
				if (said) lines.push(`[${numbered(item, 'u')}] ${SAID_BY.user}${item.steer ? '（插话）' : ''}：${said}`); // i18n-ignore: for the AI
			} else if (item.kind === 'message') {
				if (quietAnswer(item)) continue;
				// Without its citations (`[hf#L12]`): not taken for the transcript's own marks ([a4]), nor copied into the 要点.
				const said = cut(withoutCitations(item.text ?? ''), ANSWER_HEAD, ANSWER_TAIL);
				if (said) lines.push(`[${numbered(item, 'a')}] ${SAID_BY.message}：${said}`);
			} else if (item.kind === 'tool') {
				// Commands, changes to files; what was read and searched for is the way, not what was found.
				if (!['execute', 'edit', 'delete', 'move'].includes(item.toolKind) || tools >= TOOLS_PER_TURN) continue;
				tools += 1;
				const failed = item.status === 'failed';
				const what = item.toolKind === 'execute' ? `运行 ${cut(commandOf(item), TOOL_MAX)}` : `${cut(item.title, TOOL_MAX)}`; // i18n-ignore: for the AI
				const printed = failed ? cut(outputOf(item), FAILED_OUTPUT) : '';
				lines.push(`[${numbered(item, 't')}] ${SAID_BY.tool}：${what}${failed ? '（失败）' : ''}${printed ? `\n输出：${printed}` : ''}`); // i18n-ignore: for the AI
			}
		}
		let text = `<turn n="${index + 1}">\n${lines.join('\n')}\n</turn>`;
		if (text.length > TURN_MAX) text = `${text.slice(0, TURN_MAX - 1200)}\n${CUT}\n${text.slice(-1000)}`;
		return { index, text, score: (text.match(TELLING) ?? []).length / Math.sqrt(text.length) };
	});
	const head = title ? `<title>${title}</title>\n` : '';
	let kept = rendered;
	if (rendered.reduce((sum, turn) => sum + turn.text.length + 1, head.length) > max) {
		const must = new Set([...rendered.slice(0, KEEP_FIRST), ...rendered.slice(-KEEP_LAST)].map((turn) => turn.index));
		let room = max - head.length - rendered.filter((turn) => must.has(turn.index)).reduce((sum, turn) => sum + turn.text.length + 1, 0);
		const chosen = new Set(must);
		for (const turn of rendered.filter((each) => !must.has(each.index)).sort((a, b) => b.score - a.score)) {
			if (turn.text.length + 40 > room) continue;
			chosen.add(turn.index);
			room -= turn.text.length + 40;
		}
		kept = rendered.filter((turn) => chosen.has(turn.index));
	}
	// Turns left out said to be, where they were.
	const parts = [];
	let next = 0;
	for (const turn of kept) {
		if (turn.index > next) parts.push(LEFT_OUT(next + 1, turn.index));
		parts.push(turn.text);
		next = turn.index + 1;
	}
	if (next < rendered.length) parts.push(LEFT_OUT(next + 1, rendered.length));
	// The numbers of items in turns left out are not to be answered with.
	const shown = new Set(kept.flatMap((turn) => [...turn.text.matchAll(/^\[([uat]\d+)\]/gmu)].map((match) => match[1])));
	for (const ref of [...refs.keys()]) if (!shown.has(ref)) refs.delete(ref);
	return { text: `${head}<conversation>\n${parts.join('\n')}\n</conversation>`, refs, turns: turns.length, shown: kept.length };
}

/** The model's answer as an object; what is not JSON, null. */
export function answerOf(answer) {
	const text = String(answer ?? '');
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) return null;
	try {
		const parsed = JSON.parse(text.slice(start, end + 1));
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

/** A line, in a line, no longer than `most` (longer: cut, …). */
const line = (value, most = TEXT_MAX) => {
	const text = squash(value);
	return text.length > most ? `${text.slice(0, most - 1)}…` : text;
};

/**
 * What the model answered (answerOf), kept only as far as it holds: each line from an item it was given (`refs`: its
 * number to the item), a number or a command in that item exactly; none twice; so many of each at most. Each kept
 * pointing to its item's id.
 * @param {Record<string, any> | null} raw
 * @param {Map<string, Record<string, any>>} refs
 */
export function validDigest(raw, refs) {
	const lists = Object.fromEntries(SECTIONS.map((section) => [section, []]));
	if (!raw) return lists;
	for (const section of SECTIONS) {
		const given = Array.isArray(raw[section]) ? raw[section] : [];
		const seen = new Set();
		for (const entry of given) {
			if (lists[section].length >= CAPS[section]) break;
			if (!entry || typeof entry !== 'object') continue;
			const item = refs.get(String(entry.from ?? '').replace(/^\[|\]$/gu, '').trim());
			if (!item) continue;
			const words = wordsOf(item);
			let kept = null;
			if (section === 'numbers') {
				const value = squash(entry.value);
				if (!value || value.length > VALUE_MAX || !verbatim(value, words)) continue;
				const text = line(entry.text);
				// The line says the number as it is (or is only the number).
				kept = { text: text && verbatim(value, text) ? text : value, value };
			} else if (section === 'commands') {
				const code = String(entry.code ?? '').trim();
				if (!code || code.length > CODE_MAX || !verbatim(code, words)) continue;
				kept = { text: line(entry.text), code };
			} else if (section === 'pitfalls') {
				const problem = line(entry.problem);
				if (!problem) continue;
				kept = { problem, fix: line(entry.fix) };
			} else {
				const text = line(entry.text);
				if (!text) continue;
				kept = { text };
			}
			const key = squash(kept.value ?? kept.code ?? kept.problem ?? kept.text);
			if (seen.has(key)) continue;
			seen.add(key);
			lists[section].push({ ...kept, from: item.id });
		}
	}
	return lists;
}

/** The section titles of a 要点 as Markdown (i18n-ignore: written into what is copied, and told the AIs). */
const MARKDOWN_TITLES = { conclusions: '结论', numbers: '关键数字和参数', commands: '用过的命令和代码', pitfalls: '踩过的坑', open: '还没解决的' }; // i18n-ignore

/** A time as the 要点 says it: 2026-11-22 10:30, this machine's. */
const stamp = (ms) => {
	const date = new Date(ms);
	const two = (value) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
};

/**
 * A 要点 as Markdown: 复制 in its card, and for whatever reads conversations by their 要点 rather than whole (整理记忆,
 * a folder's 精华). `title`: the conversation's, as a heading; `level`: of that heading (its sections one below).
 * @param {Record<string, any> | null} digest
 * @param {{ title?: string, level?: number }} [options]
 */
export function digestMarkdown(digest, { title = '', level = 2 } = {}) {
	if (!digest) return '';
	const hashes = (depth) => '#'.repeat(Math.min(6, depth));
	const parts = [`${hashes(level)} ${title ? `${title}：要点` : '要点'}`, `截至 ${stamp(digest.at)}`]; // i18n-ignore: written as Markdown
	for (const section of SECTIONS) {
		const entries = Array.isArray(digest[section]) ? digest[section] : [];
		if (!entries.length) continue;
		const lines = entries.map((entry) => {
			if (section === 'commands') return entry.code.includes('\n') ? `- ${entry.text}\n\n  \`\`\`\n${entry.code.replace(/^/gmu, '  ')}\n  \`\`\`` : `- ${entry.text}${entry.text ? '：' : ''}\`${entry.code}\``;
			if (section === 'pitfalls') return `- ${entry.problem}${entry.fix ? ` → ${entry.fix}` : ''}`;
			return `- ${entry.text}`;
		});
		parts.push(`${hashes(level + 1)} ${MARKDOWN_TITLES[section]}\n\n${lines.join('\n')}`);
	}
	return `${parts.join('\n\n')}\n`;
}

/**
 * A conversation's 要点 as Markdown, from the library (chat-library.mjs), or '' when it has none: for those that would
 * read a conversation by its 要点 (整理记忆 may, later: memory-dream.mjs reads conversations whole now).
 * @param {import('./chat-library.mjs').ChatLibrary} library
 */
export async function readDigestMarkdown(library, id, options = {}) {
	return digestMarkdown(await library.digest(id), options);
}

export class ChatDigest {
	/** By conversation: the 要点 being made. */
	#making = new Map();
	#listeners = new Set();

	/**
	 * @param {{ settingsFile: string, library: import('./chat-library.mjs').ChatLibrary, conversations: { find(id: string): Promise<any> }, localOnly?: boolean, fetch?: typeof fetch, now?: () => number, max?: number }} options
	 * `library`: where 要点 are kept; `conversations`: AgentSessions (its find); `localOnly`: a model asked only at an
	 * address of this machine (the browser tests' server); `fetch`, `now`, `max` (of what the model is given): for tests
	 */
	constructor({ settingsFile, library, conversations, localOnly = false, fetch: fetchImpl = globalThis.fetch, now = Date.now, max = INPUT_MAX }) {
		this.settingsFile = settingsFile;
		this.library = library;
		this.conversations = conversations;
		this.localOnly = localOnly;
		this.fetch = fetchImpl;
		this.now = now;
		this.max = max;
	}

	/** Told of each conversation whose 要点 is begun or made (its id); returns the function that stops it. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#told(id) {
		for (const listener of this.#listeners) {
			try {
				listener(id);
			} catch {
				// The listener's.
			}
		}
	}

	/**
	 * The cheap model asked (cheapReady's), with the settings it is asked by, if any: none chosen (or no key), turned off
	 * (`chatDigest.on`), or not of this machine in tests.
	 */
	async #model() {
		const settings = await readSettings(this.settingsFile);
		if (settings.chatDigest && typeof settings.chatDigest === 'object' && settings.chatDigest.on === false) return { model: null, why: 'off' };
		const ready = cheapReady(settings, { localOnly: this.localOnly });
		if (!ready.ready) return { model: null, why: 'no-key' };
		return { model: { ...ready, settings }, why: '' };
	}

	/**
	 * What the card shows of a conversation: its 要点 (null: none yet), how many times the author spoke since, whether
	 * it is worth one, one being made, and why none can be (`no-key`, `off`).
	 */
	async shown(id) {
		const session = await this.conversations.find(id);
		const items = session.items ?? [];
		const digest = await this.library.digest(id);
		const { model, why } = await this.#model();
		return {
			digest,
			stale: digest ? saidSince(items, digest.upTo) : 0,
			// Gone back from since (回退): what it was made up to is no more.
			changed: Boolean(digest && !items.some((item) => item.id === digest.upTo)),
			worth: turnsWorth(items) >= LEAST_TURNS,
			making: this.#making.has(id),
			canMake: Boolean(model),
			why,
			markdown: digest ? digestMarkdown(digest, { title: session.summary?.().title ?? '' }) : '',
		};
	}

	/**
	 * A settled conversation (chat-settled.mjs): its 要点 made if it is worth one and has none, or grew since. Never
	 * throws; resolves with the 要点 made, or null.
	 */
	async settled(session) {
		try {
			const items = session.items ?? [];
			if (turnsWorth(items) < LEAST_TURNS) return null;
			const kept = await this.library.digest(session.id);
			if (kept && items.some((item) => item.id === kept.upTo) && saidSince(items, kept.upTo) === 0) return null;
			const { model } = await this.#model();
			if (!model) return null;
			return await this.#claim(session, model, 'settled');
		} catch (error) {
			console.warn(`[retainnote] 要点: ${error instanceof Error ? error.message : error}`); // i18n-ignore: a log line
			return null;
		}
	}

	/** 现在整理, 更新要点: the 要点 made now (or the one being made, waited for); refused if there is nothing to make it of. */
	async make(id) {
		const session = await this.conversations.find(id);
		if (session.state === 'running' || session.state === 'starting') throw Object.assign(new Error(t('它还在回答，等它答完再整理')), { statusCode: 409 });
		if (turnsWorth(session.items ?? []) < LEAST_TURNS) throw Object.assign(new Error(t('这段对话太短，没什么可整理的')), { statusCode: 400 });
		const { model, why } = await this.#model();
		if (!model) throw Object.assign(new Error(why === 'off' ? t('整理要点已关掉') : noCheapSaid(t('才能整理要点'))), { statusCode: 400 });
		return this.#claim(session, model, 'manual');
	}

	#claim(session, model, trigger) {
		const going = this.#making.get(session.id);
		if (going) return going;
		const made = this.#make(session, model, trigger).finally(() => {
			this.#making.delete(session.id);
			this.#told(session.id);
		});
		this.#making.set(session.id, made);
		this.#told(session.id);
		return made;
	}

	async #make(session, model, trigger) {
		const items = [...(session.items ?? [])];
		const upTo = items.at(-1)?.id ?? null;
		const title = session.summary?.().title ?? '';
		const { text, refs, turns } = transcriptOf(items, { title, max: this.max });
		const answer = await askCheap(model.settings, { system: SYSTEM, content: text, maxTokens: MAX_TOKENS, timeout: ASK_TIMEOUT, localOnly: this.localOnly, fetch: this.fetch });
		const lists = validDigest(answerOf(answer), refs);
		const digest = { at: this.now(), upTo, turns, model: model.model || model.name, trigger, size: { input: SYSTEM.length + text.length, output: String(answer ?? '').length }, ...lists };
		// Deleted meanwhile: not kept for it.
		const still = await this.conversations.find(session.id).catch(() => null);
		if (!still) return digest;
		await this.library.setDigest(session.id, digest);
		return digest;
	}
}
