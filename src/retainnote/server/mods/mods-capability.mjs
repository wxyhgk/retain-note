import { randomUUID } from 'node:crypto';

import { t } from '@blog/i18n/index.mjs';
import { slotList } from '@blog/kernel/slots-list.mjs';

/**
 * 改装 as an AI's capability (the registry's `mods.*`: pi has them so, the RetainNote MCP's mods_* tools call them
 * through routes/mods.mjs): the UI map, the mods, one written, checked, undone, turned on or off. What changes a mod
 * asks the author first (the registry's `confirm`: the panel's 允许/拒绝 card), and leaves a card in the conversation
 * saying what changed, with 撤销 (`mod-change`).
 */

/** How long a change waits for the page to say how the mod loaded. */
const PAGE_PATIENCE = 5000;

/** What an AI is told of mods: how one is written, the slots and their ids, what `ctx` has. */
export function modsApi() {
	const slots = slotList()
		.map((slot) => `  ${slot.name}${slot.menu ? '（菜单）' : ''}：${slot.where}；props ${slot.props}${slot.builtins.length ? `；RetainNote 自己的 id：${slot.builtins.map((builtin) => `${builtin.id}（${builtin.what}）`).join('、')}` : ''}`) // i18n-ignore: for the AI
		.join('\n');
	return [
		'改装（mod）：改 RetainNote 自己界面的一个小文件夹，像插件，存在 RetainNote 自己的数据里（不在笔记里）。改了马上生效（不刷新），每次改动都是一个版本，能撤销；?safe 打开时不载入任何改装。', // i18n-ignore: for the AI
		'入口 retainnote.ts：', // i18n-ignore: for the AI
		"  import type {} from '@blog/kernel/retainnote.ts';  // 只要类型；别的包不能 import", // i18n-ignore: for the AI
		"  export const name = '<改装名>'; export const description = '一句话说它做什么';", // i18n-ignore: for the AI
		"  export const inject = ['ui'];  // 要用的服务：ui、retainnote、styles、theme、commands、panels", // i18n-ignore: for the AI
		'  export function apply(ctx) { … }  // 在这里注册；改装撤下（关掉、改了、撤销）时注册的一切自动撤掉', // i18n-ignore: for the AI
		'只能 import 自己文件夹里的文件（.ts .js .css .svg .md .txt .json；.css .svg .md .txt import 进来是文字）。', // i18n-ignore: for the AI
		'ctx.ui（界面上的位置 slot，RetainNote 自己的每样东西有固定 id）：', // i18n-ignore: for the AI
		"  ctx.ui.add(slot, { id: '<改装名>.<事>', label: '按钮的名字', icon?: 'SVG 或一个字', order?: 15, when?(props), run(props) })  加一个按钮（RetainNote 自己的 order 是 10、20、30…，不写排在最后）", // i18n-ignore: for the AI
		"  ctx.ui.add(slot, { id, label, draw(el, props) { el.append(…); return () => {/* 清理 */} } })  自己画（el 是一个空的 span），不用 React", // i18n-ignore: for the AI
		'  ctx.ui.replace(id, { label, icon, run } 或 { draw })  换掉一个（RetainNote 自己的，或别的改装的）', // i18n-ignore: for the AI
		'  ctx.ui.hide(id)  藏起来', // i18n-ignore: for the AI
		"  ctx.ui.text('复制', '拷贝')  界面上的字，按代码里写的中文原文换（ctx.ui.texts({ … }) 一次换几个）", // i18n-ignore: for the AI
		'位置：', // i18n-ignore: for the AI
		slots,
		'  换掉某个工具的步骤卡片：ctx.ui.replace(\'ai.step:<工具名>\', { draw(el, step) { … } })，工具名如 mods_write、Read、Bash；交给别的 AI 的那一步（不管哪个 AI 交的）是 delegate_to_agent。', // i18n-ignore: for the AI
		'其它：ctx.styles.add(css)（用 var(--surface)、rgb(var(--gray)) 这些变量，只用黑白灰，字号不小于 12px，字重 400/500/600）、ctx.theme.set({ … })、ctx.retainnote（toast、editor.insert(markdown)、pages.open(slug)、askAI(text)、article()、api.get/post）、ctx.commands.register({ id, label, run, places: [\'page-menu\'] })。', // i18n-ignore: for the AI
		'出错：draw 或 when 抛错的改装会被关掉，RetainNote 自己的东西照常显示，错误在 mods_check、mods_list 里；run 抛错会提示作者，改装不关。', // i18n-ignore: for the AI
		'做法：先 mods_ui_map 看屏幕上有哪些位置和 id，mods_list 看已有的改装（给 name 读它的文件），mods_write 写，看它返回的 compile 和 page（页面载入的结果）；不对就改，或 mods_undo。', // i18n-ignore: for the AI
	].join('\n');
}

/** The RetainNote MCP's mods tools, as an agent names them: Claude Code `mcp__retainnote__mods_write`, Codex `mcp.retainnote.mods_write`. */
const OWN_MODS_TOOL = /^(?:mcp__retainnote__|mcp\.retainnote\.|retainnote[./:]|retainnote__)(mods_(?:ui_map|list|check|write|undo|toggle))$/u;

/**
 * Which of the RetainNote MCP's own mods tools an agent asks leave for (null: none of them, or another server's of the
 * same name): by the tool's name as the agent gives it (its call's title, Claude Code's `_meta.claudeCode.toolName`, the
 * tool's item as kept), the server it says it is of agreeing.
 */
export function ownModsTool(call, tool = null) {
	const server = call?._meta?.claudeCode?.mcpServer?.name;
	if (typeof server === 'string' && server !== 'retainnote') return null;
	for (const name of [call?._meta?.claudeCode?.toolName, call?.title, tool?.title]) {
		const found = typeof name === 'string' ? OWN_MODS_TOOL.exec(name.trim()) : null;
		if (found) return found[1];
	}
	return null;
}

/**
 * The leave an agent asks for a RetainNote mods tool, given without asking (the option to choose, once): the RetainNote
 * asks the author itself before a change (its 允许/不要 card), and what only reads needs no asking. Null: asked as usual.
 */
export function modsLeave(call, options, tool = null) {
	if (!ownModsTool(call, tool)) return null;
	return options.find((option) => option.kind === 'allow_once')?.optionId ?? null;
}

/** The RetainNote's own that no mod replaces or hides (what asks the author's leave), whether on screen or not. */
const lockedIds = () => slotList().flatMap((slot) => slot.builtins.filter((builtin) => builtin.locked).map((builtin) => builtin.id));

/** What the author is asked before a change: which mod, what. */
export function modsApprovalTitle(id, args) {
	const name = String(args?.name ?? '');
	if (id === 'mods.write') {
		const paths = Object.keys(args?.files ?? {});
		return t('改装 {name}：写 {files}', { name, files: paths.slice(0, 6).join('、') + (paths.length > 6 ? t(' 等 {count} 个文件', { count: paths.length }) : '') });
	}
	if (id === 'mods.undo') return Number.isInteger(args?.version) ? t('改装 {name}：回到第 {n} 版', { name, n: args.version }) : t('改装 {name}：撤销上一次改动', { name });
	if (id === 'mods.toggle') return args?.enabled ? t('改装 {name}：打开', { name }) : t('改装 {name}：关掉', { name });
	return id;
}

/** Said with every check: what was done, and that types were not checked. */
const CHECKED = '只做了编译（esbuild：语法、import 是否只在改装自己的文件夹里）和在开着的 RetainNote 页面里试载入（apply、画的时候有没有报错）；没有做 TypeScript 类型检查，类型错了这里看不出来。'; // i18n-ignore: for the AI

const nameInput = { type: 'string', description: '改装的名字：小写字母开头，只含小写字母、数字和 -' }; // i18n-ignore: for the AI

/**
 * @param {{ mods: import('./mods.mjs').Mods }} parts
 */
export function createModsCapability({ mods }) {
	/** How the page has the mod now (waiting a moment for it to say), and the errors it said since `since`. */
	const loaded = async (name, hash, since) => {
		const page = hash ? await mods.statusOf(name, hash, PAGE_PATIENCE) : null;
		const errors = mods.errorsOf(name, since).filter((error) => error.hash === hash).map(({ at, error, where }) => ({ at, error, where }));
		return {
			page: page ? { state: page.state, error: page.error } : { state: 'unknown', error: t('RetainNote 的页面没有说它载入得怎样（页面没开着、开在安全模式，或改装关着）') },
			errors,
		};
	};
	/** The card in the conversation: which mod, what changed, 撤销. */
	const card = async (context, { name, version, before, changed, action, note = '' }) => {
		const conversation = context?.conversation;
		if (!conversation?.addItem || version === null || !changed?.length) return null;
		const id = randomUUID();
		try {
			await conversation.addItem({ kind: 'mod-change', id, mod: name, action, version, before, files: changed, note });
		} catch {
			return null;
		}
		return id;
	};
	const summary = (result) => ({ name: result.name, version: result.version, before: result.before, changed: result.changed, compile: result.compile ? { ok: result.compile.ok, errors: result.compile.errors } : null });

	return {
		id: 'mods',
		version: 1,
		nodes: {
			'/mods/ui-map': { read: 'ui_map', schema: { type: 'object' }, select: (value) => value },
		},
		operations: {
			ui_map: {
				description: 'What the RetainNote shows now, by its slots (改装\'s places): each slot on screen, how many times, its items (id, the RetainNote\'s own or which mod\'s, shown or hidden or replaced or locked); only what is on screen now (a card in a folded turn is not). `locked`: the ids no mod may replace or hide (what asks the author\'s leave), always listed, on screen or not. Read it before writing a mod; the slot table and ctx API are in mods_write\'s description.', // i18n-ignore: for the AI
				access: 'read',
				inputSchema: { type: 'object', additionalProperties: false },
				// What is on screen now (a card gone off it, a turn folded, is not); what is locked, always.
				execute: () => ({ ...(mods.uiMap() ?? { at: null, slots: [], note: t('RetainNote 的页面还没说它显示了什么（页面没开着，或开在安全模式）') }), locked: lockedIds() }),
			},
			list: {
				description: 'The mods (改装): each one\'s name, description, on or off, version, files, how it compiled, how the page loaded it, errors it reported. With `name`: that one\'s files (their text) and its versions.', // i18n-ignore: for the AI
				access: 'read',
				inputSchema: { type: 'object', properties: { name: nameInput }, additionalProperties: false },
				async execute({ name }) {
					const all = await mods.list();
					if (!name) return { mods: all };
					const one = all.find((entry) => entry.name === name);
					if (!one) return { mods: [], note: t('没有叫 {name} 的改装', { name }), versions: await mods.history(name) };
					return { mod: one, files: (await mods.files(name)) ?? {}, versions: (await mods.history(name)).slice(0, 20) };
				},
			},
			check: {
				description: 'Check a mod: compile it (esbuild: syntax, imports) and say how the open RetainNote loaded it (active, or failed and why) and the errors it reported since it last changed. No TypeScript type check is done (the result says so): a wrong type shows only when it runs.',
				access: 'read',
				inputSchema: { type: 'object', properties: { name: nameInput }, required: ['name'], additionalProperties: false },
				async execute({ name }) {
					const compiled = await mods.compile(name);
					if (!compiled) return { name, ok: false, note: t('没有叫 {name} 的改装', { name }) };
					const latest = await mods.latest(name);
					const enabled = !(await mods.disabled()).includes(name);
					const state = compiled.ok && enabled ? await loaded(name, compiled.hash, latest?.at ?? '') : { page: null, errors: [] };
					return { name, version: latest?.n ?? null, enabled, compile: { ok: compiled.ok, errors: compiled.errors }, ...state, ok: compiled.ok && (!enabled || (state.page?.state === 'active' && !state.errors.length)), checked: CHECKED };
				},
			},
			write: {
				description: `Write files of a mod (改装), made if it is not there: files is { "retainnote.ts": "…", "style.css": "…" } (a path relative to the mod's folder → its whole text; null takes a file away); replace: true takes away those not named. It is put in at once, a version kept; the author is asked first. Returns what changed, how it compiled and how the page loaded it.\n${modsApi()}`, // i18n-ignore: for the AI
				access: 'write',
				inputSchema: {
					type: 'object',
					properties: {
						name: nameInput,
						files: { type: 'object', additionalProperties: { anyOf: [{ type: 'string' }, { type: 'null' }] }, description: '路径 → 整个文件的内容；null 是删掉这个文件' }, // i18n-ignore: for the AI
						replace: { type: 'boolean', description: 'true：没列出的文件都删掉' }, // i18n-ignore: for the AI
						note: { type: 'string', description: '这次改了什么，一句话' }, // i18n-ignore: for the AI
					},
					required: ['name', 'files'],
					additionalProperties: false,
				},
				async execute({ name, files, replace = false, note = '' }, context) {
					const since = new Date().toISOString();
					const result = await mods.write(name, files, { replace, by: 'ai', note });
					const enabled = !(await mods.disabled()).includes(name);
					const state = result.compile?.ok && enabled ? await loaded(name, result.compile.hash, since) : { page: null, errors: [] };
					const item = result.unchanged ? null : await card(context, { name, version: result.version, before: result.before, changed: result.changed, action: 'write', note });
					return { ...summary(result), enabled, ...state, checked: CHECKED, card: item, undo: result.before === null ? t('mods_undo 会去掉这个改装') : t('mods_undo 会回到第 {n} 版', { n: result.before }) };
				},
			},
			undo: {
				description: 'Undo the latest change of a mod (back to the version it came from; undoing again goes further back; undoing its first version takes the mod away), or, with version, put back that version. Each is a version of its own. The author is asked first.',
				access: 'write',
				inputSchema: { type: 'object', properties: { name: nameInput, version: { type: 'integer', minimum: 0, description: '回到这一版（0：去掉这个改装）；不写就撤销上一次改动' } }, required: ['name'], additionalProperties: false }, // i18n-ignore: for the AI
				async execute({ name, version }, context) {
					const since = new Date().toISOString();
					const result = version === undefined ? await mods.undo(name, { by: 'ai' }) : await mods.restore(name, version, { by: 'ai' });
					const state = result.compile?.ok ? await loaded(name, result.compile.hash, since) : { page: null, errors: [] };
					const item = await card(context, { name, version: result.version, before: result.before, changed: result.changed, action: 'undo' });
					return { ...summary(result), restored: result.restored, ...state, card: item };
				},
			},
			toggle: {
				description: 'Turn a mod on or off (off: all it put in taken out at once; its files kept). The author is asked first.',
				access: 'write',
				inputSchema: { type: 'object', properties: { name: nameInput, enabled: { type: 'boolean' } }, required: ['name', 'enabled'], additionalProperties: false },
				async execute({ name, enabled }) {
					return mods.setEnabled(name, enabled);
				},
			},
		},
	};
}
