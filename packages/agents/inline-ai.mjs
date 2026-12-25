import { t } from '@blog/i18n/index.mjs';
import { plainTell } from './telling.mjs';

/**
 * The AI in the editor (选中文字 → AI 改写, 空行按空格): one thing asked at a time of the AI chosen in the panel, in a
 * session of its own, kept ready (an agent takes seconds to start), let go once it has answered and another made
 * ready. What it is asked is to give back Markdown and nothing else: the text that goes in place of the blocks
 * selected, or that goes where the caret is; the page shows it as a change to accept or reject where it goes.
 */

/** Set in the environment of a session that only reads (InlineAi.take's `readOnly`): pi in this process heeds it. */
export const READ_ONLY_ENV = 'RETAINNOTE_READ_ONLY';
/** The adapters' modes in which they change nothing without asking: Claude Code's, Codex's. */
const READ_ONLY_MODES = ['plan', 'read-only'];

/** How long a session made ready for once (its `keepWarm`) is kept unused: as long as AgentSessions keeps its spares. */
const SPARE_TTL = 90_000;

/** Lines of the article around what is asked about, given to the AI for what comes before and after. */
const AROUND = 60;

export class InlineAi {
	/** @type {Map<string, Promise<any>>} a session ready, per AI */
	#ready = new Map();
	/** @type {Map<string, any>} what is being asked, by the page's id for it */
	#asking = new Map();
	/** @type {Map<string, { made: Promise<any>, timer: ReturnType<typeof setTimeout> }>} sessions that only read made ready for once, by AI and place */
	#spares = new Map();

	/**
	 * @param {{ sessions: import('./agent-sessions.mjs').AgentSessions, cwd: string, start: (agentId: string) => Promise<{ agent: any, env: Record<string, string>, models: any }>, tell?: import('./telling.mjs').Tell }} options
	 * `start`: what a session of that AI is started with (the service chosen for it in the panel); `tell`: how it is
	 * told what it helps change (its `editing`; none: the sessions' tell, the host's)
	 */
	constructor({ sessions, cwd, start, tell = sessions.tell ?? plainTell }) {
		this.sessions = sessions;
		this.cwd = cwd;
		this.start = start;
		this.tell = tell;
	}

	/** A session of `agentId` made ready, if none is (the author is about to ask). */
	warm(agentId) {
		if (!this.#ready.has(agentId)) {
			const made = this.start(agentId).then(({ agent, env, models }) => this.sessions.start({ agent, cwd: this.cwd, env, models, listed: false }));
			// One that failed to start is forgotten, so the next ask tries again (and says why).
			made.catch(() => this.#ready.get(agentId) === made && this.#ready.delete(agentId));
			this.#ready.set(agentId, made);
		}
		return this.#ready.get(agentId);
	}

	/** Warm a read-only writer, separate from sessions used for normal asides. */
	warmWriting(agentId) {
		return this.#keepSpare(agentId, this.cwd);
	}

	/**
	 * Asks: `mode` rewrite (the blocks `selected` rewritten) or write (something put where `before` ends and `after`
	 * begins), as `instruction` says. Resolves with the Markdown that goes there.
	 * @param {{ id: string, agent: string, options?: Record<string, string>, mode: 'rewrite' | 'write', instruction: string, article: { title: string, path: string }, selected?: string, before?: string, after?: string }} asked
	 * @param {(chunk: string) => void} [onText] Draft message text only, never tool output or thoughts.
	 */
	async ask(asked, onText) {
		if (this.#asking.has(asked.id)) throw Object.assign(new Error(t('这次写作已在进行中')), { statusCode: 409 });
		let session;
		let cancelled = false;
		const check = () => {
			if (cancelled) throw Object.assign(new Error(t('已停止')), { statusCode: 409 });
		};
		// A stop during cold start must not submit the prompt when the model finally becomes ready.
		this.#asking.set(asked.id, { cancel() { cancelled = true; session?.cancel(); } });
		try {
			session = await this.#takeSpare(asked.agent, this.cwd) ?? await this.#readOnly(asked.agent);
			check();
			const options = Object.fromEntries(Object.entries(asked.options ?? {}).filter(([id]) => session.configOptions.find((entry) => entry.id === id)?.category !== 'mode'));
			await configured(session, options);
			check();
			const messages = new Set();
			const done = new Promise((resolve) => {
				let began = false;
				const stop = session.subscribe((event) => {
					if (!cancelled && onText) {
						if (event.type === 'item' && event.item.kind === 'message' && !messages.has(event.item.id)) {
							onText((messages.size ? '\n\n' : '') + event.item.text);
							messages.add(event.item.id);
						} else if (event.type === 'append' && messages.has(event.id)) onText(event.text);
					}
					// It was told to use no tool: what it asks leave for is refused.
					if (event.type === 'item' && event.item.kind === 'permission' && !event.item.chosen) session.answer(event.item.id, null);
					if (session.state === 'running') began = true;
					else if (began) {
						stop();
						resolve();
					}
				});
			});
			session.prompt(promptFor(asked, this.tell));
			await done;
			check();
			const said = session.items.slice(session.items.findIndex((item) => item.kind === 'user') + 1);
			const failed = said.find((item) => item.kind === 'error' || item.kind === 'stop');
			if (failed) throw Object.assign(new Error(failed.kind === 'stop' ? t('已停止') : failed.message), { statusCode: failed.kind === 'stop' ? 409 : 502 });
			const text = unfenced(said.filter((item) => item.kind === 'message').map((item) => item.text).join('\n\n'));
			if (!text.trim()) throw Object.assign(new Error(t('AI 没有给出内容')), { statusCode: 502 });
			return { markdown: text };
		} finally {
			this.#asking.delete(asked.id);
			session?.close();
			if (session && !cancelled) void this.warmWriting(asked.agent).catch(() => {});
		}
	}

	/**
	 * The session made ready for `agentId`, taken (another made ready after it), its options set as the panel has them:
	 * for something else to ask in it (ai-aside.mjs); the taker closes it. `readOnly`: one begun for it that only reads.
	 */
	async take(agentId, options = {}, { readOnly = false } = {}) {
		if (readOnly) return this.#readOnly(agentId, options);
		const session = await this.warm(agentId);
		this.#ready.delete(agentId);
		void this.warm(agentId).catch(() => {});
		await configured(session, options);
		return session;
	}

	/**
	 * A session of its own, begun now (not the one kept ready), that only reads (another AI looking at an answer,
	 * ai-aside.mjs): started with RETAINNOTE_READ_ONLY (pi in this process then refuses every tool that changes
	 * something or runs a command), in its read-only mode where it has one (Claude Code's plan, Codex's read-only); what
	 * else it asks leave for, the taker refuses.
	 */
	async #readOnly(agentId, options, cwd = this.cwd) {
		const { agent, env, models } = await this.start(agentId);
		const session = await this.sessions.start({ agent, cwd, env: { ...env, [READ_ONLY_ENV]: '1' }, models, listed: false });
		const mode = session.configOptions.find((option) => option.category === 'mode' && option.type === 'select');
		const only = (mode?.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry])).find((choice) => READ_ONLY_MODES.includes(choice.value));
		await configured(session, { ...options, ...(only ? { [mode.id]: only.value } : {}) });
		return session;
	}

	/**
	 * `prompt` asked once of `agentId`, in a session begun for it that only reads (take's `readOnly`), closed after:
	 * resolves with what it said (its messages; its thinking left out). For the host's own small asks of the AI the
	 * author chose (the AI panel's suggestions when there is no cheap model; the cheap model when it is one of the
	 * panel's AIs). What it asks leave for is refused; an error, a stop, nothing said, or no answer within `timeout`:
	 * rejects. `model`: the model chosen of its models (its option of category model), if it has that one; `cwd`: where
	 * it is begun (else where the editor's AI is: the notes); `keepWarm`: another made ready after it, for the next
	 * asked of the same AI in the same place within SPARE_TTL (an agent takes seconds to start), taken if there is one.
	 * @param {string} agentId
	 * @param {string} prompt
	 * @param {{ options?: Record<string, string>, timeout?: number, model?: string, cwd?: string, keepWarm?: boolean }} [how]
	 */
	async once(agentId, prompt, { options = {}, timeout = 120_000, model = '', cwd = this.cwd, keepWarm = false } = {}) {
		const spare = keepWarm ? await this.#takeSpare(agentId, cwd) : null;
		const session = spare ?? (await this.#readOnly(agentId, options, cwd));
		// Its read-only mode kept: no mode of the options taken.
		if (spare) await configured(spare, Object.fromEntries(Object.entries(options).filter(([id]) => spare.configOptions.find((entry) => entry.id === id)?.category !== 'mode')));
		if (model) {
			const option = session.configOptions.find((entry) => entry.category === 'model' && entry.type === 'select');
			if (option) await configured(session, { [option.id]: model });
		}
		let stop = () => {};
		let timer;
		try {
			const done = new Promise((resolve, reject) => {
				let began = false;
				stop = session.subscribe((event) => {
					if (event.type === 'item' && event.item.kind === 'permission' && !event.item.chosen) session.answer(event.item.id, null);
					if (session.state === 'running') began = true;
					else if (began) resolve();
				});
				timer = setTimeout(() => {
					session.cancel();
					reject(Object.assign(new Error(t('AI 太久没有回答')), { statusCode: 504 }));
				}, timeout);
			});
			session.prompt(prompt);
			await done;
			const said = session.items.slice(session.items.findIndex((item) => item.kind === 'user') + 1);
			const failed = said.find((item) => item.kind === 'error' || item.kind === 'stop');
			if (failed) throw Object.assign(new Error(failed.kind === 'stop' ? t('已停止') : failed.message), { statusCode: 502 });
			const text = said.filter((item) => item.kind === 'message').map((item) => item.text).join('\n\n').trim();
			if (!text) throw Object.assign(new Error(t('AI 没有给出内容')), { statusCode: 502 });
			return text;
		} finally {
			clearTimeout(timer);
			stop();
			session.close();
			if (keepWarm) void this.#keepSpare(agentId, cwd).catch(() => {});
		}
	}

	/**
	 * The models of `agentId` (its option of category model: each value and name; which is chosen), as a session of it
	 * begun to only read in `cwd` says: the one made ready for once's `keepWarm`, made ready now if there is none (and
	 * left ready).
	 * @returns {Promise<{ current: string, models: Array<{ value: string, name: string }> }>}
	 */
	async models(agentId, { cwd = this.cwd } = {}) {
		const session = await this.#keepSpare(agentId, cwd);
		const option = session.configOptions.find((entry) => entry.category === 'model' && entry.type === 'select');
		const choices = (option?.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry]));
		return { current: typeof option?.currentValue === 'string' ? option.currentValue : '', models: choices.filter((choice) => typeof choice?.value === 'string').map((choice) => ({ value: choice.value, name: typeof choice.name === 'string' && choice.name ? choice.name : choice.value })) };
	}

	/** A session that only reads, of `agentId` in `cwd`, made ready (once's `keepWarm`), let go if unused for SPARE_TTL. */
	#keepSpare(agentId, cwd) {
		const key = `${agentId}\n${cwd}`;
		const kept = this.#spares.get(key);
		if (kept) return kept.made;
		const made = this.#readOnly(agentId, {}, cwd);
		const spare = { made, timer: setTimeout(() => this.#dropSpare(key, spare), SPARE_TTL) };
		spare.timer.unref?.();
		this.#spares.set(key, spare);
		made.catch(() => this.#dropSpare(key, spare));
		return made;
	}

	/** The session made ready for `agentId` in `cwd`, taken (null: none, or it failed or is not idle). */
	async #takeSpare(agentId, cwd) {
		const key = `${agentId}\n${cwd}`;
		const spare = this.#spares.get(key);
		if (!spare) return null;
		this.#spares.delete(key);
		clearTimeout(spare.timer);
		const session = await spare.made.catch(() => null);
		if (session?.state === 'idle') return session;
		session?.close();
		return null;
	}

	#dropSpare(key, spare) {
		if (this.#spares.get(key) === spare) this.#spares.delete(key);
		clearTimeout(spare.timer);
		void spare.made.then((session) => session.close(), () => {});
	}

	/** Stops what is asked under `id`. */
	cancel(id) {
		this.#asking.get(id)?.cancel();
	}
}

/** A session's options (model, effort) set to those given, where it has them (the scheduled tasks' too). */
export async function configured(session, options = {}) {
	for (const [configId, value] of Object.entries(options ?? {})) {
		const option = session.configOptions.find((entry) => entry.id === configId);
		const choices = (option?.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry]));
		if (option && option.currentValue !== value && choices.some((choice) => choice.value === value)) await session.configure(configId, value).catch(() => {});
	}
}

/**
 * What the AI is told: the article (as `tell` says: its `editing`), what is asked about and what is around it, and to
 * give back Markdown only.
 */
export function promptFor({ mode, instruction, article, selected = '', before = '', after = '' }, tell = plainTell) {
	const fence = (text) => {
		const ticks = '`'.repeat(Math.max(4, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length + 1)));
		return `${ticks}markdown\n${text}\n${ticks}`;
	};
	const tail = (text, lines) => text.split('\n').slice(-lines).join('\n').trim();
	const head = (text, lines) => text.split('\n').slice(0, lines).join('\n').trim();
	const parts = [tell.editing(article)];
	if (before.trim()) parts.push(`前文（最后 ${AROUND} 行以内）：`, fence(tail(before, AROUND))); // i18n-ignore: for the AI
	if (mode === 'rewrite') parts.push('要改的是这一段：', fence(selected.trim())); // i18n-ignore: for the AI
	else parts.push('要在这里（前文和后文之间）写新的内容。'); // i18n-ignore: for the AI
	if (after.trim()) parts.push(`后文（开头 ${AROUND} 行以内）：`, fence(head(after, AROUND))); // i18n-ignore: for the AI
	parts.push(`要求：${instruction.trim()}`); // i18n-ignore: for the AI
	parts.push(
		mode === 'rewrite'
			? '只输出改好的这一段 Markdown，它会原样换掉上面那段：不要解释，不要在外面加代码围栏，不要读写文件、不要运行命令。公式、化学式、链接、图片、文献引用、代码块等写法要保持有效。' // i18n-ignore: for the AI
			: '只输出要放进去的 Markdown，它会原样放在前文和后文之间：不要解释，不要在外面加代码围栏，不要读写文件、不要运行命令。公式、化学式、链接、图片、文献引用、代码块等按这篇的写法写。', // i18n-ignore: for the AI
	);
	return parts.join('\n\n');
}

/** A whole answer in one fence of Markdown: what is in it. */
function unfenced(text) {
	const found = /^\s*(`{3,}|~{3,})(?:markdown|md)?\s*\n([\s\S]*?)\n\1\s*$/u.exec(text);
	return (found ? found[2] : text).trim();
}
