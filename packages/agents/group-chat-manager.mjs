import { GroupChatRunner } from './group-chat-runner.mjs';
import { GroupChatScheduler, GROUP_CHAT_MEMBER_LIMIT, GROUP_CHAT_ROUND_LIMIT, DEFAULT_GROUP_CHAT_ROUNDS } from './group-chat-scheduler.mjs';

const MIN_MEMBERS = 2;

/** Hosts persistent shared-room conversations while GroupChatRunner owns their sequential Agent turns. */
export class GroupChatManager {
	#runners = new Map();
	#closedIds = new Set();
	#closed = false;

	constructor({ sessions, resolveAgent, startAgent, cwd }) {
		if (!sessions || typeof resolveAgent !== 'function' || typeof startAgent !== 'function' || !(typeof cwd === 'string' && cwd || typeof cwd === 'function')) {
			throw new TypeError('GroupChatManager needs conversations, Agent resolver, launcher and working directory');
		}
		this.sessions = sessions;
		this.resolveAgent = resolveAgent;
		this.startAgent = startAgent;
		this.cwd = cwd;
	}

	async create(agentIds, maxRounds = DEFAULT_GROUP_CHAT_ROUNDS) {
		if (this.#closed) throw Object.assign(new Error('Group chat service is closed'), { statusCode: 503 });
		if (!Array.isArray(agentIds) || agentIds.length < MIN_MEMBERS || agentIds.length > GROUP_CHAT_MEMBER_LIMIT
			|| agentIds.some((id) => typeof id !== 'string' || !id.trim()) || new Set(agentIds).size !== agentIds.length) {
			throw Object.assign(new Error(`Choose ${MIN_MEMBERS} to ${GROUP_CHAT_MEMBER_LIMIT} different Agents`), { statusCode: 400 });
		}
		if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > GROUP_CHAT_ROUND_LIMIT) {
			throw Object.assign(new Error(`maxRounds must be between 1 and ${GROUP_CHAT_ROUND_LIMIT}`), { statusCode: 400 });
		}
		const members = await Promise.all(agentIds.map(async (id) => {
			const agent = await this.resolveAgent(id);
			if (!agent) throw Object.assign(new Error(`Agent ${id} is unavailable`), { statusCode: 404 });
			return { id: agent.id, name: agent.name };
		}));
		const cwd = typeof this.cwd === 'function' ? await this.cwd() : this.cwd;
		const host = await this.sessions.startGroupHost({ agent: members[0], cwd, members, maxRounds });
		this.#runner(host);
		return host;
	}

	async say(id, text) {
		if (this.#closed) throw Object.assign(new Error('Group chat service is closed'), { statusCode: 503 });
		if (this.#closedIds.has(id)) throw Object.assign(new Error('This group chat is closed'), { statusCode: 410 });
		const session = await this.sessions.find(id);
		if (!session.groupChat) throw Object.assign(new Error('This conversation is not a group chat'), { statusCode: 409 });
		const runner = this.#runner(session);
		if (runner.isRunning) {
			runner.enqueue(text);
			await this.sessions.saveNow(session);
			return { running: Promise.resolve() };
		}
		if (session.state === 'starting') throw Object.assign(new Error('The group is starting'), { statusCode: 409 });
		const running = runner.run(text);
		await this.sessions.saveNow(session);
		return { running };
	}

	cancel(id) {
		return this.#runners.get(id)?.cancel() ?? false;
	}

	close(id) {
		this.#runners.get(id)?.close();
		this.#runners.delete(id);
		this.#closedIds.add(id);
	}

	closeAll() {
		this.#closed = true;
		for (const runner of this.#runners.values()) runner.close();
		this.#runners.clear();
		this.#closedIds.clear();
	}

	#runner(session) {
		let runner = this.#runners.get(session.id);
		if (runner) return runner;
		const room = session.groupChat;
		const scheduler = new GroupChatScheduler(room.members.map(({ id }) => id), { maxRounds: room.maxRounds });
		runner = new GroupChatRunner({
			scheduler,
			parentSession: session,
			resolveAgent: this.resolveAgent,
			startSession: async (agent, options) => {
				const launch = await this.startAgent(agent);
				return this.sessions.start({
					...launch,
					cwd: session.cwd,
					listed: false,
					mcpServers: true,
					shellSandbox: Boolean(launch.shellSandbox),
					env: { ...launch.env, ...options.env },
					signal: options.signal,
				});
			},
		});
		this.#runners.set(session.id, runner);
		return runner;
	}
}
