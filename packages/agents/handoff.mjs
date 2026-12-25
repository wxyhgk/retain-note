// @ts-check

/**
 * What another agent is told of a conversation it goes on with (another AI chosen in the panel, or one whose own
 * session could not be loaded again), as vibex hands a conversation over: not only where the whole of it is kept
 * (chats/…/index.md, long, read or not), but its gist in what is said next, of a size that is always taken in — the
 * last turns (what was asked, what was answered), its plan's steps not done, the files it changed, how the last
 * commands went.
 */

const TURNS = 6;
const SAID = 600;
const ANSWERED = 900;
const FILES = 8;
const COMMANDS = 4;
const OUTPUT = 300;
const MOST = 10_000;

/** Its words, on one line, cut to `most` characters (the end kept for an answer: its conclusion).
 * @param {unknown} text
 * @param {number} most
 * @param {{ end?: boolean }} [options]
 */
function cut(text, most, { end = false } = {}) {
	const flat = String(text ?? '').replace(/\s+/gu, ' ').trim();
	if (flat.length <= most) return flat;
	return end ? `…${flat.slice(flat.length - most)}` : `${flat.slice(0, most)}…`;
}

/** What a command it ran was (the adapters give it as `rawInput.command`, a string or its words), else its title.
 * @param {Extract<import('@blog/agent-protocol/conversation.ts').ConversationItem, { kind: 'tool' }>} tool
 */
function commandOf(tool) {
	const input = tool.rawInput;
	const command = typeof input === 'object' && input !== null && 'command' in input ? input.command : undefined;
	const text = Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : tool.title;
	// `cd <the folder> && …`: the folder is the conversation's, and only the rest says what was run.
	return String(text ?? '').replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*/u, '');
}

/**
 * The gist of the conversation so far (its `items`, as agent-sessions.mjs keeps them), for the agent that goes on with
 * it, with where the whole is (`history`); empty when nothing was said yet.
 * @param {import('@blog/agent-protocol/conversation.ts').ConversationItem[]} items
 * @param {string} [rawHistory]
 */
export function handoffOf(items, rawHistory = '') {
	// Shown to the agent (and readable on every platform): always forward slashes.
	const history = process.platform === 'win32' ? rawHistory.replaceAll('\\', '/') : rawHistory;
	/** @type {Array<{ said: string, answered: string[] }>} */
	const turns = [];
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) turns.push({ said: item.text, answered: [] });
		else if (item.kind === 'message' && turns.length) {
			const turn = turns.at(-1);
			if (turn) turn.answered.push(item.text);
		}
	}
	if (!turns.length) return '';
	const lines = [`这是接着之前的对话说的：之前和你说话的是另一个 AI（或者你那边接不上之前的会话了）。下面是要点${history ? `；完整的记录在 ${history}，要细节就去读` : ''}。`]; // i18n-ignore: for the AI

	const shown = turns.slice(-TURNS);
	lines.push('', turns.length > shown.length ? `最近 ${shown.length} 轮（一共 ${turns.length} 轮）：` : '说过的话：'); // i18n-ignore: for the AI
	for (const turn of shown) {
		lines.push(`- 用户：${cut(turn.said, SAID)}`); // i18n-ignore: for the AI
		const answer = turn.answered.join(' ').trim();
		if (answer) lines.push(`  AI：${cut(answer, ANSWERED, { end: true })}`); // i18n-ignore: for the AI
	}

	const plan = items.findLast((item) => item.kind === 'plan');
	const open = (plan?.entries ?? []).filter((entry) => entry.status !== 'completed');
	if (open.length) {
		lines.push('', '计划里还没做完的：'); // i18n-ignore: for the AI
		for (const entry of open) lines.push(`- ${entry.status === 'in_progress' ? '（正在做）' : ''}${cut(entry.content, 200)}`); // i18n-ignore: for the AI
	}

	const tools = items.filter((item) => item.kind === 'tool');
	const changed = [...new Set(tools.filter((tool) => ['edit', 'delete', 'move'].includes(tool.toolKind) && tool.status !== 'failed').flatMap((tool) => (tool.locations ?? []).map((place) => place.path).filter(Boolean)))];
	if (changed.length) {
		lines.push('', '改过的文件：'); // i18n-ignore: for the AI
		for (const path of changed.slice(-FILES)) lines.push(`- ${path}`);
		if (changed.length > FILES) lines.push(`- （还有 ${changed.length - FILES} 个）`); // i18n-ignore: for the AI
	}

	const ran = tools.filter((tool) => tool.toolKind === 'execute' && (tool.status === 'completed' || tool.status === 'failed')).slice(-COMMANDS);
	if (ran.length) {
		lines.push('', '最后运行的命令：'); // i18n-ignore: for the AI
		for (const tool of ran) {
			const how = tool.status === 'failed' || (typeof tool.exitCode === 'number' && tool.exitCode !== 0) ? `失败${typeof tool.exitCode === 'number' ? `（退出码 ${tool.exitCode}）` : ''}` : '成功'; // i18n-ignore: for the AI
			lines.push(`- \`${cut(commandOf(tool), 160)}\`：${how}`);
			const output = String(tool.output ?? '').trim();
			if (output) lines.push(`  输出的最后：${cut(output, OUTPUT, { end: true })}`); // i18n-ignore: for the AI
		}
	}

	const text = lines.join('\n');
	return text.length <= MOST ? text : `${text.slice(0, MOST)}…`;
}
