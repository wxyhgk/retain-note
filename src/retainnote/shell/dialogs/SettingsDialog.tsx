import { useEffect, useRef, useState } from 'react';
import { BellRing, Brain, Bug, ChartColumnBig, FileCode, FileSearch, HardDrive, PenLine, FolderTree, KeyRound, Languages, Newspaper, Palette, Plug, Puzzle, ScanSearch, ScanText, Search, Tablet, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';
import type { AiSettingsShown } from '../../api/client';
import { AiSettings } from './AiSettings';
import { BriefSettings } from './BriefSettings';
import { ChatTidySettings } from './ChatTidySettings';
import { ModelsSettings, type ModelsHost } from './ModelsSettings';
import { FileOpenSettings } from './FileOpenSettings';
import { EditingSettings } from './EditingSettings';
import { ErrorsSettings } from './ErrorsSettings';
import { FilesCheckSettings } from './FilesCheckSettings';
import { MemorySettings, type MemoryFocus } from './MemorySettings';
import { RemoteSettings } from './RemoteSettings';
import { SemanticSettings } from './SemanticSettings';
import { StorageSettings } from './StorageSettings';
import { ThemeSettings } from './ThemeSettings';
import { LocaleSettings } from './LocaleSettings';
import { NotionSettings } from './NotionSettings';
import { PluginSettings, type PluginsHost } from './PluginSettings';
import { ReachSettings } from './ReachSettings';
import { UsageSettings } from './UsageSettings';

export type SettingsSection = 'locale' | 'theme' | 'editing' | 'files' | 'remote' | 'notion' | 'reach' | 'ai-models' | 'ai-vision' | 'ai-search' | 'ai-memory' | 'ai-brief' | 'ai-chats' | 'ai-usage' | 'plugins' | 'upkeep-errors' | 'upkeep-files' | 'upkeep-storage';

/**
 * 设置 opened at `section`. For want of an AI setting (识别图片): `why` said above it, and `done` told what was saved
 * once it closes (null when nothing was); saved then, it closes by itself, the work asked for going on. `models`: the AI
 * panel, told of a service saved in 模型和账号 (and asked to run a login in the terminal).
 */
export type SettingsAsk = { section: SettingsSection; plugins: PluginsHost | null; models?: ModelsHost | null; why?: string; done?(settings: AiSettingsShown | null): void; memory?: MemoryFocus; card?: string; begin?: boolean };

type Entry = { id: SettingsSection; label: string; icon: LucideIcon; title: string; description: string; words: string };

/** The settings' parts, in groups as the column lists them; `words` are what a search finds them by too. */
function groups(): Array<{ name: string; entries: Entry[] }> {
	return [
		{
			name: t('偏好'),
			entries: [
				{ id: 'locale', label: t('语言'), icon: Languages, title: t('语言'), description: t('RetainNote 界面和提示用的语言。'), words: t('language locale 界面 中文 english') },
				{ id: 'theme', label: t('外观'), icon: Palette, title: t('外观'), description: t('亮色、暗色，或者跟着系统变（博客的页面也一样），和正文字号。存在这个浏览器里，马上生效'), words: t('theme dark light 暗色 亮色 深色 浅色 黑 白 夜间 外观 主题 字号 字体大小 字大 放大 缩小 font size zoom') },
				{ id: 'editing', label: t('编辑'), icon: PenLine, title: t('编辑'), description: t('在页面里打字时的帮手：括号和引号自动配对、中英文之间自动加空格。存在这个浏览器里，马上生效'), words: t('editing typing 编辑 输入 打字 括号 引号 配对 自动 空格 中英文 pangu markdown 快捷') },
				{ id: 'files', label: t('打开文件'), icon: FileCode, title: t('打开文件'), description: t('点页面里指向文件的链接（脚本、数据、PDF……）时怎么打开：在 RetainNote 里、用默认程序（比如 VS Code、预览）、在 Finder 中显示。存在这个浏览器里，改了马上生效'), words: t('file open 文件 打开 默认程序 finder vscode 附件 链接 点击') },
				{ id: 'remote', label: t('其他设备访问'), icon: Tablet, title: t('其他设备访问'), description: t('让配对过的别的电脑（浏览器）或 iPad 经局域网或 Tailscale 用这台 Mac 上的 RetainNote：页面、AI、终端都在 Mac 上跑。默认关着'), words: t('ipad iphone 远程 remote tailscale 局域网 配对 扫码 二维码 手机 平板 浏览器 电脑 browser 网页') },
			],
		},
		{
			name: 'AI',
			// The AI's settings, all here: what the panel talks to, what reads pictures, and the AIs other than pi.
			entries: [
				{ id: 'ai-models', label: t('模型和账号'), icon: KeyRound, title: t('模型和账号'), description: t('左边选一个 AI，右边是它的设置。key 和账号只存在这台电脑上。'), words: t('ai pi claude codex opencode key 模型 账号 登录 deepseek kimi api 面板 dsh harness 充值 余额 高级 程序 agent acp 接入 重启后接着做 服务商 供应商') },
				{ id: 'ai-vision', label: t('识别图片'), icon: ScanText, title: t('识别图片'), description: t('识别图片时用的大模型。key 只存在这台电脑上。'), words: t('ai key claude openai deepseek 识别 图片 公式 ocr 模型 接口') },
				{ id: 'ai-search', label: t('按意思搜'), icon: ScanSearch, title: t('按意思搜'), description: t('用向量模型（OpenAI 兼容的 /embeddings，比如本机 Ollama 的 bge-m3、硅基流动）给笔记、资料库的文字和 AI 对话建立索引，在 ⌘K 里按意思搜，AI 也能用。索引存在这台电脑上，改了笔记会在后台更新；key 只存在这台电脑上。'), words: t('semantic embedding 向量 语义 搜索 意思 索引 bge ollama siliconflow 硅基流动 rag 知识库') },
				{ id: 'ai-memory', label: t('记忆'), icon: Brain, title: t('记忆'), description: t('AI 跨对话记住的东西（笔记仓库的 .agents/memory，只在这台电脑上）：你的偏好、项目做到哪、试出来的经验。在这里看、改、归档、撤销；夜里整理的建议也在这里等你点头。'), words: t('memory 记忆 记住 偏好 整理 归档 撤销 改动 待确认 preferences') },
				{ id: 'ai-brief', label: t('简报和推荐'), icon: Newspaper, title: t('简报和推荐'), description: t('每天早上一份简报（昨天做了什么、今天要注意的），和按你关心的方向从 arXiv 找来的新论文；你不在电脑前时发到手机上。用 DeepSeek 便宜的模型，只根据你的对话、计算、记忆和笔记写。'), words: t('brief 简报 早报 日报 推荐 论文 arxiv 感兴趣 关注 方向 订阅 每天 每周 手机 qq 推送') },
				{ id: 'ai-chats', label: t('对话整理'), icon: FolderTree, title: t('对话整理'), description: t('AI 面板的对话停下后，用 DeepSeek 便宜的模型起个认得出的标题、放进合适的文件夹；30 天没动的归档。AI 做的都标着、能撤销，你自己改的名字和放的位置从不动。'), words: t('chat folder 对话 整理 归类 文件夹 标题 起名 归档 自动 archive tidy') },
				{ id: 'ai-usage', label: t('用量'), icon: ChartColumnBig, title: t('用量'), description: t('AI 面板的所有对话一共用了多少：轮数、tokens、花费，按模型、按 AI，和一周里什么时候用得多。只算 AI 自己报的。'), words: t('usage cost token 用量 花费 费用 统计 账单 钱 多少') },
			],
		},
		{
			name: t('连接'),
			entries: [
				{ id: 'notion', label: 'Notion', icon: Plug, title: 'Notion', description: t('从 Notion 导入页面和数据库，把这里的页面发送到 Notion。用你自己建的 Notion 集成的密钥，只存在这台电脑上。'), words: t('notion 连接 集成 导入 发送 同步 密钥 key 连接器') },
				{ id: 'reach', label: t('QQ 和主动消息'), icon: BellRing, title: t('QQ 和主动消息'), description: t('离开电脑时，计算跑完、AI 做完或在等你，RetainNote 发到你的 QQ；在 QQ 里也能回它、和 AI 说话。'), words: t('qq 机器人 bot 手机 通知 提醒 消息 推送 主动 免打扰 扫码 绑定 appid notify') },
			],
		},
		{
			name: t('扩展'),
			entries: [{ id: 'plugins', label: t('插件'), icon: Puzzle, title: t('插件'), description: t('plugins/ 里的每个文件夹。关掉只影响 RetainNote 和开发服务器，马上生效；博客构建和发布的页面照常用全部插件'), words: t('plugins 插件 块 计算 分子 扩展') }],
		},
		{
			name: t('维护'),
			// What keeps RetainNote well (server/routes/upkeep.mjs): what went wrong in its pages, the notes' files, the space taken.
			entries: [
				{ id: 'upkeep-files', label: t('文件检查'), icon: FileSearch, title: t('文件检查'), description: t('所有页面里没用到的图片和附件（可以移到回收站），和页面引用了却找不到的文件。'), words: t('unused missing file 文件 图片 附件 没用 多余 清理 找不到 丢失 断开 引用 回收站 维护') },
				{ id: 'upkeep-storage', label: t('存储占用'), icon: HardDrive, title: t('存储占用'), description: t('笔记和 RetainNote 放在旁边的东西各占多少空间：页面、图片和附件、历史版本、AI 对话、回收站、缓存，和最大的文件。只是看，不删东西。'), words: t('storage disk space size 存储 空间 占用 硬盘 磁盘 大小 缓存 清理 维护') },
				{ id: 'upkeep-errors', label: t('出错记录'), icon: Bug, title: t('出错记录'), description: t('RetainNote 的页面里没被处理的错误（界面出错、一块界面不显示了、没能启动完），记在笔记文件夹的缓存里，只在这台电脑上。复制给 AI 就能让它查。'), words: t('error log bug crash 出错 错误 报错 日志 白屏 崩溃 启动 维护') },
			],
		},
	];
}

/**
 * 设置, as Notion's: the parts in a column on the left (a search above them), the one chosen on the right — 语言, 外观,
 * 打开文件, …, AI (模型和账号, 识别图片, 按意思搜, 记忆, 简报和推荐, 对话整理, 用量), 插件, 维护 (文件检查, 存储占用, 出错记录). Opened from the workspace's menu at the foot of the left column, or by what wants an AI setting.
 */
/**
 * The card asked for (`data-settings-card`: where an error said the fix is, 去设置), scrolled to and pointed at a
 * moment (it may come a little after the page, read from the server); after Open Vetta's breathing section, the idea only.
 */
function usePointedCard(card: string | undefined): void {
	useEffect(() => {
		if (!card) return;
		let tries = 0;
		let fade: ReturnType<typeof setTimeout> | undefined;
		const look = setInterval(() => {
			const found = document.querySelector<HTMLElement>(`#settings-dialog [data-settings-card="${CSS.escape(card)}"]`);
			if (!found && ++tries < 30) return;
			clearInterval(look);
			if (!found) return;
			found.scrollIntoView({ block: 'center', behavior: 'smooth' });
			found.classList.add('is-pointed');
			fade = setTimeout(() => found.classList.remove('is-pointed'), 2400);
		}, 100);
		return () => {
			clearInterval(look);
			clearTimeout(fade);
		};
	}, [card]);
}

export function SettingsDialog({ section, plugins, models = null, why = '', done, memory, card, begin = false, onClose }: SettingsAsk & { onClose(): void }) {
	const [shown, setShown] = useState(section);
	usePointedCard(shown === section ? card : undefined);
	const [query, setQuery] = useState('');
	const saved = useRef<AiSettingsShown | null>(null);
	const all = groups();
	const entry = all.flatMap((group) => group.entries).find((each) => each.id === shown)!;
	const asked = query.trim().toLowerCase();
	const found = all
		.map((group) => ({ ...group, entries: group.entries.filter((each) => !asked || `${each.label} ${each.title} ${each.description} ${each.words}`.toLowerCase().includes(asked)) }))
		.filter((group) => group.entries.length);
	const close = () => {
		done?.(saved.current);
		onClose();
	};

	return (
		<Dialog open onOpenChange={(open) => !open && close()}>
			<DialogContent
				id="settings-dialog"
				className="grid h-[min(680px,calc(100vh-2rem))] max-w-[calc(100vw-2rem)] grid-cols-[220px_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-[900px]"
				onOpenAutoFocus={(event) => {
					// Opened for an AI setting: the caret goes to the field wanting it (AiSettings), not the search.
					if (why) event.preventDefault();
				}}
			>
				<nav className="flex min-h-0 flex-col gap-3 overflow-y-auto bg-(--retainnote-sidebar) p-2" aria-label={t('设置')}>
					<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
						<Search aria-hidden className="size-3.5 flex-none" />
						<input
							id="settings-search"
							className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
							placeholder={t('搜索设置')}
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							onKeyDown={(event) => {
								const first = found[0]?.entries[0];
								if (event.key === 'Enter' && first) setShown(first.id);
							}}
						/>
					</label>
					{found.map((group) => (
						<div key={group.name} className="grid gap-0.5">
							<span className="px-2 pb-0.5 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{group.name}</span>
							{group.entries.map((each) => (
								<button
									key={each.id}
									type="button"
									data-section={each.id}
									aria-current={each.id === shown ? 'page' : undefined}
									className={cn(
										'flex h-8 items-center gap-2.5 rounded-sm px-2 text-left text-(length:--retainnote-fs-ui) text-foreground transition-colors hover:bg-(--retainnote-hover)',
										each.id === shown && 'bg-accent font-medium text-accent-foreground hover:bg-accent',
									)}
									onClick={() => setShown(each.id)}
								>
									<each.icon aria-hidden className="size-3.5 text-muted-foreground" />
									{each.label}
								</button>
							))}
						</div>
					))}
					{!found.length && <p className="px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
				</nav>
				{/* 模型和账号 is two columns of its own (ModelsSettings.tsx): given the width the others leave as margins. */}
				<section id={`settings-${shown}`} className={cn('min-h-0 overflow-y-auto pt-9 pb-8', shown === 'ai-models' ? 'px-6' : 'px-8 sm:px-14')}>
					<div className={cn('mx-auto grid gap-6', shown === 'ai-models' ? 'max-w-[720px]' : 'max-w-[560px]')}>
						<header className="grid gap-1.5 pr-6">
							<DialogTitle className="text-(length:--retainnote-fs-heading) font-semibold text-accent-foreground">{entry.title}</DialogTitle>
							<DialogDescription className="text-(length:--retainnote-fs-caption) leading-normal">{entry.description}</DialogDescription>
						</header>
						<div className="border-t border-border pt-5">
							{shown === 'locale' && <LocaleSettings />}
							{shown === 'theme' && <ThemeSettings />}
							{shown === 'editing' && <EditingSettings />}
							{shown === 'files' && <FileOpenSettings />}
							{shown === 'remote' && <RemoteSettings />}
							{shown === 'notion' && <NotionSettings />}
							{shown === 'reach' && <ReachSettings />}
							{shown === 'ai-models' && <ModelsSettings host={models} card={section === 'ai-models' ? card : undefined} begin={section === 'ai-models' && begin ? card : undefined} />}
							{shown === 'ai-search' && <SemanticSettings />}
							{shown === 'ai-memory' && <MemorySettings focus={section === 'ai-memory' ? memory : undefined} onClose={close} />}
							{shown === 'ai-brief' && <BriefSettings />}
							{shown === 'ai-chats' && <ChatTidySettings />}
							{shown === 'ai-usage' && <UsageSettings />}
							{shown === 'ai-vision' && (
								<AiSettings
									why={why}
									onSaved={(settings) => {
										saved.current = settings;
										// Asked for by work waiting on it: that goes on.
										if (why) close();
									}}
								/>
							)}
							{shown === 'plugins' && plugins && <PluginSettings host={plugins} />}
							{shown === 'upkeep-errors' && <ErrorsSettings />}
							{shown === 'upkeep-files' && <FilesCheckSettings onClose={close} />}
							{shown === 'upkeep-storage' && <StorageSettings />}
						</div>
					</div>
				</section>
			</DialogContent>
		</Dialog>
	);
}
