import { randomUUID } from 'node:crypto';

import { READ_ONLY_ENV } from './inline-ai.mjs';

const DEFAULT_TURN_TIMEOUT = 120_000;
const MAX_TURN_TIMEOUT = 15 * 60_000;

/**
 * Runs a shared room on behalf of its parent conversation. ACP session creation,
 * persistence, and the parent item's external state are host-owned interfaces.
 */
export class GroupChatRunner {
	#running = null;
	#controller = null;
	#activeSession = null;
	#sessions = new Map();
	#closed = false;

	/**
	 * @param {{ scheduler: import('./group-chat-scheduler.mjs').GroupChatScheduler,
	 *   parentSession: { id: string, addItem(item: object): void, setExternalState(state: 'running' | 'idle'): void },
	 *   resolveAgent: (id: string) => Promise<object> | object,
	 *   startSession: (agent: object, options: { env: Record<string, string>, listed: false, readOnly: true, signal: AbortSignal }) => Promise<any>,
	 *   turnTimeoutMs?: number,
	 * }} options
	 */
	constructor({ scheduler, parentSession, resolveAgent, startSession, turnTimeoutMs = DEFAULT_TURN_TIMEOUT }) {
		if (!scheduler || !parentSession || typeof parentSession.addItem !== 'function' || typeof parentSession.setExternalState !== 'function') throw new TypeError('GroupChatRunner needs a scheduler and parent session with external state');
		if (typeof resolveAgent !== 'function' || typeof startSession !== 'function') throw new TypeError('GroupChatRunner needs Agent resolver and session launcher');
		if (!Number.isInteger(turnTimeoutMs) || turnTimeoutMs < 1 || turnTimeoutMs > MAX_TURN_TIMEOUT) throw new RangeError(`turnTimeoutMs must be between 1 and ${MAX_TURN_TIMEOUT}`);
		this.scheduler = scheduler;
		this.parentSession = parentSession;
		this.resolveAgent = resolveAgent;
		this.startSession = startSession;
		this.turnTimeoutMs = turnTimeoutMs;
	}

	get isRunning() {
		return this.#running !== null;
	}

	/** Runs until the scheduler stops, or cancellation is requested. Concurrent calls share one run. */
	run(prompt) {
		if (this.#closed) return Promise.reject(new Error('Group chat is closed'));
		if (typeof prompt !== 'string' || !prompt.trim()) return Promise.reject(new TypeError('Group chat prompt must be non-empty text'));
		if (this.#running) {
			this.enqueue(prompt);
			return this.#running;
		}
		this.#addUser(prompt);
		this.#publishState();
		this.#controller = new AbortController();
		this.#running = this.#run(prompt, this.#controller.signal).finally(() => {
			this.#running = null;
			this.#controller = null;
			this.#activeSession = null;
			for (const session of this.#sessions.values()) session.close?.();
			this.#sessions.clear();
			this.parentSession.setExternalState('idle');
			this.#publishState();
		});
		return this.#running;
	}

	enqueue(prompt) {
		if (typeof prompt !== 'string' || !prompt.trim()) throw new TypeError('Group chat prompt must be non-empty text');
		this.#addUser(prompt);
		return true;
	}

	cancel() {
		if (!this.#controller) return false;
		this.#controller.abort(new Error('Group chat cancelled'));
		this.#activeSession?.cancel?.();
		this.scheduler.stop();
		this.#publishState();
		return true;
	}

	close() {
		this.#closed = true;
		this.cancel();
		for (const session of this.#sessions.values()) session.close?.();
		this.#sessions.clear();
	}

	async #run(prompt, signal) {
		const replies = [];
		this.parentSession.setExternalState('running');
		let state = this.scheduler.snapshot();
		if (state.state !== 'running') state = this.scheduler.userMessage();
		if (state.state !== 'running') return { replies, state };

		while (this.scheduler.snapshot().state === 'running' && !signal.aborted) {
			const agentId = this.scheduler.currentAgentId;
			if (!agentId) break;
			let session = this.#sessions.get(agentId) ?? null;
			try {
				const agent = await withAbort(Promise.resolve().then(() => this.resolveAgent(agentId)), signal);
				if (signal.aborted) break;
				if (!session) {
					session = await withAbort(Promise.resolve().then(() => this.startSession(agent, {
						env: { [READ_ONLY_ENV]: '1' },
						listed: false,
						readOnly: true,
						signal,
					})), signal, (lateSession) => lateSession?.close?.());
					this.#sessions.set(agentId, session);
				}
				if (signal.aborted) break;
				this.#activeSession = session;
				await ensureReadOnlyMode(session, agentId);
				const response = await runTurn(session, roomPrompt(this.parentSession.items, agent), {
					signal,
					timeoutMs: this.turnTimeoutMs,
				});
				if (signal.aborted) break;
				const clean = response.trim();
				if (!clean) throw new Error(`${agent.name ?? agentId} returned no reply`);
				this.parentSession.addItem({
					kind: 'message',
					id: randomUUID(),
					speaker: { id: agentId, name: String(agent.name ?? agentId) },
					text: clean,
				});
				replies.push({ agentId, text: clean });
				this.scheduler.finishTurn(agentId);
				this.#publishState();
			} catch (error) {
				if (signal.aborted) break;
				if (session) {
					this.#sessions.delete(agentId);
					if (this.#activeSession === session) this.#activeSession = null;
					session.close?.();
				}
				this.scheduler.finishTurn(agentId, { skip: true });
				this.#publishState();
				replies.push({ agentId, error: error instanceof Error ? error.message : String(error) });
			} finally {
				if (this.#activeSession === session) this.#activeSession = null;
			}
		}
		if (signal.aborted) this.scheduler.stop();
		return { replies, state: this.scheduler.snapshot() };
	}

	#publishState() {
		const state = this.scheduler.snapshot();
		this.parentSession.setGroupChat({
			...this.parentSession.groupChat,
			round: state.round,
			currentAgentId: state.currentAgentId,
			roomState: state.state,
		});
	}

	#addUser(text) {
		this.parentSession.addItem({ kind: 'user', id: randomUUID(), text: text.trim(), context: { article: null, selection: null, mentions: [] } });
	}
}

async function ensureReadOnlyMode(session, agentId) {
	if (agentId === 'pi') return;
	const mode = (session.configOptions ?? []).find((option) => option.category === 'mode' && option.type === 'select');
	if (!mode) throw new Error('Agent does not expose a read-only mode');
	const choices = (mode.options ?? []).flatMap((option) => Array.isArray(option.options) ? option.options : [option]);
	const readonly = choices.find((choice) => ['plan', 'read-only'].includes(choice.value));
	if (!readonly) throw new Error('Agent does not expose a read-only mode');
	if (mode.currentValue === readonly.value) return;
	if (typeof session.configure !== 'function') throw new Error('Agent session cannot enter read-only mode');
	await session.configure(mode.id, readonly.value);
}

function roomPrompt(items, agent) {
	const transcript = items.filter((item) => (item.kind === 'user' || item.kind === 'message') && typeof item.text === 'string').slice(-40);
	const room = transcript.map((item) => `${item.speaker?.name ?? (item.kind === 'user' ? '作者' : agent.name ?? agent.id)}:\n${item.text}`).join('\n\n'); // i18n-ignore: for the AI
	return `你是群聊「${String(agent.name ?? agent.id)}」的参与者。请阅读完整群聊记录，给出你自己的回应。你只能阅读和发言，不能修改文件、运行会改变状态的工具，遇到权限请求必须拒绝。请只回复本轮要发到群聊里的内容。\n\n${room}`; // i18n-ignore: Agent prompt
}

function runTurn(session, prompt, { signal, timeoutMs }) {
	if (!session || typeof session.subscribe !== 'function' || typeof session.prompt !== 'function') throw new TypeError('Agent session does not support prompt subscriptions');
	if (session.state !== 'idle') throw new Error('Agent session is not idle');
	return new Promise((resolve, reject) => {
		let began = false;
		let settled = false;
		let unsubscribe = () => {};
		const timer = setTimeout(() => finish(new Error('Agent reply timed out'), true), timeoutMs);
		timer.unref?.();
		const onAbort = () => finish(signal.reason instanceof Error ? signal.reason : new Error('Group chat cancelled'), true);
		const finish = (error, cancel, answer = '') => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			signal.removeEventListener('abort', onAbort);
			unsubscribe();
			if (cancel) session.cancel?.();
			if (error) reject(error);
			else resolve(answer);
		};
		unsubscribe = session.subscribe(() => {
			for (const item of session.items ?? []) {
				if ((item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer)) {
					if (item.kind === 'permission') session.answer?.(item.id, null);
					else session.reply?.(item.id, { action: 'decline' });
				}
			}
			if (session.state === 'running') began = true;
			else if (began) {
				const lastUser = session.items?.findLast((item) => item.kind === 'user' && !item.steer);
				if (lastUser?.turn?.ended === 'done') {
					const answer = session.items?.slice((session.items.indexOf(lastUser) + 1)).filter((item) => item.kind === 'message').map((item) => item.text).join('\n').trim() ?? '';
					finish(null, false, answer);
				} else {
					const error = session.items?.findLast((item) => item.kind === 'error')?.message;
					finish(new Error(error || 'Agent turn did not complete'), false);
				}
			}
		});
		signal.addEventListener('abort', onAbort, { once: true });
		if (signal.aborted) return onAbort();
		try {
			session.prompt(prompt);
		} catch (error) {
			finish(error instanceof Error ? error : new Error(String(error)), false);
		}
	});
}

function withAbort(promise, signal, onLateResolve = () => {}) {
	if (signal.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error('Group chat cancelled'));
	return new Promise((resolve, reject) => {
		let settled = false;
		const cleanup = () => signal.removeEventListener('abort', onAbort);
		const onAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(signal.reason instanceof Error ? signal.reason : new Error('Group chat cancelled'));
		};
		signal.addEventListener('abort', onAbort, { once: true });
		promise.then((value) => {
			if (settled) {
				if (signal.aborted) onLateResolve(value);
				return;
			}
			settled = true;
			cleanup();
			resolve(value);
		}, (error) => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(error);
		});
	});
}
