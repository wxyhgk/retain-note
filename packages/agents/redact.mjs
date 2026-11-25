import { homedir } from 'node:os';

/**
 * What an agent wrote of itself (its stderr, an error's words) made fit to be shown and sent on: the panel shows it,
 * and a notice may take it off this machine (QQ, a mail). Cut to its last 4 KB, this machine's home folder said as
 * `~`, and what lets one in taken out: bearer tokens, keys (`sk-…`, `ghp_…`, Slack's `xox…-`), API-key and Basic
 * headers, sign-in and pairing addresses.
 *
 * After t3code's packages/provider-acp/src/server/stderr.ts (MIT, Copyright (c) 2026 T3 Tools Inc.;
 * THIRD_PARTY_NOTICES.md).
 */

/** How much of what an agent wrote of itself is kept. */
export const KEPT_CHARACTERS = 4096;

const PAIRING_URL = /https?:\/\/[^\s]*\/pair#[^\s]*/giu;
const SIGN_IN_URL = /https?:\/\/accounts\.google\.com[^\s]*/giu;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._\-+=/]+/giu;
const BASIC_AUTH = /\bAuthorization:\s*Basic\s+\S+/giu;
const API_KEY_HEADER = /\bx-api-key:\s*\S+/giu;
const SECRET_TOKEN = /\b(?:sk-[A-Za-z0-9][A-Za-z0-9_-]{7,}|ghp_[A-Za-z0-9]+|xox[a-zA-Z]-[A-Za-z0-9-]+)\b/gu;

/** `text` with `chunk` after it, no more than its last KEPT_CHARACTERS. */
export function keptTail(text, chunk) {
	const next = `${text}${chunk}`;
	return next.length <= KEPT_CHARACTERS ? next : next.slice(-KEPT_CHARACTERS);
}

/**
 * `text` with this machine's home folder said as `~` and what lets one in taken out (see above); its last
 * KEPT_CHARACTERS.
 * @param {string} text
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [where] the home folder (this machine's, by default) and the
 *   environment whose HOME / USERPROFILE are also taken for one
 */
export function redacted(text, { home = homedir(), env = process.env } = {}) {
	let result = String(text ?? '').replaceAll('\0', '');
	if (result.length > KEPT_CHARACTERS) result = result.slice(-KEPT_CHARACTERS);
	const homes = [env.HOME, env.USERPROFILE, home].filter((value) => typeof value === 'string' && value.length > 1);
	// The longest first: /Users/a/b before /Users/a, were both given.
	for (const folder of [...new Set(homes)].sort((a, b) => b.length - a.length)) result = result.split(folder).join('~');
	return result
		.replace(PAIRING_URL, '[pairing-url]')
		.replace(SIGN_IN_URL, '[sign-in-url]')
		.replace(BEARER_TOKEN, 'Bearer [redacted]')
		.replace(BASIC_AUTH, 'Authorization: Basic [redacted]')
		.replace(API_KEY_HEADER, 'x-api-key: [redacted]')
		.replace(SECRET_TOKEN, '[redacted]')
		.trim();
}
