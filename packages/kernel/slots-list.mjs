import { t } from '@blog/i18n/index.mjs';

/**
 * The RetainNote's slots (`ctx.ui`, slots.ts): each one's name, where it is, what its items are given, the RetainNote's
 * own items in it (their ids); `menu`: its items are a menu's entries; `cards`: large cards (a `hint` under the label);
 * `single`: one item at a time (replaced or hidden by its id, none added); a builtin `locked`: never replaced nor hidden. Plain data, for the page and for the server (what an AI is told: mods-capability.mjs).
 * @returns {Array<{ name: string, where: string, props: string, builtins: Array<{ id: string, what: string, locked?: boolean }>, menu?: boolean, cards?: boolean, single?: boolean }>}
 */
export function slotList() {
	return [
		{
			name: 'ai.answer.actions',
			where: t('AI 面板里每个回答下面那一行（按钮、折叠层级、谁答的、改了哪些文件）'),
			props: '{ conversation: string | null, item: string, text: string }',
			builtins: [
				{ id: 'ai.answer.copy', what: t('复制') },
				{ id: 'ai.answer.time', what: t('什么时候答的（鼠标在回答上时显示）') },
				{ id: 'ai.answer.insert', what: t('插入到页面') },
				{ id: 'ai.answer.fork', what: t('从这里另开对话') },
				{ id: 'ai.answer.opinion', what: t('让另一个 AI 看看') },
				{ id: 'ai.answer.fold', what: t('这条回答的折叠层级（全文、关键句……），点开换级、AI 折得更准') },
				{ id: 'ai.answer.details', what: t('谁答的、用了多久、用了多少') },
				{ id: 'ai.answer.changes', what: t('这一轮改了哪些文件，点开看、撤销') },
			],
		},
		{
			name: 'ai.user.actions',
			where: t('AI 面板里你说的每句话下面那一排按钮'),
			props: '{ conversation: string | null, item: string, text: string }',
			builtins: [
				{ id: 'ai.user.time', what: t('什么时候说的') },
				{ id: 'ai.user.copy', what: t('复制') },
				{ id: 'ai.user.edit', what: t('回到这里，改一改再问（插话的：改一改再问）') },
			],
		},
		{
			name: 'ai.composer.buttons',
			where: t('AI 面板输入框左下角那一排（＋）'),
			props: '{ conversation: string | null, running: boolean }',
			builtins: [
				{ id: 'ai.composer.add', what: t('＋：添加文件、页面和引用') },
			],
		},
		{
			name: 'ai.composer.add',
			where: t('AI 面板输入框 ＋ 的菜单'),
			props: '{ conversation: string | null, running: boolean }',
			menu: true,
			builtins: [
				{ id: 'ai.composer.attach', what: t('附上文件或图片') },
				{ id: 'ai.composer.mention', what: t('提及页面或对话') },
				{ id: 'ai.composer.excerpt', what: t('引用内容') },
				{ id: 'ai.composer.references', what: t('固定参考页') },
				{ id: 'ai.composer.insert', what: t('插入分子') },
				{ id: 'ai.composer.stash', what: t('暂存草稿') },
			],
		},
		{
			name: 'ai.turn.header',
			where: t('AI 面板里每一轮的头（「运行了 2 条命令 · 用时」）'),
			props: '{ conversation: string | null, turn: string, steps: number, failed: number, completed: boolean, elapsed: string | null }',
			builtins: [{ id: 'ai.turn.capsule', what: t('执行过程的胶囊') }],
		},
		{
			name: 'ai.panel.menu',
			where: t('AI 面板右上角的 ⋯ 菜单'),
			props: '{ conversation: string | null }',
			menu: true,
			builtins: [
				{ id: 'ai.menu.history', what: t('对话记录（整页时）') },
				{ id: 'ai.menu.group-chat', what: t('新建群聊') },
				{ id: 'ai.menu.organize', what: t('整理成笔记') },
				{ id: 'ai.menu.digest', what: t('整理要点') },
				{ id: 'ai.menu.fold', what: t('新回答默认层级') },
				{ id: 'ai.menu.layout', what: t('显示方式') },
				{ id: 'ai.menu.settings', what: t('设置 › AI') },
			],
		},
		{
			name: 'ai.panel.header',
			where: t('AI 面板顶上那一栏：对话的标题，右边的按钮'),
			props: '{ conversation: string | null, title: string }',
			builtins: [
				{ id: 'ai.header.title', what: t('对话的标题和它在哪个服务上') },
				{ id: 'ai.header.layout', what: t('显示方式') },
				{ id: 'ai.header.history', what: t('对话记录') },
				{ id: 'ai.header.new', what: t('新对话') },
				{ id: 'ai.header.more', what: t('⋯ 菜单的按钮') },
			],
		},
		{
			name: 'ai.welcome.cards',
			where: t('还没连上 AI 时，欢迎页上那几张「怎么连上」的卡片'),
			props: '{ agent: string }',
			cards: true,
			builtins: [
				{ id: 'ai.welcome.opencode', what: t('免费用 OpenCode') },
				{ id: 'ai.welcome.deepseek', what: t('用 DeepSeek 账号登录') },
				{ id: 'ai.welcome.account', what: t('用 ChatGPT 或 Claude 账号') },
				{ id: 'ai.welcome.key', what: t('我有 API key') },
			],
		},
		{
			name: 'ai.card',
			where: t('对话里的卡片，一种一个 id：只能 replace 或 hide'),
			props: t('question：{ conversation, item, message, schema, answered, reply(content), decline() }（reply、decline 只在作者真的点了改装画的这张卡片时才算数）；error：{ conversation, item, message, kind, last, retry() }；notice：{ conversation, item, title, description, severity }；retry：{ conversation, item, why, retry }'),
			single: true,
			builtins: [
				{ id: 'ai.card.permission', what: t('要不要允许（AI 要做需要你同意的事）：锁着，改装不能换掉、藏起，也拿不到它的回答；只能用 ctx.styles、ctx.theme 改样子'), locked: true },
				{ id: 'ai.card.question', what: t('AI 问你的问题') },
				{ id: 'ai.card.error', what: t('这一轮出错了') },
				{ id: 'ai.card.notice', what: t('提示（比如没说话就停了）') },
				{ id: 'ai.card.retry', what: t('等一会儿再试的倒计时') },
			],
		},
		{
			name: 'ai.step',
			where: t('AI 做事的每一步（调用的一个工具）；id 是 ai.step:<工具名>；交给别的 AI 的那一步是 ai.step:delegate_to_agent'),
			props: '{ conversation: string | null, tool: string, title: string, status: string, input: unknown, output: string }',
			single: true,
			builtins: [],
		},
	];
}
