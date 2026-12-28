/*
 * The cards of 设置, each registered with its page, its name and the words a search finds it by, and the old names of
 * the parts (one page each, before 2026-11-30) as where they are now. After Open Vetta (https://github.com/openvetta/
 * open-vetta, apps/desktop/src/renderer/domains/settings/registry.ts, Apache License 2.0, see THIRD_PARTY_NOTICES.md):
 * its `SETTINGS_TABS` and `SETTINGS_SECTIONS` (a tab and the sections in it, a section found by ⌘K and opened at by
 * `/settings/$tab?section=<id>`); written anew for the RetainNote.
 */
import {
	Blocks,
	Bot,
	Keyboard,
	KeyRound,
	Brain,
	Bug,
	ChartColumnBig,
	Coins,
	FileSearch,
	FileSymlink,
	HardDrive,
	Languages,
	MessageCircle,
	MessagesSquare,
	MonitorSmartphone,
	Newspaper,
	Package,
	Palette,
	PencilLine,
	Plug,
	Plus,
	Puzzle,
	RotateCcw,
	ScanSearch,
	ScanText,
	Settings2,
	ShieldCheck,
	Sparkles,
	Star,
	Stethoscope,
	Table2,
	FlaskConical,
	Telescope,
	WandSparkles,
	type IconType,
} from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';

/** The pages of 设置, as the column lists them (诊断 at its foot). */
export type SettingsPage = 'general' | 'ai' | 'auto' | 'connect' | 'plugins' | 'upkeep';

/** What 设置 was opened at before it was six pages: each one a card (or a page) now, opened at as it was. */
export type OldSection = 'locale' | 'theme' | 'editing' | 'files' | 'remote' | 'notion' | 'reach' | 'ai-models' | 'ai-vision' | 'ai-search' | 'ai-memory' | 'ai-brief' | 'ai-chats' | 'ai-usage' | 'plugins' | 'upkeep-errors' | 'upkeep-files' | 'upkeep-storage';

/** Where 设置 is opened: a page, or a part by its old name (openSettings('ai-models', card), 'ai-search', 'notion'…). */
export type SettingsSection = SettingsPage | OldSection;

export const PAGES: SettingsPage[] = ['general', 'ai', 'auto', 'connect', 'plugins', 'upkeep'];

/** The old parts: the page each is on now and its card there (none: the page itself). */
const OLD: Record<OldSection, { page: SettingsPage; card?: string }> = {
	locale: { page: 'general', card: 'locale' },
	theme: { page: 'general', card: 'theme' },
	editing: { page: 'general', card: 'editing' },
	files: { page: 'general', card: 'files' },
	remote: { page: 'connect', card: 'remote' },
	notion: { page: 'connect', card: 'notion' },
	reach: { page: 'connect', card: 'reach' },
	'ai-models': { page: 'ai' },
	'ai-vision': { page: 'ai', card: 'ai-vision' },
	'ai-search': { page: 'ai', card: 'ai-search' },
	'ai-usage': { page: 'ai', card: 'ai-usage' },
	'ai-memory': { page: 'auto', card: 'ai-memory' },
	'ai-brief': { page: 'auto', card: 'ai-brief' },
	'ai-chats': { page: 'auto', card: 'ai-chats' },
	plugins: { page: 'plugins' },
	'upkeep-files': { page: 'upkeep', card: 'upkeep-files' },
	'upkeep-storage': { page: 'upkeep', card: 'upkeep-storage' },
	'upkeep-errors': { page: 'upkeep', card: 'upkeep-errors' },
};

/** The AIs that take services, each with a card of what it runs on (`agent-services-<kind>`). */
const SERVICE_AIS: Array<[string, string]> = [
	['pi', 'pi'],
	['claude', 'Claude Code'],
	['codex', 'Codex'],
	['opencode', 'OpenCode'],
];

/**
 * Cards by the names they had: 服务 (`ai-services`, one page of keys for every AI, 2026-12-01 to 12-03) is each AI's
 * own now; asked for (an old link, 去填 key), pi's (it takes every kind of service).
 */
const CARDS_BEFORE: Record<string, string> = { 'ai-services': 'agent-services-pi' };
export const cardNow = (card: string): string => CARDS_BEFORE[card] ?? card;

/**
 * Cards on another page than the part they were asked by: what was 设置 › AI › 通用 (新对话默认用, 便宜的模型, 重启后接着做)
 * is on 设置 › 通用 since 2026-12-03 (openSettings('ai-models', 'agents-go-on') lands there).
 */
const CARD_PAGES: Record<string, SettingsPage> = { 'agents-default': 'general', 'agents-cheap-model': 'general', 'agents-go-on': 'general' };

/** Where `section` (a page, or an old part) is: its page, and the card asked for (`card`, else the old part's). */
export function placeOf(section: SettingsSection, card?: string): { page: SettingsPage; card?: string } {
	if (card) card = cardNow(card);
	if (card && CARD_PAGES[card]) return { page: CARD_PAGES[card], card };
	if ((PAGES as string[]).includes(section)) return { page: section as SettingsPage, ...(card ? { card } : {}) };
	const old = OLD[section as OldSection] ?? { page: 'general' as const };
	const pointed = card || old.card;
	return { page: old.page, ...(pointed ? { card: pointed } : {}) };
}

/** A page's icon (the column's, its title's). */
export const PAGE_ICONS: Record<SettingsPage, IconType> = { general: Settings2, ai: Sparkles, auto: WandSparkles, connect: Plug, plugins: Puzzle, upkeep: Stethoscope };

/** A page as the column names it, and what it is (in ⓘ beside its title). */
export function pageInfo(page: SettingsPage): { label: string; description: string } {
	switch (page) {
		case 'general':
			return { label: t('通用'), description: t('界面语言、外观、打字时的帮手，和所有 AI 都一样的设置。') };
		case 'ai':
			return { label: 'AI', description: t('左边选一个 AI，右边是它的设置。key 和账号只存在这台电脑上。') };
		case 'auto':
			return { label: t('自动帮你做'), description: t('RetainNote 用便宜的模型替你做的事：记忆、对话整理、简报和论文推荐。') };
		case 'connect':
			return { label: t('连接'), description: t('QQ、Telegram、别的设备和 Notion：RetainNote 和外面连起来。') };
		case 'plugins':
			return { label: t('插件'), description: t('plugins/ 里的插件，关掉只影响 RetainNote，马上生效。') };
		case 'upkeep':
			return { label: t('诊断'), description: t('笔记的文件、占的空间、RetainNote 出过的错。') };
	}
}

/**
 * A card of 设置, as a search finds it: its page, its name, the words it is found by besides. `point`: false for one
 * that is a whole page (插件), only shown, not pointed at.
 */
export type SettingsCardEntry = { id: string; page: SettingsPage; label: string; words: string; icon: IconType; point?: false };

/** Every card, in the order of the pages. */
export function settingsCards(): SettingsCardEntry[] {
	return [
		{ id: 'locale', page: 'general', label: t('语言'), icon: Languages, words: t('language locale 界面 中文 english') },
		{ id: 'theme', page: 'general', label: t('外观'), icon: Palette, words: t('theme dark light 暗色 亮色 深色 浅色 黑 白 夜间 外观 主题 字号 字体大小 字大 放大 缩小 font size zoom') },
		{ id: 'editing', page: 'general', label: t('编辑'), icon: PencilLine, words: t('editing typing 编辑 输入 打字 括号 引号 配对 自动 空格 中英文 pangu markdown 快捷 实时协同 协作 多人 同步 光标 collab collaboration') },
		{ id: 'shortcuts', page: 'general', label: t('快捷键'), icon: Keyboard, words: t('shortcut 快捷键 按键 热键 键盘 组合键 cmd ctrl') },
		{ id: 'files', page: 'general', label: t('打开文件'), icon: FileSymlink, words: t('file open 文件 打开 默认程序 finder vscode 附件 链接 点击') },
		// What is the same for every AI (AiGeneralSettings.tsx): on 通用, not under the AIs.
		{ id: 'agents-default', page: 'general', label: t('新对话默认用'), icon: Star, words: t('default 默认 新对话 ai 面板 通用') },
		{ id: 'agents-go-on', page: 'general', label: t('重启后接着做'), icon: RotateCcw, words: t('restart resume 重启 接着做 继续 通用 ai') },

		{ id: 'opencode', page: 'ai', label: 'OpenCode', icon: Bot, words: t('opencode 免费 free 下载 不用登录') },
		{ id: 'deepseek', page: 'ai', label: 'DeepSeek', icon: Bot, words: t('deepseek 账号 登录 余额 充值 dsh harness 推荐') },
		{ id: 'pi', page: 'ai', label: 'pi', icon: Bot, words: t('pi 自己的设置 本机 ~/.pi 服务') },
		{ id: 'claude', page: 'ai', label: 'Claude Code', icon: Bot, words: t('claude anthropic key 账号 登录 订阅 pro max 服务') },
		{ id: 'codex', page: 'ai', label: 'Codex', icon: Bot, words: t('codex chatgpt openai 账号 登录 订阅 responses') },
		// What each AI runs on (ServicesSettings.tsx AgentServices): its own setting and the services added for it.
		...SERVICE_AIS.map(([kind, name]) => ({ id: `agent-services-${kind}`, page: 'ai' as const, label: t('{ai} 用哪个模型来源', { ai: name }), icon: KeyRound, words: t('service key api 模型 服务 服务商 供应商 地址 中转 网关 加一个 加一家 来源 deepseek kimi 智谱 通义 千问 minimax openrouter openai anthropic gemini 硅基流动 火山 豆包 小米 ollama') })),
		{ id: 'ai-vision', page: 'ai', label: t('识别图片'), icon: ScanText, words: t('ai key claude openai deepseek 识别 图片 公式 ocr 模型 接口 vision') },
		{ id: 'ai-search', page: 'ai', label: t('按意思搜'), icon: ScanSearch, words: t('semantic embedding 向量 语义 搜索 意思 索引 bge ollama siliconflow 硅基流动 rag 知识库') },
		{ id: 'ai-usage', page: 'ai', label: t('用量'), icon: ChartColumnBig, words: t('usage cost token 用量 花费 费用 统计 账单 钱 多少 趋势 热力图 导出 export csv json') },
		{ id: 'catalog', page: 'ai', label: t('接入更多 AI'), icon: Plus, words: t('acp agent registry 目录 接入 更多 gemini cline kimi grok cursor') },

		{ id: 'cheap-model', page: 'auto', label: t('便宜的模型'), icon: Coins, words: t('cheap model 便宜 模型 后台 小活 自动 deepseek harness opencode 免费 测试 openai anthropic') },
		{ id: 'ai-memory', page: 'auto', label: t('记忆'), icon: Brain, words: t('memory 记忆 记住 偏好 整理 归档 撤销 改动 待确认 夜里 preferences') },
		{ id: 'ai-chats', page: 'auto', label: t('对话整理'), icon: MessagesSquare, words: t('chat folder 对话 整理 归类 文件夹 标题 起名 归档 自动 archive tidy') },
		{ id: 'ai-brief', page: 'auto', label: t('每天简报'), icon: Newspaper, words: t('brief 简报 早报 日报 每天 手机 qq 推送') },
		{ id: 'found', page: 'auto', label: t('论文推荐'), icon: Telescope, words: t('推荐 论文 arxiv 感兴趣 关注 方向 订阅 每周 found paper') },
		{ id: 'ai-trial', page: 'auto', label: t('AI 每天试用'), icon: FlaskConical, words: t('trial 试用 测试 报告 问题 每天 自动 bug') },

		{ id: 'reach', page: 'connect', label: t('QQ、Telegram 和主动消息'), icon: MessageCircle, words: t('qq telegram tg 电报 机器人 bot botfather token 手机 通知 提醒 消息 推送 主动 免打扰 扫码 绑定 appid notify') },
		{ id: 'remote', page: 'connect', label: t('其他设备访问'), icon: MonitorSmartphone, words: t('ipad iphone 远程 remote tailscale 局域网 配对 扫码 二维码 手机 平板 浏览器 电脑 browser 网页') },
		{ id: 'notion', page: 'connect', label: 'Notion', icon: Table2, words: t('notion 连接 集成 导入 发送 同步 密钥 key 连接器') },

		{ id: 'plugins', page: 'plugins', label: t('插件'), icon: Puzzle, words: t('plugins 插件 块 计算 分子 扩展 开关'), point: false },
		{ id: 'agent-skills', page: 'plugins', label: t('技能 · Skills'), icon: Blocks, words: t('skill.md 导入 技能 AI 指令') },
		{ id: 'agent-mcp', page: 'plugins', label: t('MCP · 虚拟文件树'), icon: Plug, words: t('MCP 控制树 工具 转发 连接 AI') },
		{ id: 'capability-packages', page: 'plugins', label: t('AI 能力包'), icon: Package, words: t('capability package 能力 包 高级') },
		{ id: 'rule-extensions', page: 'plugins', label: t('CSV 规则扩展'), icon: Blocks, words: t('csv rule 规则 扩展 预检 高级') },
		{ id: 'capabilities', page: 'plugins', label: t('能力授权与审计'), icon: ShieldCheck, words: t('capability grant audit 授权 审计 限时 高级') },

		{ id: 'upkeep-files', page: 'upkeep', label: t('文件检查'), icon: FileSearch, words: t('unused missing file 文件 图片 附件 没用 多余 清理 找不到 丢失 断开 引用 回收站 维护') },
		{ id: 'upkeep-storage', page: 'upkeep', label: t('存储占用'), icon: HardDrive, words: t('storage disk space size 存储 空间 占用 硬盘 磁盘 大小 缓存 清理 维护') },
		{ id: 'upkeep-errors', page: 'upkeep', label: t('出错记录'), icon: Bug, words: t('error log bug crash 出错 错误 报错 日志 白屏 崩溃 启动 维护') },
	];
}

/** A card's icon (its head's, the search's), by its id. */
export function cardIcon(id: string): IconType | undefined {
	return settingsCards().find((card) => card.id === id)?.icon;
}

/** The cards a search finds: each word of it (split at spaces) in the card's name, its words or its page's name. */
export function findCards(query: string): SettingsCardEntry[] {
	const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
	if (!words.length) return [];
	return settingsCards().filter((card) => {
		const text = `${card.label} ${card.words} ${pageInfo(card.page).label}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
}
