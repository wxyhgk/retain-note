import { t } from '@blog/i18n/index.mjs';

/**
 * The RetainNote MCP's tools that write notes, as the AIs of the panel have them (Claude Code, Codex …; pi has its own):
 * which they are, and whether a call may go on, asks the author first (the conversation's 允许/拒绝 card), or may not at
 * all. The conversation's own permission mode says (权限, beside its model), so that an AI writes a note as freely as it
 * changes a file: never more so by this way than by its terminal. Asked by the MCP before each write
 * (routes/note-tools.mjs); the write itself is the MCP's, as the `retainnote` command's.
 *
 * Not here: publishing, git and the repositories — the author's, or by the command.
 */
export const NOTE_WRITES = new Set([
	'create_page', 'update_page', 'edit_page', 'edit_blocks', 'move_blocks', 'set_cell', 'add_file', 'clip_url',
	'create_database', 'edit_database', 'set_row_props',
	'move_page', 'rename_page', 'duplicate_page', 'split_page', 'merge_page', 'delete_page', 'restore_page', 'restore_history',
]);

/** The modes that ask nothing; those that change files without asking, but ask before what is risky; those that change nothing. */
const FREE = new Set(['bypassPermissions', 'agent-full-access']);
const EDITS = new Set(['acceptEdits', 'auto', 'agent', 'workspace-write']);
const PLANS = new Set(['plan']);

/** The permission mode a conversation is in, as its agent names it ('' when it has none). */
export function modeOf(session) {
	const option = session.configOptions?.find((entry) => entry.category === 'mode' && typeof entry.currentValue === 'string');
	return option?.currentValue ?? session.modes?.currentModeId ?? '';
}

const slugs = (args) => [args.slug, args.database, ...(Array.isArray(args.slugs) ? args.slugs : [])].filter((slug) => typeof slug === 'string' && slug);

/** Whether a call takes away or writes over what is there: asked each time, but in a mode that asks nothing. */
export function takesAway(name, args = {}) {
	if (['delete_page', 'merge_page', 'rename_page', 'restore_history'].includes(name)) return true;
	if (name === 'update_page') return args.body !== undefined;
	if (name === 'add_file') return args.replace === true || args.replace === 'true';
	if (name === 'edit_blocks') return args.child_pages === 'trash';
	// Its steps may come as text: what cannot be read here is asked.
	if (name === 'edit_database') return !Array.isArray(args.ops) || args.ops.some((step) => !step || ['remove_column', 'set_type', 'remove_view', 'remove_row'].includes(step.op));
	return false;
}

/** The conversations whose author let notes be written till they are closed (这个对话里都允许): never what takes away. */
const trusted = new WeakSet();

const WHAT = {
	create_page: () => t('新建笔记'),
	update_page: (args) => (args.body === undefined ? t('改笔记的属性') : t('换掉笔记的整个正文')),
	edit_page: () => t('改笔记'),
	edit_blocks: (args) => (args.child_pages === 'trash' ? t('改笔记，并把去掉的子页面移到回收站') : t('改笔记')),
	move_blocks: () => t('把内容移到另一页'),
	set_cell: () => t('改表格的一格'),
	add_file: (args) => (takesAway('add_file', args) ? t('换掉笔记的附件') : t('给笔记加附件')),
	clip_url: () => t('把网页存成笔记'),
	create_database: () => t('新建数据库'),
	edit_database: (args) => (takesAway('edit_database', args) ? t('改数据库，会去掉列、行、视图或改列的类型') : t('改数据库')),
	set_row_props: () => t('改数据库里行的值'),
	move_page: () => t('移动笔记'),
	rename_page: () => t('改笔记的文件夹名（网址跟着变）'),
	duplicate_page: () => t('复制笔记'),
	split_page: () => t('把一节拆成子页面'),
	merge_page: () => t('把笔记并入上级页面'),
	delete_page: (args) => (args.children === 'delete' ? t('删除笔记和它下面的页面') : t('删除笔记')),
	restore_page: () => t('从回收站恢复笔记'),
	restore_history: () => t('把笔记恢复到历史版本'),
};

/** What the author is asked: what is done, to which page; in one line, nothing in it to pass for more of the card. */
export function noteWriteTitle(name, args = {}) {
	const rows = Array.isArray(args.rows) ? args.rows : [args.rows];
	const which = [...slugs(args), ...rows, ...[args.title, args.url, args.trashed, args.name]].filter((value) => typeof value === 'string' && value);
	const shown = [...new Set(which)].slice(0, 4).join('、') + (which.length > 4 ? '…' : '');
	const to = typeof args.to === 'string' && args.to ? ` → ${args.to}` : '';
	const line = [...`${shown}${to}`.replace(/[\p{Cc}\p{Cf}]+/gu, ' ')].slice(0, 200).join('');
	return line ? t('{what}：{page}', { what: WHAT[name](args), page: line }) : WHAT[name](args);
}

const refuse = (message, statusCode = 403) => Object.assign(new Error(message), { statusCode });

/** Why a conversation may write no note now; null when it may. */
function barred(session) {
	if (session.state !== 'running') return t('这个对话现在没有在做事，不能写笔记');
	if (session.readOnly) return t('这个对话是只读的，不能写笔记');
	if (session.delegatedFrom) return t('子 AI 不直接改笔记：把要写的内容交回给委派你的 AI');
	if (PLANS.has(modeOf(session))) return t('现在是「只做计划」：先说打算怎么改，作者换了权限再写');
	return null;
}

/**
 * One write of `session`'s AI let through, or thrown. `atDesk`: whether the author began this turn here (the card is
 * answered here only: a scheduled task's turn or one from the phone is not asked, but goes by its mode).
 * @param {any} session
 * @param {{ name: string, args?: any, atDesk: () => boolean, signal?: AbortSignal }} call
 */
export async function letWrite(session, { name, args = {}, atDesk, signal }) {
	if (!NOTE_WRITES.has(name)) throw refuse(t('没有这个写笔记的工具：{name}', { name: String(name ?? '') }), 404);
	const before = barred(session);
	if (before) throw refuse(before);
	const mode = modeOf(session);
	const risky = takesAway(name, args);
	if (FREE.has(mode) || (!risky && (EDITS.has(mode) || trusted.has(session)))) return;
	if (!atDesk()) throw refuse(t('这次改动要作者点「允许」，而这一轮不是作者在这台电脑上开始的'));
	const answer = await session.askAuthor({ title: noteWriteTitle(name, args), kind: 'edit', ...(risky ? {} : { always: t('这个对话里都允许') }) }, signal);
	if (!answer) throw refuse(t('作者没有同意这次改动：不要换个办法再写，问作者想怎么改'));
	// The answer may come long after: the turn stopped meanwhile, or the mode changed.
	const after = barred(session);
	if (after) throw refuse(after);
	if (answer === 'always') trusted.add(session);
}

/** The RetainNote MCP's note tools, as an agent names them (as mods-capability.mjs has the mods'). */
const OWN_TOOL = /^(?:mcp__retainnote__|mcp\.retainnote\.|retainnote[./:]|retainnote__)([a-z_]+)$/u;

/**
 * The leave an agent asks for one of these tools, given (once): the RetainNote asks the author itself, by the mode, so
 * that they are asked once, not twice. Null: another tool, or another server's of the same name; asked as usual.
 */
export function noteLeave(call, options, tool = null) {
	const server = call?._meta?.claudeCode?.mcpServer?.name;
	if (typeof server === 'string' && server !== 'retainnote') return null;
	for (const name of [call?._meta?.claudeCode?.toolName, call?.title, tool?.title]) {
		const found = typeof name === 'string' ? OWN_TOOL.exec(name.trim()) : null;
		if (found) return NOTE_WRITES.has(found[1]) ? options.find((option) => option.kind === 'allow_once')?.optionId ?? null : null;
	}
	return null;
}
