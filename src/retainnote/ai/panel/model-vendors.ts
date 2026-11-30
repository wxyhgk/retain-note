import { t } from '@blog/i18n/index.mjs';
import type { Vendor } from '../logos/logos.ts';

/**
 * Whose a model is, and what the model menu (ModelMenu.tsx) calls it: here, with nothing of React's, so node's tests
 * can look at them (tests/ai-model-vendor.test.ts).
 */

/** Names written as their makers write them, in a model's id made readable. */
const SPELLED: Record<string, string> = { deepseek: 'DeepSeek', gpt: 'GPT', glm: 'GLM', kimi: 'Kimi', qwen: 'Qwen', minimax: 'MiniMax', grok: 'Grok', gemini: 'Gemini', mimo: 'MiMo', o3: 'o3', o4: 'o4' };

/** A model's id, not a name for people: `deepseek/deepseek-v4-pro`, `openrouter/meta-llama/llama-4-maverick`. */
const ID = /^[a-z0-9][\w.:-]*(\/[\w.:@-]+)*$/u;

type Named = { value: string; name: string; description?: string | null };

/**
 * A model as the menu names it: what its adapter calls it, an id made readable (`deepseek/deepseek-v4-pro` →
 * DeepSeek V4 Pro, `claude-haiku-4-5` → Haiku 4.5); Claude Code's default, by the model it stands for. A name said
 * with the service it is had through (OpenCode's `cloudflare-ai-gateway/Muse Spark`): without it (routeOf says it).
 */
export function modelName(choice: Named): string {
	if (choice.value === 'default' && choice.description && choice.description.length <= 24) return choice.description;
	const name = choice.name.trim();
	if (!ID.test(name)) return routeOf(name) ? name.slice(name.lastIndexOf('/') + 1).trim() : name;
	const id = name.split('/').pop()!.replace(/-\d{8}$/u, '').replace(/^claude-/u, '');
	const words = id.split(/[-_]/u);
	const out: string[] = [];
	for (const word of words) {
		// Versions written with dots: 4-5 → 4.5.
		if (/^\d+$/u.test(word) && /\d$/u.test(out.at(-1) ?? '')) out[out.length - 1] += `.${word}`;
		else out.push(SPELLED[word] ?? (/^[a-z]\d/u.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)));
	}
	return out.join(' ');
}

/**
 * The service a readable name says it is had through, before its last `/` (`cloudflare-ai-gateway/Muse Spark` →
 * cloudflare-ai-gateway); none for an id (`deepseek/deepseek-v4-pro`: modelName drops its service as it always has).
 */
export function routeOf(name: string): string | null {
	const at = name.lastIndexOf('/');
	// Said around a `/` with no spaces (a `w/ reasoning` in what it is said to be is not a service).
	if (at <= 0 || /\s/u.test(name[at - 1]!) || !/\S/u.test(name[at + 1] ?? ' ') || ID.test(name.trim())) return null;
	return name.slice(0, at).trim() || null;
}

/**
 * The makers, in the order the picker groups their models, with the names their groups go by and how their models'
 * ids and names say them. `gateway`: a service models are had through (its own logo), told only when the model is not.
 * `over`: a maker whose models' names say whose model theirs was made from (`llama-3.1-nemotron-ultra` is NVIDIA's,
 * `deepseek-r1-distill-qwen` DeepSeek's), looked for before the others.
 */
export const VENDORS: Array<{ id: Vendor; name: string; match: RegExp; gateway?: true; over?: true }> = [
	{ id: 'claude', name: 'Claude', match: /claude|anthropic|opus|sonnet|haiku|fable/u },
	{ id: 'openai', name: 'OpenAI', match: /gpt|openai|codex|\bo[134]\b/u },
	{ id: 'gemini', name: 'Gemini', match: /gemini|gemma|google|\bpalm\b|learnlm|vertex/u },
	{ id: 'meta', name: 'Meta', match: /\bllama|\bmeta\b|meta-llama|\bmuse\b/u },
	{ id: 'deepseek', name: 'DeepSeek', match: /deepseek/u, over: true },
	{ id: 'kimi', name: 'Kimi', match: /kimi|moonshot/u },
	{ id: 'qwen', name: t('通义千问'), match: /qwen|qwq|qvq|tongyi|alibaba|dashscope|bailian/u },
	{ id: 'zhipu', name: t('智谱 GLM'), match: /glm|zhipu|zai/u },
	{ id: 'minimax', name: 'MiniMax', match: /minimax|\babab/u },
	{ id: 'grok', name: 'Grok', match: /grok|xai/u },
	{ id: 'xiaomi', name: t('小米 MiMo'), match: /mimo|xiaomi/u },
	{ id: 'mistral', name: 'Mistral', match: /mistral|mixtral|codestral|devstral|magistral|ministral|pixtral|voxtral/u },
	{ id: 'doubao', name: t('字节 豆包'), match: /doubao|bytedance|seed-oss|\bseed-?\d|volcengine/u },
	{ id: 'hunyuan', name: t('腾讯混元'), match: /hunyuan|tencent|\bhy-?\d/u },
	{ id: 'wenxin', name: t('百度文心'), match: /ernie|wenxin|baidu|qianfan/u },
	{ id: 'stepfun', name: t('阶跃星辰'), match: /stepfun|\bstep-?\d/u },
	{ id: 'yi', name: t('零一万物'), match: /\byi-|\byi \d|01-ai|01\.ai|zeroone|lingyiwanwu/u },
	{ id: 'baichuan', name: t('百川'), match: /baichuan/u },
	{ id: 'longcat', name: t('美团 LongCat'), match: /longcat|meituan/u },
	{ id: 'ling', name: t('蚂蚁百灵'), match: /inclusionai|antgroup|bailing|\b(?:ling|ring)[- ](?:\d|flash|mini|plus|lite)/u },
	{ id: 'sensenova', name: t('商汤日日新'), match: /sensenova|sensetime|sensechat/u },
	{ id: 'internlm', name: t('书生 InternLM'), match: /internlm|intern-?s1|internvl/u },
	{ id: 'spark', name: t('讯飞星火'), match: /iflytek|xinghuo|sparkdesk/u },
	{ id: 'kwaipilot', name: t('快手 KAT'), match: /kwaipilot|kat-coder|\bkwai/u },
	{ id: 'huawei', name: t('华为盘古'), match: /huawei|pangu/u },
	{ id: 'nvidia', name: 'NVIDIA', match: /nvidia|nemotron/u, over: true },
	{ id: 'microsoft', name: 'Microsoft', match: /microsoft|\bphi-?\d|wizardlm|\bmai-|azure/u },
	{ id: 'nova', name: 'Amazon', match: /amazon|\bnova\b|\btitan\b|bedrock|\baws\b/u },
	{ id: 'cohere', name: 'Cohere', match: /cohere|\bcommand[- ](?:r|a|light|nightly)|\baya\b|c4ai/u },
	{ id: 'perplexity', name: 'Perplexity', match: /perplexity|\bsonar\b|pplx/u },
	{ id: 'ai21', name: 'AI21', match: /ai21|jamba/u },
	{ id: 'ibm', name: 'IBM', match: /\bibm\b|granite/u },
	{ id: 'ai2', name: 'Ai2', match: /allenai|\bai2\b|olmo|\btulu|molmo/u },
	{ id: 'arcee', name: 'Arcee', match: /arcee|\btrinity\b|\bafm-/u },
	{ id: 'liquid', name: 'Liquid', match: /liquid|\blfm/u },
	{ id: 'reka', name: 'Reka', match: /\breka\b/u },
	{ id: 'inflection', name: 'Inflection', match: /inflection/u },
	{ id: 'inception', name: 'Inception', match: /inception|\bmercury\b/u },
	{ id: 'upstage', name: 'Upstage', match: /upstage|\bsolar\b/u },
	{ id: 'tii', name: 'TII Falcon', match: /\btiiuae\b|\btii\b|falcon/u },
	{ id: 'deepcogito', name: 'Deep Cogito', match: /deepcogito|\bcogito\b/u, over: true },
	{ id: 'openrouter', name: 'OpenRouter', match: /openrouter/u, gateway: true },
	{ id: 'cloudflare', name: 'Cloudflare', match: /cloudflare|workers-ai|@cf\b/u, gateway: true },
	{ id: 'groq', name: 'Groq', match: /\bgroq\b/u, gateway: true },
	{ id: 'together', name: 'Together AI', match: /together/u, gateway: true },
	{ id: 'fireworks', name: 'Fireworks', match: /fireworks/u, gateway: true },
	{ id: 'siliconcloud', name: t('硅基流动'), match: /siliconflow|siliconcloud/u, gateway: true },
	{ id: 'deepinfra', name: 'DeepInfra', match: /deepinfra/u, gateway: true },
	{ id: 'novita', name: 'Novita', match: /novita/u, gateway: true },
	{ id: 'vercel', name: 'Vercel', match: /vercel/u, gateway: true },
	{ id: 'huggingface', name: 'Hugging Face', match: /huggingface|hugging face/u, gateway: true },
	{ id: 'ollama', name: 'Ollama', match: /ollama/u, gateway: true },
];

/** The makers in the order they are looked for: those `over` first. */
const LOOKED = [...VENDORS.filter((vendor) => vendor.over), ...VENDORS.filter((vendor) => !vendor.over)];

const find = (text: string, gateways: boolean): Vendor | null => (text ? (LOOKED.find((vendor) => (gateways || !vendor.gateway) && vendor.match.test(text))?.id ?? null) : null);

/**
 * Whose model it is, by its maker, not by the service it is had through: first by the model itself (its id, the
 * segments after the service's in `service/…`, `openrouter/meta-llama/…`; its name, without the service's; what it is
 * said to be); only when none of those tells, by the service (`cloudflare-ai-gateway/Beam` is Cloudflare's, `deepseek/…`
 * DeepSeek's, Claude Code's tiers through the Claude account Claude's). `opencode/big-pickle`: no one's.
 */
export function vendorOf(said: Array<string | null | undefined>, through?: string | null): Vendor | null {
	const model: string[] = [];
	const route: string[] = [];
	for (const text of said) {
		if (!text) continue;
		const lower = text.toLowerCase();
		const service = routeOf(text);
		if (service) {
			route.push(service.toLowerCase());
			model.push(lower.slice(lower.lastIndexOf('/') + 1));
		} else if (/^[^\s/]+\/\S/u.test(lower)) {
			const [first, ...rest] = lower.split('/');
			route.push(first!);
			model.push(rest.join('/'));
		} else model.push(lower);
	}
	if (through) route.push(through.toLowerCase());
	return find(model.join(' '), false) ?? find(route.join(' '), true);
}

/** A name without its maker's (the logo says it): DeepSeek V4 Pro → V4 Pro, Claude Haiku 5.5 → Haiku 5.5. */
export function shortName(name: string, vendor: Vendor | null): string {
	const maker = VENDORS.find((entry) => entry.id === vendor);
	const words = [maker?.name, vendor === 'claude' ? 'Claude' : '', vendor === 'kimi' ? 'Kimi' : ''].filter(Boolean) as string[];
	for (const word of words) {
		if (name.toLowerCase().startsWith(`${word.toLowerCase()} `) && name.length > word.length + 1) return name.slice(word.length + 1);
	}
	return name;
}
