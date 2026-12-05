/**
 * What went wrong with an AI's service, by the words it said it in: the patterns the AI panel tells its kinds by
 * (src/retainnote/ai/panel/troubles.ts, after Open Vetta's classifyChatError, the idea only), here so that the server
 * tells them apart too (a 子 AI's failure: delegation-manager.mjs's `errorKind`).
 *
 * Those the author has to put right (no money, a key) come before those that pass (too many requests, the service
 * down, the network): services answer a spent balance with a 429 too.
 * @typedef {'codex-session-conflict' | 'no-balance' | 'no-key' | 'bad-key' | 'no-model' | 'rate' | 'busy' | 'network'} TroubleKind
 */

// The services' words (English, Chinese), matched as they come: not the RetainNote's to translate.
/** @type {ReadonlyArray<readonly [TroubleKind, RegExp]>} */
export const TROUBLE_PATTERNS = Object.freeze([
	['codex-session-conflict', /\bcodex_session_identity_conflict\b/u],
	['no-balance', /\b402\b|insufficient[ _]?(balance|quota|funds|credit)|credit balance is too low|balance is (too low|not enough)|余额不足|欠费|arrear/iu], // i18n-ignore: a service's words
	['no-key', /no api key|api[ _-]?key (is )?(not set|missing|required|not provided|not found)|missing (an )?api[ _-]?key|还没有填.{0,24}key|未配置.{0,12}(key|密钥)|没有填.{0,12}(key|密钥)/iu], // i18n-ignore: a service's words
	['bad-key', /\b40[13]\b|invalid[ _-]?(x-)?api[ _-]?key|incorrect api key|api key.{0,40}(is )?invalid|authentication[ _]?(fails|failed|error)|unauthori[sz]ed|permission[ _]denied|please run \/login|not logged in|密钥无效|鉴权失败|认证失败/iu], // i18n-ignore: a service's words
	['no-model', /model[^.]{0,40}(not found|does not exist|not exist|is not supported|unsupported)|unknown model|no such model|模型不存在/iu], // i18n-ignore: a service's words
	['rate', /\b429\b|rate[ _-]?limit|too many requests|请求(过于|太)频繁|限流/iu], // i18n-ignore: a service's words
	['busy', /\b50[0234]\b|\b529\b|overloaded|server[ _]error|internal server|service unavailable|bad gateway|服务(繁忙|不可用|忙)/iu], // i18n-ignore: a service's words
	['network', /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|network ?error|socket hang up|getaddrinfo|connection (error|refused|reset|timed out)|timed out|无法连接|网络(错误|异常|不通)/iu], // i18n-ignore: a service's words
]);

/** A usage limit (usage-limits.mjs says it in words of its own in the panel), a request the service gave up on. */
const SERVICE_GAVE_UP = /usage limit|limit reached|quota exceeded|额度|aborted due to timeout|request timed out|timeout/iu; // i18n-ignore: a service's words

/**
 * The kind of trouble `message` says, or null when it is none of these.
 * @param {unknown} message
 * @returns {TroubleKind | null}
 */
export function troubleKindOf(message) {
	const text = String(message ?? '');
	return TROUBLE_PATTERNS.find(([, words]) => words.test(text))?.[0] ?? null;
}

/** Whether `message` says the AI's service went wrong (a kind above, a usage limit, a request timed out). */
export function serviceTrouble(message) {
	return troubleKindOf(message) !== null || SERVICE_GAVE_UP.test(String(message ?? ''));
}
