// @ts-check
/**
 * What an agent is told besides the author's words, and how: the host's to say (its conventions: where an article's
 * writing rules are, how titles become links, how what it adds is marked), given to AgentSessions as `tell`, used by
 * each conversation and by the AI in the editor (inline-ai.mjs). `plainTell` is what is told when the host gives
 * none: the plainest saying of it, no host's conventions. The RetainNote's is src/retainnote/server/ai/retainnote-agents.mjs.
 *
 * What the author said, whole (`saidWhole`: what they quoted before their words, what they pasted after) is this
 * package's: it is what a conversation tells its agent, what 问问 tells its own (ai-aside.mjs), and what a page of a
 * conversation shows (chat-store.mjs, or the host's page format).
 */
import { goalSaid } from './goal.mjs';

/**
 * Where the author is, as a conversation is told it (paths from its folder). The host's tell may know more of it
 * (the RetainNote's: each article's ai/brief.md, the widgets in the answers).
 * @typedef {object} PromptContext
 * @property {{ slug?: string, title: string, path: string, brief?: string | null }} [article] the article open (its ai/brief.md, or null for none)
 * @property {{ start: number, end: number, text: string, words?: string, cut?: boolean }} [selection] the lines of it selected, and the words selected of them
 * @property {{ slug?: string, title: string, path: string }} [open] the page the author has open, not given (its words
 *   not told, only which it is: what 「当前」「这篇」 most likely mean); left unsaid when it is the `article` given.
 *   Standing: an agent that keeps its session told it once, again when it changes (AgentSession)
 * @property {Array<{ slug?: string, title: string, path: string, brief?: string | null }>} [mentions] the articles named with @
 * @property {string[]} [files] the files given with what is said (kept beside the conversation's page)
 * @property {string} [history] where what was said before is kept (chats/…/index.md), for an agent that cannot remember it
 * @property {string} [handoff] the gist of what was said before (handoff.mjs), with where the whole is, for such an agent
 * @property {Array<{ title: string, state: string }>} [widgets] what the widgets in the answers told of themselves since
 *   (note.tell): each its title, and its value as JSON
 * @property {import('./goal.mjs').Goal} [goal] the conversation's goal (/goal), told each turn (goal.mjs goalSaid)
 * @property {boolean} [cite] the host asks each answer to say where in the notes what it says comes from (its words
 *   for it, if any: the RetainNote's, `[slug#L12-L18]`; plainTell: none)
 * @property {Array<{ title: string, body?: string, at: number, conversation?: string | null, page?: string | null }>} [notices]
 *   what the host told the author (a phone's notice) since the conversation last spoke, put in it as it came: told once
 * @property {Array<{ by: string, answer: string, turns: Array<{ question: string, answer: string }> }>} [opinions]
 *   what other AIs the author asked to look at its answers said since it was last told (ai-aside.mjs, kind opinion):
 *   each who looked, the start of the answer, the questions and answers (opinionsSaid)
 * @property {string[]} [rules] how the host asks this one thing said to be answered, in its words (a scheduled task's
 *   run: begin with [quiet] when there is nothing new, quiet.mjs)
 * @property {{ folder: string, conversation?: string | null, index: string, preferences: string, cut?: boolean, key?: string }} [memory]
 *   what the agents remember across conversations, as the host keeps it: its folder (from the agent's), this
 *   conversation's id, the index and preferences told each conversation; `key` the same while they are (an agent that
 *   keeps its session told them once, again when they change: AgentSession). The host's tell says it (plainTell: not).
 */

/**
 * How a host tells its agents what goes with what the author says.
 * @typedef {object} Tell
 * @property {(where: PromptContext, part?: 'all' | 'standing' | 'message') => string} context where the author is, as
 *   put after what was said (`all`); pi in the RetainNote's process takes `standing` (where the author is) into its
 *   system prompt and `message` (what goes with this one thing said) after it. Empty when there is nothing to tell.
 * @property {(told: string) => string} untold what an agent was told (a title it made of it), without what `context`
 *   added after the author's words
 * @property {(article: { title: string, path: string }) => string} editing how the AI in the editor is told what it
 *   helps change (inline-ai.mjs `promptFor`): its first line
 * @property {(text: string) => ({ title: string, kind?: string, input?: unknown, run: () => Promise<{ context?: Record<string, unknown>, output?: string, failed?: boolean }> } | null)} [before]
 *   what the host does before the agent is told `text`, if anything (the RetainNote: the page a link said alone is to,
 *   read): shown as a step (`title`, an ACP tool `kind`), what it found (`context`) told with what was said
 */

/** The lines `start`–`end`, as an agent is told them. */
/** @param {{ start: number, end: number }} range */
const linesTold = ({ start, end }) => (start === end ? `第 ${start} 行` : `第 ${start}–${end} 行`); // i18n-ignore: for the AI

/** A fence long enough for `text`, of `at least` backticks. */
/** @param {string} text @param {number} [least] */
const fenceFor = (text, least = 3) => '`'.repeat(Math.max(least, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length + 1)));

/**
 * Where the author is, said plainly (no host's conventions), between `<context>` and `</context>`: what was said
 * before, the file open, the lines selected, the files named and given.
 * @param {PromptContext} [where]
 * @param {'all' | 'standing' | 'message'} [part]
 */
function plainContext({ article, open, selection, mentions = [], files = [], history, handoff, goal, rules = [], notices = [], opinions = [] } = {}, part = 'all') {
	const standing = part !== 'message';
	const message = part !== 'standing';
	const lines = [];
	if (standing && goal) lines.push(goalSaid(goal));
	if (standing && handoff) lines.push(handoff);
	else if (standing && history) lines.push(`之前说过的话记在 ${history}，需要时去读`); // i18n-ignore: for the AI
	if (article) lines.push(`打开的文件：${article.path}`); // i18n-ignore: for the AI
	if (standing && open && open.path !== article?.path) lines.push(openSaid(open.path));
	if (message && article && selection) {
		const fence = fenceFor(selection.text);
		lines.push(`选中的是它的${linesTold(selection)}：`, fence, selection.text, fence); // i18n-ignore: for the AI
	}
	if (message) for (const mention of mentions) lines.push(`提到的文件：${mention.path}`); // i18n-ignore: for the AI
	if (message && files.length) lines.push('附上的文件：', ...files.map((file) => `- ${file}`)); // i18n-ignore: for the AI
	if (message && notices.length) lines.push('上次说话以后告诉作者的事：', ...notices.map((notice) => `- ${notice.title}`)); // i18n-ignore: for the AI
	if (message && opinions.length) lines.push(...opinionsSaid(opinions));
	if (message) lines.push(...rules);
	return lines.length ? `<context>\n${lines.join('\n')}\n</context>` : '';
}

/**
 * The page the author has open, not given (PromptContext `open`), as it is told: which it is (`page`: its file, or its
 * title and file), not its words, and that 「当前」「这篇」 most likely mean it.
 * @param {string} page
 */
export const openSaid = (page) => `作者正开着的页面：${page}（没附上正文；作者说「当前」「这篇」「这个」时多半指它，需要时去读）`; // i18n-ignore: for the AI

/** @type {Tell} */
export const plainTell = {
	context: plainContext,
	untold: (told) => told.split('<context>')[0],
	editing: (article) => `你在帮作者改一个 Markdown 文件：${article.path}。`, // i18n-ignore: for the AI
};

/**
 * What other AIs said of its answers (PromptContext `opinions`), as it is told them: to weigh, not to take as said, nor
 * to act on unless the author asks.
 * @param {NonNullable<PromptContext['opinions']>} opinions
 */
export function opinionsSaid(opinions) {
	const lines = ['作者请别的 AI 只读地复核了你之前的回答，下面是它们的意见。仅供参考，可能有错：你自己核对、判断；作者这句话没让你改，就先别动手改，需要时说说你怎么看。']; // i18n-ignore: for the AI
	for (const opinion of opinions) {
		lines.push(`【${opinion.by}】看的是你那条开头为「${opinion.answer.replace(/\s+/gu, ' ')}」的回答：`); // i18n-ignore: for the AI
		for (const turn of opinion.turns) {
			const fence = fenceFor(turn.answer);
			lines.push(`作者问它：${turn.question}`, `它说：`, `${fence}markdown`, turn.answer, fence); // i18n-ignore: for the AI
		}
	}
	return lines;
}

/** @typedef {Pick<Extract<import('@blog/agent-protocol/conversation.ts').ConversationItem, { kind: 'user' }>, 'text' | 'quotes' | 'pastes'>} SaidWholeInput */

/**
 * What the author said, then what `tell` adds of where they are (`part` of it).
 * @param {string} text
 * @param {PromptContext} [where]
 * @param {'all' | 'standing' | 'message'} [part]
 * @param {Tell} [tell]
 */
export function withContext(text, where = {}, part = 'all', tell = plainTell) {
	const block = tell.context(where, part);
	return block ? `${text}\n\n${block}` : text;
}

/**
 * What the author said, whole: what they quoted of the conversation (as quotes) before their words, what they pasted
 * at length (each in a ```text block) after them.
 */
export function saidWhole(/** @type {SaidWholeInput} */ said) {
	const { text, quotes = [], pastes = [] } = said;
	const quoted = quotes.map((quote) => quote.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n'));
	const pasted = pastes.map((paste) => {
		const fence = fenceFor(paste);
		return `${fence}text\n${paste.replace(/\n+$/u, '')}\n${fence}`;
	});
	return [...quoted, text.trim(), ...pasted].filter(Boolean).join('\n\n');
}
