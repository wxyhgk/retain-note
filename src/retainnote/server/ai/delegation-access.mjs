import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Which conversation the RetainNote MCP of an AI is of, for its delegation tools (the only things it may change): each
 * conversation's agent is given its id and a token for it (RETAINNOTE_CONVERSATION, RETAINNOTE_DELEGATION_TOKEN in the
 * MCP's environment: assemble.mjs's mcpServersOf), and the server takes a call only with the token of that conversation.
 *
 * The token is the conversation's alone (an HMAC of its id, with a secret made when the server starts: gone with a
 * restart, when the agents are started again anyway), and the same each time it is asked for, so a conversation made
 * ready beforehand is still taken as it was. What makes it good for a turn only is the server's check of the turn
 * (routes/conversations.mjs): at work, in a turn the author began at the desktop, or a 子 AI at its task.
 */
export class DelegationAccess {
	#secret;

	constructor(secret = randomBytes(32)) {
		this.#secret = secret;
	}

	/** The token of conversation `id`. */
	tokenOf(id) {
		return createHmac('sha256', this.#secret).update(`retainnote-delegation\0${id}`).digest('base64url');
	}

	/** Whether `token` is conversation `id`'s. */
	verify(id, token) {
		if (typeof id !== 'string' || !id || id.length > 256 || typeof token !== 'string' || token.length > 256) return false;
		const wanted = Buffer.from(this.tokenOf(id));
		const given = Buffer.from(token);
		return wanted.length === given.length && timingSafeEqual(wanted, given);
	}
}
