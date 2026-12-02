import { t } from '@blog/i18n/index.mjs';

/**
 * The RetainNote's slots (`ctx.ui`, slots.ts): each one's name, where it is, what its items are given, the RetainNote's
 * own items in it (their ids). Plain data, for the page and for the server (what an AI is told: mods-capability.mjs).
 * @returns {Array<{ name: string, where: string, props: string, builtins: Array<{ id: string, what: string }>, menu?: boolean }>}
 */
export function slotList() {
	return [
		{
			name: 'ai.answer.actions',
			where: t('AI 面板里每个回答下面那一排按钮'),
			props: '{ conversation: string | null, item: string, text: string }',
			builtins: [
				{ id: 'ai.answer.insert', what: t('插入到页面') },
				{ id: 'ai.answer.copy', what: t('复制') },
				{ id: 'ai.answer.fork', what: t('从这里另开对话') },
				{ id: 'ai.answer.opinion', what: t('让另一个 AI 看看') },
				{ id: 'ai.answer.details', what: t('谁答的、用了多久、用了多少') },
			],
		},
		{
			name: 'ai.composer.buttons',
			where: t('AI 面板输入框上面那一排（附上文件、插入分子）'),
			props: '{ conversation: string | null, running: boolean }',
			builtins: [
				{ id: 'ai.composer.attach', what: t('附上文件') },
				{ id: 'ai.composer.insert', what: t('插入分子等') },
			],
		},
		{
			name: 'ai.turn.header',
			where: t('AI 面板里每一轮的头（「执行过程 N 步 · 用时」）'),
			props: '{ conversation: string | null, turn: string, steps: number, failed: number, completed: boolean, elapsed: string | null }',
			builtins: [{ id: 'ai.turn.capsule', what: t('执行过程的胶囊') }],
		},
		{
			name: 'ai.panel.menu',
			where: t('AI 面板右上角的 ⋯ 菜单'),
			props: '{ conversation: string | null }',
			menu: true,
			builtins: [
				{ id: 'ai.menu.group-chat', what: t('新建群聊') },
				{ id: 'ai.menu.organize', what: t('整理成笔记') },
				{ id: 'ai.menu.digest', what: t('整理要点') },
				{ id: 'ai.menu.fold', what: t('新回答默认层级') },
				{ id: 'ai.menu.layout', what: t('显示方式') },
				{ id: 'ai.menu.settings', what: t('设置 › AI') },
			],
		},
		{
			name: 'ai.step',
			where: t('AI 做事的每一步（调用的一个工具）；id 是 ai.step:<工具名>'),
			props: '{ conversation: string | null, tool: string, title: string, status: string, input: unknown, output: string }',
			builtins: [],
		},
	];
}
