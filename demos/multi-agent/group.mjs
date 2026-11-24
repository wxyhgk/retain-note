import { randomUUID } from 'node:crypto';

/**
 * A group chat of several AIs and the author (a demo, after CopilotKit OpenBot's groups and handoffs, MIT; ideas only):
 * each AI keeps a conversation of its own and is told, each time it is asked, what was said in the group since it last
 * spoke. The author's words go to the AIs named in them with @, else to the first (the host). An AI that names
 * another on a line of its own (`@名字 要做的事`) hands that on; once all it handed on is answered, it is asked again
 * with the answers. How deep that goes and how many turns one thing the author says takes are capped: past them it is
 * refused, said in the group, not cut short.
 */

/** @typedef {{ name: string, role: string, ask: (text: string, follow: (part: { text?: string, tool?: string }) => void) => Promise<string> }} Member */
/**
 * @typedef {object} Entry one thing said in the group
 * @property {string} id
 * @property {string} from `作者`, an AI's name, or `群` (the group's own notices)
 * @property {string | null} to whom it was said to (a handoff, an answer to one), null: to all
 * @property {string} text
 * @property {string[]} tools what the AI used meanwhile, by title
 * @property {'thinking' | 'done' | 'failed' | 'refused'} status
 * @property {number} depth how many hands it went through from the author
 * @property {number} at
 */

export const AUTHOR = '作者';
export const GROUP = '群';

export class GroupChat {
	/** @type {Entry[]} */
	entries = [];
	#listeners = new Set();
	/** By name: how many entries it has seen (told what came after when next asked). */
	#seen = new Map();
	/** By name: its turn going on, so it is asked one thing at a time. */
	#busy = new Map();
	/** By name: whether it has been told who it is and how the group works. */
	#introduced = new Set();

	/**
	 * @param {Member[]} members the first is the host, who answers what is said to no one
	 * @param {{ maxDepth?: number, maxTurns?: number, now?: () => number }} [options]
	 */
	constructor(members, { maxDepth = 3, maxTurns = 8, now = Date.now } = {}) {
		if (!members.length) throw new Error('a group needs at least one AI');
		this.members = members;
		this.maxDepth = maxDepth;
		this.maxTurns = maxTurns;
		this.now = now;
	}

	/** Told `{ type: 'entry', entry }` as each entry is added or changes. */
	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#tell(entry) {
		for (const listener of this.#listeners) listener({ type: 'entry', entry: { ...entry, tools: [...entry.tools] } });
	}

	#add(fields) {
		/** @type {Entry} */
		const entry = { id: randomUUID(), to: null, tools: [], status: 'done', depth: 0, at: this.now(), ...fields };
		this.entries.push(entry);
		this.#tell(entry);
		return entry;
	}

	/** The member called `name` (as written after @), if there is one. */
	member(name) {
		return this.members.find((member) => member.name === name) ?? null;
	}

	/** The members named with @ in `text`, in the order named, each once. */
	named(text) {
		const found = [];
		for (const match of String(text).matchAll(/@([^\s@，。,.:：;；!！?？]+)/gu)) {
			const member = this.#byPrefix(match[1]);
			if (member && !found.includes(member)) found.push(member);
		}
		return found;
	}

	/** `@计算化学家` and `@计算` alike: the longest name the word begins with. */
	#byPrefix(word) {
		return [...this.members].sort((one, other) => other.name.length - one.name.length).find((member) => word.startsWith(member.name)) ?? null;
	}

	/**
	 * The handoffs in an AI's answer: each line that begins with @ and a member's name, what follows on it (and the
	 * lines after it up to a blank one or the next such line) the task. Not to itself.
	 * @returns {Array<{ to: Member, task: string }>}
	 */
	handoffsIn(text, from) {
		const handoffs = [];
		let open = null;
		for (const line of String(text).split('\n')) {
			const match = /^\s*(?:[-*]\s*)?@([^\s@，。,:：]+)[\s，,:：]*(.*)$/u.exec(line);
			const member = match ? this.#byPrefix(match[1]) : null;
			if (member && member.name !== from) {
				open = { to: member, task: `${match[1].slice(member.name.length)} ${match[2]}`.trim() };
				handoffs.push(open);
			} else if (open && line.trim()) {
				open.task = `${open.task}\n${line.trim()}`.trim();
			} else {
				open = null;
			}
		}
		return handoffs.filter((handoff) => handoff.task);
	}

	/**
	 * The author says `text`: to those named, else to the host; resolves when every turn it led to is over.
	 * @returns {Promise<void>}
	 */
	async say(text) {
		const said = this.#add({ from: AUTHOR, text });
		const run = { turns: 0 };
		const to = this.named(text);
		await Promise.all((to.length ? to : [this.members[0]]).map((member) => this.#turn(member, { from: AUTHOR, task: text, depth: 0, run, after: said })));
	}

	/**
	 * `member` asked to do `task` by `from`; its answer said in the group, what it hands on done, and then it is asked
	 * again with the answers (when there were any).
	 */
	async #turn(member, { from, task, depth, run, after, answers = null }) {
		if (run.turns >= this.maxTurns) {
			this.#add({ from: GROUP, to: from, text: `没有交给「${member.name}」：这一轮已经用了 ${this.maxTurns} 次，到上限了`, status: 'refused', depth });
			return;
		}
		run.turns += 1;
		// One thing at a time: after what it is doing.
		while (this.#busy.get(member.name)) await this.#busy.get(member.name);
		let done = () => {};
		this.#busy.set(member.name, new Promise((resolve) => (done = resolve)));
		const entry = this.#add({ from: member.name, to: from === AUTHOR || from === GROUP ? null : from, text: '', status: 'thinking', depth });
		try {
			const prompt = this.#promptFor(member, { from, task, answers, before: after });
			const text = await member.ask(prompt, (part) => {
				if (part.text) entry.text += part.text;
				if (part.tool) entry.tools.push(part.tool);
				this.#tell(entry);
			});
			entry.text = text || entry.text;
			entry.status = 'done';
			this.#tell(entry);
		} catch (error) {
			entry.status = 'failed';
			entry.text = `${entry.text}\n\n（出错了：${error instanceof Error ? error.message : error}）`.trim();
			this.#tell(entry);
			return;
		} finally {
			this.#busy.delete(member.name);
			done();
		}
		const handoffs = this.handoffsIn(entry.text, member.name);
		if (!handoffs.length) return;
		if (depth + 1 > this.maxDepth) {
			this.#add({ from: GROUP, to: member.name, text: `没有转交（${handoffs.map((handoff) => `@${handoff.to.name}`).join('、')}）：已经转了 ${this.maxDepth} 手，到上限了`, status: 'refused', depth });
			return;
		}
		const before = this.entries.length;
		await Promise.all(handoffs.map((handoff) => this.#turn(handoff.to, { from: member.name, task: handoff.task, depth: depth + 1, run, after: entry })));
		// What came back to it, the answers of those it asked: it goes on with them.
		const back = this.entries.slice(before).filter((each) => each.to === member.name && each.status === 'done' && handoffs.some((handoff) => handoff.to.name === each.from));
		if (back.length) await this.#turn(member, { from: GROUP, task: '', depth, run, after: back.at(-1), answers: back });
	}

	/** What `member` is told: who it is (the first time), what was said since it last spoke, and what it is asked. */
	#promptFor(member, { from, task, answers, before }) {
		const lines = [];
		if (!this.#introduced.has(member.name)) {
			this.#introduced.add(member.name);
			lines.push(
				`你在一个群聊里，名字是「${member.name}」。你的角色：${member.role}`,
				`群里还有作者（提问的人），以及：${this.members.filter((other) => other !== member).map((other) => `「${other.name}」（${other.role}）`).join('、')}。`,
				'需要别人帮忙时，单独起一行写「@名字 要他做的事」，把要什么结果写清楚；他们答完你会收到答案，再接着做。只在真用得上别人时才 @，不要 @ 自己，也不要为了客气 @ 人。',
				'只在当前工作目录里读写文件；不要安装软件包（pip、conda、brew 都不要），不要改这台电脑的环境；缺什么就说缺什么，用现有的东西做。',
				'回答简短，用中文。',
				'',
			);
		} else {
			lines.push(`（你是「${member.name}」。）`);
		}
		const seen = this.#seen.get(member.name) ?? 0;
		const upTo = this.entries.indexOf(before) + 1;
		const since = this.entries.slice(seen, upTo).filter((entry) => entry.from !== member.name && entry.status !== 'thinking' && !(answers ?? []).includes(entry) && entry !== before);
		this.#seen.set(member.name, Math.max(seen, upTo));
		if (since.length) lines.push('群里你上次说话以后的消息：', ...since.map((entry) => `[${entry.from}${entry.to ? ` → ${entry.to}` : ''}] ${entry.text}`), '');
		if (answers) lines.push('你托的事有回音了：', ...answers.map((entry) => `[${entry.from}] ${entry.text}`), '', '接着把事做完，给作者一个结论。');
		else lines.push(from === AUTHOR ? `作者对你说：${task}` : `「${from}」托你：${task}`);
		return lines.join('\n');
	}
}
