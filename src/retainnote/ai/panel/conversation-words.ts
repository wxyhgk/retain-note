import { t } from '@blog/i18n/index.mjs';
import { saidWhole } from '@blog/agents/telling.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import type { ArticleRef } from './panel-types.ts';

/**
 * The words of the AI panel's conversation, worked on alone (panel-state.ts asks them): the pages named in an answer,
 * an answer's whole text, the conversation as a transcript, and what to ask to make a note of it (整理成笔记).
 */

/**
 * The articles named in what is written (with @: a link to each, `[标题](/blog/slug/)`), each once, as the list has
 * them.
 */
export function mentionsIn(markdown: string, pages: ArticleRef[]): ArticleRef[] {
	const slugs = new Set([...markdown.matchAll(/\]\((\/(?:blog|wiki)\/[^)\s]+)\)/gu)].map((found) => ARTICLE_ADDRESS.exec(found[1]!)?.[2]).filter((slug): slug is string => Boolean(slug)));
	return pages.filter((page) => slugs.has(page.slug)).map(({ slug, title }) => ({ slug, title }));
}

/**
 * What the AI answered in the turn `id` is of (from what the author said before it to what they say next), its pieces
 * one after another: an answer split by the steps between them is copied whole (SiYuan's), not its last piece.
 */
export function turnAnswer(items: readonly ConversationItem[], id: string): string {
	const at = items.findIndex((item) => item.id === id);
	if (at < 0) return '';
	const said = (item: ConversationItem) => item.kind === 'user' && !item.steer;
	let from = at;
	while (from > 0 && !said(items[from - 1]!)) from -= 1;
	let to = at + 1;
	while (to < items.length && !said(items[to]!)) to += 1;
	return items
		.slice(from, to)
		.flatMap((item) => (item.kind === 'message' && item.text.trim() ? [item.text.trim()] : []))
		.join('\n\n');
}

/** 整理成笔记: how the conversation is made a note. */
export type OrganizeStyle = 'summary' | 'detailed' | 'qna';

/** The ways of 整理成笔记, as the dialog offers them and as the AI is asked (ReinAgent's three, the ideas of them). */
export const ORGANIZE_STYLES: Record<OrganizeStyle, { label: string; about: string; ask: string }> = {
	summary: {
		label: t('摘要'),
		about: t('只留结论和要点，几百字'),
		ask: '摘要式：只留下结论和要点，精简到几百字；推导只写关键的一两步。', // i18n-ignore: for the AI
	},
	detailed: {
		label: t('详细'),
		about: t('保留推导、数据和代码，分节组织'),
		ask: '详细式：保留对话里有用的全部内容（推导的每一步、数据、代码、计算的输入输出），按主题分节组织，结构清楚；去掉来回试错和闲话。', // i18n-ignore: for the AI
	},
	qna: {
		label: t('问答'),
		about: t('一问一答，每个问题一个小标题'),
		ask: '问答式：把对话改写成一问一答，每个问题是一个小标题（###），下面是整理好的回答。', // i18n-ignore: for the AI
	},
};

/** What the author said, whole (@blog/agents/telling.mjs: its JSDoc not read through the destructured parameter). */
const whole = saidWhole as (said: { text: string; quotes?: string[]; pastes?: string[] }) => string;

/** How much of a conversation goes with 整理成笔记's ask, at most (characters): the end of a longer one. */
const TRANSCRIPT_MAX = 80_000;

/**
 * What was said in a conversation, as 整理成笔记 gives it the AI: the author's words (with what they quoted and pasted)
 * and the answers, each marked whose (as 问问 is told it: @blog/agents/ai-aside.mjs); the steps between left out.
 */
export function transcriptOf(items: readonly ConversationItem[]): string {
	const lines: string[] = [];
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) lines.push(`【作者】${whole({ text: item.text, quotes: item.quotes ?? [], pastes: item.pastes ?? [] })}`); // i18n-ignore: for the AI
		else if (item.kind === 'user') lines.push(`【作者插话】${item.text}`); // i18n-ignore: for the AI
		else if (item.kind === 'message' && item.text.trim()) lines.push(`【AI】${item.text.trim()}`); // i18n-ignore: for the AI
	}
	const told = lines.join('\n\n');
	return told.length > TRANSCRIPT_MAX ? `（前面还有，太长省略了）\n\n${told.slice(-TRANSCRIPT_MAX)}` : told; // i18n-ignore: for the AI
}

/** The page a conversation is about: the one open when the author last spoke (still there), else none (''). */
export function pageAbout(items: readonly ConversationItem[], pages: readonly ArticleRef[]): string {
	for (const item of [...items].reverse()) {
		const slug = item.kind === 'user' ? item.context?.articleSlug : null;
		if (slug && pages.some((page) => page.slug === slug)) return slug;
	}
	return '';
}

/**
 * 整理成笔记's ask: the conversation (`title`) made a note of the RetainNote's, by create_page under `parent` (null: at the
 * top), written as the notes are (blog/AGENTS.md and the skills: headings, formulas, molecules, code and outputs in
 * their blocks). What was said goes after it, pasted.
 */
export function organizeAsk(style: OrganizeStyle, title: string, parent: ArticleRef | null, slug?: string): string {
	return [
		`把下面这段对话「${title}」整理成一篇笔记，${ORGANIZE_STYLES[style].ask}`, // i18n-ignore: for the AI
		'',
		`- 用 create_page 新建一个页面（没有这个工具就用 \`retainnote create-page\` 命令），${parent ? `parent 是 ${parent.slug}（《${parent.title}》），放在它下面` : '不给 parent，放在最上层'}；标题你来起，说清内容，不要叫「对话整理」这类。`, // i18n-ignore: for the AI
		...(slug ? [`- 新页面的 slug 必须是 ${slug}（命令行用 --slug ${slug}），用于核对这次整理的结果。如果已存在，不要覆盖，先检查是否已完成。创建成功后给出返回的页面链接。`] : []), // i18n-ignore: for the AI
		'- 正文照 blog/AGENTS.md 和技能里的笔记写法：分级标题；公式用 $…$ 和 $$…$$；对话里有分子结构、代码、计算的输入输出的，用对应的代码块放进去（见 notes-molecules、notes-calc-output 技能）。', // i18n-ignore: for the AI
		'- 写成笔记本身：不写「在对话中」「AI 说」「作者问」这类话；对话里错了又改正的，只写对的。', // i18n-ignore: for the AI
		'- 只新建这一个页面，别的页面不要动；写好后用 check_page 检查一遍，有问题就改。', // i18n-ignore: for the AI
		'- 最后用一句话告诉我新页面的标题。', // i18n-ignore: for the AI
		'',
		'对话记录在下面：【作者】是作者说的话，【AI】是回答。', // i18n-ignore: for the AI
	].join('\n');
}
