/**
 * A request its service would not take for what is in it (its content moderation): 「content_policy_violation」
 * (OpenAI and those after it, opencode-go), 「content_filter」 (Azure), 「data_inspection_failed」 (Alibaba),
 * 「Content Exists Risk」 (DeepSeek), or said in Chinese. Not the context's size, nor anything trying again mends: what
 * set it off is in the conversation and goes with every request after it, compacted or not (pi keeps its last turns as
 * they were, and a summary of them is asked of the same service).
 */
const REFUSED = /content[_ ]?(?:policy|management|filter)|data_inspection_failed|content exists risk|内容(?:审核|安全)|敏感(?:内容|词)|违规内容/iu;

/** Whether `message` (a failure's words) is its service refusing what it was sent. */
export function refusedByService(message) {
	return typeof message === 'string' && REFUSED.test(message);
}
