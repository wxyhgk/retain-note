/**
 * How much of a model's context pi is let use, and what is taken for its running out (as other agents do: Codex takes
 * no more than about 272k of a model said to hold a million; opencode compacts on a provider's overflow, said or not).
 *
 * A model's context window is what its catalogue says, not always what its service takes: opencode-go's Muse Spark is
 * listed at 1,048,576 tokens and failed past about 415k (a 400 「invalid parameters」, then timeouts), pi waiting for
 * 1M to compact. So pi compacts by a window no larger than USABLE_CONTEXT; and an error it does not know for an
 * overflow (a 400, a timeout) with the context already large is told it as one, so that pi compacts and tries once
 * again (its own recovery) instead of trying the same request three times.
 */
import { isContextOverflow } from '@earendil-works/pi-ai/compat';
import { calculateContextTokens, getLastAssistantUsage } from '@earendil-works/pi-coding-agent';

import { t } from '@blog/i18n/index.mjs';

import { refusedByService } from './refused.mjs';

/** The most of a model's context pi uses before it compacts (less pi's reserve, 16k): about 256k. */
export const USABLE_CONTEXT = 272_000;
/** Past this, an unknown failure may be the context's size. */
export const LARGE_CONTEXT = 200_000;
/** Failures a service gives for a request too large, in no words of overflow: a 400 or 413, a timeout, no answer made. */
const MAYBE_TOO_LONG = /(?:^|[\s(])(?:400|413)\b|timed? ?out|timeout|failed to generate a response/iu;

/**
 * How much of its context a session uses: pi's count (`estimate`, getContextUsage's tokens), or what its service last
 * said it used since it was last compacted (`branch`, its session's entries), the more. pi counts by characters once
 * an answer it failed with is left out (each retry given up leaves a context_edit), and characters count Chinese short:
 * a conversation the service had said was 415k, pi counted 159k. Unknown (just compacted, nothing said since) as pi has
 * it: null.
 */
export function contextTokens(estimate, branch = []) {
	if (estimate == null) return estimate;
	const usage = getLastAssistantUsage(branch.slice(branch.findLastIndex((entry) => entry.type === 'compaction') + 1));
	return Math.max(estimate, usage ? calculateContextTokens(usage) : 0);
}

/** What pi takes for `model`'s window: its own, no larger than USABLE_CONTEXT. */
export function usableWindow(model) {
	const window = model?.contextWindow ?? 0;
	return window > 0 ? Math.min(window, USABLE_CONTEXT) : window;
}

/**
 * `settings` (pi's SettingsManager) with its compaction reserve for each model raised so that pi compacts within
 * usableWindow (pi compacts past the model's window less the reserve; the reserve is used for nothing else).
 */
export function withinBudget(settings) {
	const reserve = settings.getCompactionReserveTokens.bind(settings);
	settings.getCompactionReserveTokens = (model) => {
		const own = reserve(model);
		const window = model?.contextWindow ?? 0;
		return window > USABLE_CONTEXT ? Math.max(own, window - USABLE_CONTEXT + own) : own;
	};
	return settings;
}

/**
 * The answer that failed, if it is likely the context's size (`tokens` of it used, large; a failure that may be it, not
 * known to pi for one): said as an overflow, in words pi knows, so it compacts and tries again. Otherwise undefined.
 */
export function tooLong(message, tokens) {
	if (message?.role !== 'assistant' || message.stopReason !== 'error' || !message.errorMessage) return undefined;
	if (!(tokens > LARGE_CONTEXT) || isContextOverflow(message) || !MAYBE_TOO_LONG.test(message.errorMessage)) return undefined;
	// Refused for what is in it (a 400 too): compacting keeps the last turns as they are, and is refused itself.
	if (refusedByService(message.errorMessage)) return undefined;
	// 「context length exceeded」 is what pi looks for (pi-ai's overflow.js), left in English for it. Shown only if pi's
	// compacting and trying again fails too (else the failure is left out of the conversation).
	return { ...message, errorMessage: t('对话太长了，这个服务处理不了（context length exceeded，约 {tokens} 万 token），可以新开一个对话接着做。服务说：{error}', { tokens: Math.round(tokens / 10_000), error: message.errorMessage }) };
}
