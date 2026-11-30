import { t } from '@blog/i18n/index.mjs';

/**
 * What went wrong with the AI, said so that someone who has never seen an API key knows what to do: a few kinds, each
 * a line and what to do about it (after Open Vetta's classifyChatError, the idea only). The service's own words are kept
 * for whoever wants them (查看原始报错), not put first.
 *
 * Those the author has to put right (no money, a key) are told apart before those that pass (too many requests, the
 * service down, the network): services answer a spent balance with a 429 too, and 「wait a moment」 would be wrong then.
 * A usage limit (usage-limits.mjs: `limit` on the item) and a conversation too long (context-budget.mjs) are said
 * elsewhere already, in words of their own.
 */
export type TroubleKind = 'no-balance' | 'no-key' | 'bad-key' | 'no-model' | 'rate' | 'busy' | 'network';

export type Trouble = {
	kind: TroubleKind;
	/** What went wrong, in a few words. */
	title: string;
	/** What to do about it. */
	hint: string;
	/** Put right in 设置 › AI › 模型和账号 (its button shown first). */
	settings: boolean;
};

// The services' words (English, Chinese), matched as they come: not the RetainNote's to translate.
const KINDS: Array<[TroubleKind, RegExp]> = [
	['no-balance', /\b402\b|insufficient[ _]?(balance|quota|funds|credit)|credit balance is too low|balance is (too low|not enough)|余额不足|欠费|arrear/iu], // i18n-ignore: a service's words
	['no-key', /no api key|api[ _-]?key (is )?(not set|missing|required|not provided|not found)|missing (an )?api[ _-]?key|还没有填.{0,24}key|未配置.{0,12}(key|密钥)|没有填.{0,12}(key|密钥)/iu], // i18n-ignore: a service's words
	['bad-key', /\b40[13]\b|invalid[ _-]?(x-)?api[ _-]?key|incorrect api key|api key.{0,40}(is )?invalid|authentication[ _]?(fails|failed|error)|unauthori[sz]ed|permission[ _]denied|please run \/login|not logged in|密钥无效|鉴权失败|认证失败/iu], // i18n-ignore: a service's words
	['no-model', /model[^.]{0,40}(not found|does not exist|not exist|is not supported|unsupported)|unknown model|no such model|模型不存在/iu], // i18n-ignore: a service's words
	['rate', /\b429\b|rate[ _-]?limit|too many requests|请求(过于|太)频繁|限流/iu], // i18n-ignore: a service's words
	['busy', /\b50[0234]\b|\b529\b|overloaded|server[ _]error|internal server|service unavailable|bad gateway|服务(繁忙|不可用|忙)/iu], // i18n-ignore: a service's words
	['network', /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|network ?error|socket hang up|getaddrinfo|connection (error|refused|reset|timed out)|timed out|无法连接|网络(错误|异常|不通)/iu], // i18n-ignore: a service's words
];

const SAID: Record<TroubleKind, Omit<Trouble, 'kind'>> = {
	'no-balance': { title: t('账户没钱了'), hint: t('到这家 AI 服务的网站充值；或者在「模型和账号」里换一家。'), settings: true },
	'no-key': { title: t('还没填这家 AI 的钥匙（API key）'), hint: t('在「模型和账号」里填上。不想弄 key 的话，换成免费的 OpenCode，不用登录。'), settings: true },
	'bad-key': { title: t('钥匙不对，或者没有权限'), hint: t('多半是复制时少了几个字，或者这把 key 已经删掉了。到「模型和账号」重新粘贴一遍；用账号登录的，重新登录一次。'), settings: true },
	'no-model': { title: t('这个模型用不了'), hint: t('名字可能写错了，或者这家已经不提供它。在输入框下面换一个模型。'), settings: false },
	rate: { title: t('请求太频繁了'), hint: t('稍等一会儿再点「重试」就好。'), settings: false },
	busy: { title: t('AI 服务那边出了问题'), hint: t('不是你的问题。过一会儿点「重试」，或者换个模型。'), settings: false },
	network: { title: t('连不上 AI 服务'), hint: t('检查一下网络；开着代理的话，看看代理通不通。然后点「重试」。'), settings: false },
};

/** What went wrong, by the words it was said in; null when they are none of these (shown as they are). */
export function troubleOf(message: string): Trouble | null {
	const found = KINDS.find(([, words]) => words.test(message));
	return found ? { kind: found[0], ...SAID[found[0]] } : null;
}

/** The card in 设置 › AI › 模型和账号 that sets up this AI (ModelsSettings' `data-settings-card`: it chooses that AI there), if it has one. */
export function settingsCardOf(agent: string | null | undefined): string | undefined {
	if (!agent) return undefined;
	if (agent === 'deepseek-harness') return 'deepseek';
	return ['pi', 'claude', 'codex', 'opencode'].includes(agent) ? agent : undefined;
}
