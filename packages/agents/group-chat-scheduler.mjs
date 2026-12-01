// Scheduling model inspired by TogoSpace's RoomScheduler
// (alexazhou/TogoSpace, 94f48af9caaf124f889281de39f15aeee97b858e).
// This is an original JavaScript state machine without database or event-bus code.

export const GROUP_CHAT_MEMBER_LIMIT = 4;
export const GROUP_CHAT_ROUND_LIMIT = 10;
export const DEFAULT_GROUP_CHAT_ROUNDS = 3;

const STATES = new Set(['waiting', 'running', 'stopped']);
const STOP_REASONS = new Set(['manual', 'max-rounds', 'all-skipped']);

/**
 * In-memory round-robin scheduler for a shared conversation. Persistence,
 * agent startup, and delivery are owned by the host.
 */
export class GroupChatScheduler {
	#members;
	#maxRounds;
	#state = 'waiting';
	#round = 0;
	#index = null;
	#lastSpeaker = null;
	#skipped = new Set();
	#stopReason = null;

	/** @param {string[]} members ordered Agent ids @param {{ maxRounds?: number }} [options] */
	constructor(members, { maxRounds = DEFAULT_GROUP_CHAT_ROUNDS } = {}) {
		if (!Array.isArray(members) || members.length < 2 || members.length > GROUP_CHAT_MEMBER_LIMIT) {
			throw new RangeError(`A group chat must have 2 to ${GROUP_CHAT_MEMBER_LIMIT} members`);
		}
		if (members.some((id) => typeof id !== 'string' || !id.trim()) || new Set(members).size !== members.length) {
			throw new TypeError('Group chat member ids must be unique, non-empty strings');
		}
		if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > GROUP_CHAT_ROUND_LIMIT) {
			throw new RangeError(`Group chat maxRounds must be between 1 and ${GROUP_CHAT_ROUND_LIMIT}`);
		}
		this.#members = [...members];
		this.#maxRounds = maxRounds;
	}

	start() {
		if (this.#state !== 'waiting') return this.snapshot();
		this.#begin();
		return this.snapshot();
	}

	/** Completes the active speaker's slot, optionally passing it. Wrong speakers cannot advance the room. */
	finishTurn(agentId, { skip = false } = {}) {
		if (this.#state !== 'running' || this.currentAgentId !== agentId) return false;
		if (typeof skip !== 'boolean') throw new TypeError('skip must be a boolean');
		if (skip) this.#skipped.add(agentId);
		else this.#lastSpeaker = agentId;

		this.#index = (this.#index + 1) % this.#members.length;
		if (this.#members.every((member) => this.#skipped.has(member))) {
			this.#stop('all-skipped');
		} else if (this.#index === 0) {
			if (this.#round >= this.#maxRounds) this.#stop('max-rounds');
			else this.#round += 1;
		}
		return this.snapshot();
	}

	/** A user message wakes a waiting room. While a turn is running, it leaves the current speaker in place. */
	userMessage() {
		if (this.#state === 'running') return this.snapshot();
		this.#round = 0;
		this.#index = null;
		this.#lastSpeaker = null;
		this.#skipped.clear();
		this.#stopReason = null;
		this.#begin();
		return this.snapshot();
	}

	stop() {
		if (this.#state === 'running') this.#stop('manual');
		return this.snapshot();
	}

	get currentAgentId() {
		return this.#state === 'running' && this.#index !== null ? this.#members[this.#index] : null;
	}

	snapshot() {
		return {
			state: this.#state,
			members: [...this.#members],
			currentAgentId: this.currentAgentId,
			round: this.#round,
			maxRounds: this.#maxRounds,
			lastSpeaker: this.#lastSpeaker,
			skipped: [...this.#skipped],
			stopReason: this.#stopReason,
		};
	}

	#begin() {
		this.#round = 1;
		this.#index = 0;
		this.#skipped.clear();
		this.#stopReason = null;
		this.#state = 'running';
	}

	#stop(reason) {
		this.#state = 'stopped';
		this.#index = null;
		this.#stopReason = reason;
	}
}
