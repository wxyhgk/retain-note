import { balance, firstSentenceEnd, plain, reopen } from './sentences.ts';
import { hashText } from './hash.ts';

/**
 * What is done to the words of an AI's answer before it is drawn: a table of rules, in the order they are applied, each
 * a pure function of a block of the answer (and what is known around it). The same table in the page (the AI panel,
 * fold.ts) and on the server (an answer's blocks cleaned as they are let out, an answer drawn ahead to HTML): no DOM,
 * no React, nothing of the browser's.
 *
 * Each rule says where it is applied (`scopes`): `stream`, each block the server lets out of an answer as it comes
 * (stream-blocks.ts); `display`, each block the panel draws an answer as (display-blocks.ts: a paragraph, an item…);
 * `fold`, an answer folded below 全文 (fold.ts). What the panel shows at 全文 is the answer as written: the AI's
 * pleasantries are taken off only when it is folded.
 *
 * A rule changed (what it does to any text): its `version` up by one. RULES_VERSION changes with it, and with it what
 * the server drew ahead of an answer is drawn again (docs/backend-render.md).
 */

/** A block of an answer: what it is (stream-blocks.ts, display-blocks.ts kinds), its words. */
export type RuleBlock = { kind: string; text: string; inCode?: boolean; inMath?: boolean };

export type RuleScope = 'stream' | 'display' | 'fold';

/** What a rule may know around a block. */
export type RuleContext = {
	/** It is one of the answer's first two blocks of prose (its pleasantries opening it are taken off). */
	opening?: boolean;
	/** It is one of the answer's last two blocks of prose (the answer is over: its closing pleasantries are taken off). */
	closing?: boolean;
	/** An item of a numbered list drawn as a block by itself: its number (2 for the second of a list from 1). */
	ordinal?: number;
	/** The answer's link definitions (`[d]: https://…`), each block drawn by itself given them. */
	definitions?: string;
};

export type Rule = {
	id: string;
	version: number;
	description: string;
	scopes: readonly RuleScope[];
	/** What it does, for the docs and the tests: `before` → `after`, given `context`. */
	example: { kind: string; before: string; after: string; context?: RuleContext };
	apply(block: RuleBlock, context: RuleContext): RuleBlock;
};

// ——— An AI's pleasantries ———

/**
 * What an AI says around an answer and not of it, a whole sentence of it: 好的！ 当然可以。 好问题。 下面是……： at its start;
 * 希望对你有帮助！ 如果还需要……我可以…… at its end; their English. Folded away below 全文 (全文 is as written).
 */
export const OPENING = [
	/^(?:好的|好|嗯|行|当然|当然可以|没问题|可以|明白了?|收到|了解|好问题|这是一个好问题|这是个好问题|很好的问题|问得好)[！!。.，,~～\s]*$/u, // i18n-ignore: matched
	/^(?:好的|当然|没问题|可以)[，,！!]?\s*(?:下面|以下|我来|让我)[^。！？]*[：:]$/u, // i18n-ignore: matched
	/^(?:下面|以下|接下来)[^。！？]{0,30}[：:]$/u, // i18n-ignore: matched
	/^(?:总结一下|总结|小结|综上|综上所述|总的来说|简单来说|简而言之)[：:]$/u, // i18n-ignore: matched
	/^(?:sure|of course|certainly|absolutely|great question|good question|okay|ok|got it|happy to help)[!.,\s]*$/iu,
	/^(?:sure|of course|certainly)[!,.]?\s*(?:here(?:'s| is| are)|below)[^.!?]*[:]$/iu,
	/^(?:here(?:'s| is| are)|below (?:is|are)|let me (?:explain|walk you through|break (?:it|this) down))\b[^.!?]{0,80}[:]$/iu,
	/^(?:in summary|to summarize|in short|tl;dr)[:]$/iu,
];
export const CLOSING = [
	/^(?:希望|但愿)(?:这些?|以上|上面的?)?(?:内容|解释|回答|信息)?(?:能|可以)?(?:对你|对您)?(?:有所)?(?:帮助|有用|有帮助)/u, // i18n-ignore: matched
	/^如果(?:你|您)?(?:还)?(?:需要|想|有(?:任何|其他|别的)?(?:问题|疑问))[^。！？]*(?:我可以|我也可以|随时|告诉我|欢迎|可以问|问我|继续)/u, // i18n-ignore: matched
	/^(?:还有|有)(?:什么|任何|其他|别的)?(?:问题|疑问)[^。！？]*(?:随时|欢迎|告诉我|问我)/u, // i18n-ignore: matched
	/^(?:欢迎|随时)(?:随时)?(?:继续)?(?:追问|提问|问我|交流)/u, // i18n-ignore: matched
	/^(?:需要的话|要不要)[^。！？]*(?:我可以|我再|告诉我)/u, // i18n-ignore: matched
	/^(?:hope (?:this|that|it) helps|i hope (?:this|that) helps|let me know if|feel free to|if you (?:have|need) (?:any|more)|happy to (?:help|explain) further|don't hesitate to)/iu,
];
/** Whether a sentence (as written, Markdown) is all an AI's opening pleasantry. */
export const isOpeningPleasantry = (sentence: string): boolean => OPENING.some((rule) => rule.test(plain(sentence).trim()));
/** Whether a sentence (as written, Markdown) is all an AI's closing pleasantry. */
export const isClosingPleasantry = (sentence: string): boolean => CLOSING.some((rule) => rule.test(plain(sentence).trim()));

/** A block's lead (a quote's `>`, an item's marker, the space before them) and what it says. */
function leadOf(text: string): { lead: string; body: string } {
	const lead = /^(?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?/u.exec(text)?.[0] ?? '';
	return { lead, body: text.slice(lead.length) };
}

/** Where each sentence of `text` begins (as fold.ts cuts them: sentences.ts firstSentenceEnd). */
function sentenceStarts(text: string): number[] {
	const starts = [0];
	for (let at = 0; ; ) {
		const end = firstSentenceEnd(text.slice(at));
		if (end < 0) break;
		at += end;
		if (!text.slice(at).trim()) break;
		starts.push(at);
	}
	return starts;
}

const PROSE = new Set(['paragraph', 'quote', 'list-item']);
const isProse = (block: RuleBlock) => PROSE.has(block.kind) && !block.inCode && !block.inMath;

/** Its opening pleasantries off a block of prose (all it said: nothing left). */
function dropOpening(block: RuleBlock): RuleBlock {
	const { lead, body } = leadOf(block.text);
	const tail = /\s*$/u.exec(body)![0];
	let said = body.slice(0, body.length - tail.length);
	let dropped = false;
	while (said) {
		const end = firstSentenceEnd(said);
		const head = end < 0 ? said : said.slice(0, end);
		if (!isOpeningPleasantry(head)) break;
		dropped = true;
		said = end < 0 ? '' : reopen(head, said.slice(end).trim());
	}
	if (!dropped) return block;
	return { ...block, text: said ? `${lead}${said}${tail}` : '' };
}

/** Its closing pleasantries off a block of prose (all it said: nothing left). */
function dropClosing(block: RuleBlock): RuleBlock {
	const { lead, body } = leadOf(block.text);
	const tail = /\s*$/u.exec(body)![0];
	let said = body.slice(0, body.length - tail.length);
	let dropped = false;
	while (said) {
		const start = sentenceStarts(said).at(-1)!;
		if (!isClosingPleasantry(said.slice(start))) break;
		dropped = true;
		said = start ? balance(said.slice(0, start).trimEnd()) : '';
	}
	if (!dropped) return block;
	return { ...block, text: said ? `${lead}${said}${tail}` : '' };
}

/** The rules, in the order they are applied. */
export const RULES: readonly Rule[] = [
	{
		id: 'line-endings',
		version: 1,
		description: 'Windows 的换行（\\r\\n）换成 \\n。', // i18n-ignore: docs
		scopes: ['stream', 'fold'],
		example: { kind: 'paragraph', before: '第一行\r\n第二行\r\n', after: '第一行\n第二行\n' }, // i18n-ignore: example
		apply: (block) => (block.text.includes('\r\n') ? { ...block, text: lineEndings(block.text) } : block),
	},
	{
		id: 'pleasantry-opening',
		version: 1,
		description: '回答开头两块正文里整句的客套话（好的！ 当然可以。 好问题。 下面是……：，Sure! Here is…:）去掉；只剩客套话的块整块去掉。只在折叠时用：全文照原样。', // i18n-ignore: docs
		scopes: ['fold'],
		example: { kind: 'paragraph', before: '好的！当然可以。缓存的键少了语言。\n', after: '缓存的键少了语言。\n', context: { opening: true } }, // i18n-ignore: example
		apply: (block, context) => (context.opening && isProse(block) ? dropOpening(block) : block),
	},
	{
		id: 'pleasantry-closing',
		version: 1,
		description: '回答最后两块正文里整句的客套话（希望对你有帮助！ 如果还需要……我可以……，Hope this helps.）去掉；只剩客套话的块整块去掉。只在折叠时用：全文照原样。', // i18n-ignore: docs
		scopes: ['fold'],
		example: { kind: 'paragraph', before: '改好了，测试都过了。希望对你有帮助！\n', after: '改好了，测试都过了。\n', context: { closing: true } }, // i18n-ignore: example
		apply: (block, context) => (context.closing && isProse(block) ? dropClosing(block) : block),
	},
	{
		id: 'ordered-item-number',
		version: 1,
		description: '有序列表的一项单独画成一块时，写上它自己的序号（第二项是 2.），不是 AI 写的那个（常常都是 1.）。', // i18n-ignore: docs
		scopes: ['display'],
		example: { kind: 'list-item', before: '1. 再跑一遍测试', after: '2. 再跑一遍测试', context: { ordinal: 2 } }, // i18n-ignore: example
		apply: (block, context) => (block.kind === 'list-item' && context.ordinal !== undefined ? { ...block, text: block.text.replace(/^\d+(?=[.)])/u, String(context.ordinal)) } : block),
	},
	{
		id: 'link-definitions',
		version: 1,
		description: '回答里的链接定义（[d]: https://…）接在每一块后面：一块单独画，引用式链接也认得。', // i18n-ignore: docs
		scopes: ['display'],
		example: { kind: 'paragraph', before: '见 [文档][d]。', after: '见 [文档][d]。\n\n[d]: https://example.com', context: { definitions: '[d]: https://example.com' } }, // i18n-ignore: example
		apply: (block, context) => (context.definitions ? { ...block, text: `${block.text}\n\n${context.definitions}` } : block),
	},
];

/** Windows's line endings as `\n`. */
export const lineEndings = (text: string): string => text.replace(/\r\n/gu, '\n');

/** The rules' ids and versions, in order: what RULES_VERSION is a hash of. */
export const RULES_SIGNATURE = RULES.map((rule) => `${rule.id}@${rule.version}`).join(',');

/** Changes whenever a rule is added, taken out, moved or changed (its `version`). */
export const RULES_VERSION = `rules-${hashText(RULES_SIGNATURE)}`;

/** A block with the rules of `scope` applied, in order. */
export function applyRules(block: RuleBlock, context: RuleContext, scope: RuleScope, rules: readonly Rule[] = RULES): RuleBlock {
	let out = block;
	for (const rule of rules) if (rule.scopes.includes(scope)) out = rule.apply(out, context);
	return out;
}
