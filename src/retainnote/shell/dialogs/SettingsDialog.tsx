import { useEffect, useRef, useState } from 'react';
import { Bug, FileSearch, HardDrive, KeyRound, Search } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';
import type { AiSettingsShown } from '../../api/client';
import { tidyShown, type TidyShown } from '../../api/chat-tidy';
import { openMemory } from './ask';
import { BriefSettings } from './BriefSettings';
import { ChatTidySettings } from './ChatTidySettings';
import { ModelsSettings, type ModelsHost } from './ModelsSettings';
import { FileOpenSettings, IN_RETAINNOTE } from './FileOpenSettings';
import { ALWAYS_TYPED, EditingSettings } from './EditingSettings';
import { ErrorsSettings } from './ErrorsSettings';
import { FilesCheckSettings } from './FilesCheckSettings';
import { MemorySwitches } from './MemorySwitches';
import { RemoteSettings } from './RemoteSettings';
import { StorageSettings } from './StorageSettings';
import { ThemeSettings } from './ThemeSettings';
import { LocaleSettings } from './LocaleSettings';
import { NotionSettings } from './NotionSettings';
import { PluginSettings, type PluginsHost } from './PluginSettings';
import { ReachSettings } from './ReachSettings';
import { Fold, Hint, PointedCard, SettingsCard, SettingsTabs, StateIcon, usePointed, type Pointed } from './settings-parts';
import { cardIcon, findCards, PAGE_ICONS, pageInfo, PAGES, placeOf, type SettingsCardEntry, type SettingsPage, type SettingsSection } from './settings-registry';

export type { SettingsSection } from './settings-registry';

/**
 * 设置 opened at `section` (a page, or a part by its old name: settings-registry.ts), at its card `card`, pointed at. For
 * want of an AI setting (识别图片): `why` said above it, and `done` told what was saved once it closes (null when nothing
 * was); saved then, it closes by itself, the work asked for going on. `models`: the AI panel, told of a service saved on
 * the AI page (and asked to run a login in the terminal).
 */
export type SettingsAsk = { section: SettingsSection; plugins: PluginsHost | null; models?: ModelsHost | null; why?: string; done?(settings: AiSettingsShown | null): void; card?: string; begin?: boolean };

/**
 * The card pointed at (`data-settings-card`: where an error said the fix is, 去设置, or what the search found), scrolled to
 * and ringed a moment (it may come a little after the page, read from the server, or a fold opening); after Open Vetta's
 * breathing section, the idea only.
 */
function usePointedCard(pointed: Pointed): void {
	useEffect(() => {
		if (!pointed) return;
		let tries = 0;
		let fade: ReturnType<typeof setTimeout> | undefined;
		const look = setInterval(() => {
			const found = document.querySelector<HTMLElement>(`#settings-dialog [data-settings-card="${CSS.escape(pointed.card)}"]`);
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
	}, [pointed]);
}

/**
 * 设置, six pages in a column on the left (a search above them), the one chosen on the right: 通用, AI, 自动帮你做, 连接,
 * 插件, and 诊断 at the foot. Each page is cards: switches first, then lists, what is seldom changed folded under 高级 or
 * 更多 at the end. The search finds cards (settings-registry.ts), not pages: ↵ goes to the first (↑↓ choose), its page
 * shown, the card pointed at. Opened from the workspace's menu at the foot of the left column, or by what wants a setting.
 */
export function SettingsDialog({ section, plugins, models = null, why = '', done, card, begin = false, onClose }: SettingsAsk & { onClose(): void }) {
	const first = placeOf(section, card);
	const [page, setPage] = useState<SettingsPage>(first.page);
	const counter = useRef(1);
	const [pointed, setPointed] = useState<Pointed>(first.card ? { card: first.card, n: 1 } : null);
	usePointedCard(pointed);
	const [query, setQuery] = useState('');
	const [active, setActive] = useState(0);
	const saved = useRef<AiSettingsShown | null>(null);
	const found = findCards(query);
	const searching = Boolean(query.trim());
	const close = () => {
		done?.(saved.current);
		onClose();
	};

	/** Asked again while open, for another card (Dialogs.tsx keeps it for the same part): there. */
	const asked = useRef(`${section}|${card ?? ''}`);
	useEffect(() => {
		const now = `${section}|${card ?? ''}`;
		if (asked.current === now) return;
		asked.current = now;
		const place = placeOf(section, card);
		setPage(place.page);
		setPointed(place.card ? { card: place.card, n: ++counter.current } : null);
	}, [section, card]);

	/** A card gone to (found by the search, or a page's link to another): its page, it pointed at. */
	const goTo = (entry: Pick<SettingsCardEntry, 'id' | 'page' | 'point'>) => {
		setPage(entry.page);
		setPointed(entry.point === false ? null : { card: entry.id, n: ++counter.current });
	};
	const show = (next: SettingsPage) => {
		setPage(next);
		setPointed(null);
	};
	const info = pageInfo(page);
	const PageIcon = PAGE_ICONS[page];

	return (
		<Dialog open onOpenChange={(open) => !open && close()}>
			<DialogContent
				id="settings-dialog"
				className="grid h-[min(680px,calc(100vh-2rem))] max-w-[calc(100vw-2rem)] grid-cols-[208px_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-[900px]"
				onOpenAutoFocus={(event) => {
					// Opened for an AI setting: the caret goes to the field wanting it (AiSettings), not the search.
					if (why) event.preventDefault();
				}}
				onEscapeKeyDown={(event) => {
					// Esc in a search: the search emptied, 设置 kept open.
					if (searching && document.activeElement?.id === 'settings-search') {
						event.preventDefault();
						setQuery('');
					}
				}}
			>
				<nav className="flex min-h-0 flex-col gap-3 overflow-y-auto bg-(--retainnote-sidebar) p-2" aria-label={t('设置')}>
					<label className="flex h-8 flex-none items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
						<Search aria-hidden className="size-3.5 flex-none" />
						<input
							id="settings-search"
							className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
							placeholder={t('搜索设置')}
							value={query}
							onChange={(event) => {
								setQuery(event.target.value);
								setActive(0);
							}}
							onKeyDown={(event) => {
								if (event.nativeEvent.isComposing) return;
								if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
									event.preventDefault();
									if (found.length) setActive((active + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
								} else if (event.key === 'Enter' && found[active]) {
									event.preventDefault();
									goTo(found[active]);
								}
							}}
						/>
					</label>
					{searching ? (
						<div id="settings-results" className="grid gap-0.5" role="listbox" aria-label={t('搜到的设置')}>
							{found.map((entry, index) => (
								<button
									key={entry.id}
									type="button"
									role="option"
									aria-selected={index === active}
									data-settings-result={entry.id}
									className={cn('flex h-8 items-center gap-2 rounded-sm px-2 text-left transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover)', index === active && 'bg-accent hover:bg-accent')}
									onMouseEnter={() => setActive(index)}
									onClick={() => goTo(entry)}
								>
									<entry.icon aria-hidden className="size-(--retainnote-icon-sm) flex-none text-muted-foreground" />
									<span className="min-w-0 flex-1 truncate text-(length:--retainnote-fs-ui) text-foreground">{entry.label}</span>
									<span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{pageInfo(entry.page).label}</span>
								</button>
							))}
							{!found.length && <p className="px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
						</div>
					) : (
						<div className="flex min-h-0 flex-1 flex-col gap-0.5">
							{PAGES.map((each) => {
								const Icon = PAGE_ICONS[each];
								return (
									<button
										key={each}
										type="button"
										data-section={each}
										aria-current={each === page ? 'page' : undefined}
										className={cn(
											'flex h-8 flex-none items-center gap-2.5 rounded-sm px-2 text-left text-(length:--retainnote-fs-ui) text-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover)',
											each === page && 'bg-accent font-medium text-accent-foreground hover:bg-accent',
											// 诊断, not a setting: at the foot.
											each === 'upkeep' && 'mt-auto',
										)}
										onClick={() => show(each)}
									>
										<Icon aria-hidden className={cn('size-(--retainnote-icon-md) text-muted-foreground', each === page && 'text-foreground')} />
										{pageInfo(each).label}
									</button>
								);
							})}
						</div>
					)}
				</nav>
				{/* The AI page is two columns of its own (ModelsSettings.tsx): given the width the others leave as margins. */}
				<section id={`settings-page-${page}`} data-page={page} className={cn('min-h-0 overflow-y-auto pt-8 pb-10', page === 'ai' ? 'px-6' : 'px-6 sm:px-12')}>
					<div className={cn('mx-auto grid gap-6', page === 'ai' ? 'max-w-[720px]' : 'max-w-[560px]')}>
						{/* The page's name, what it is in ⓘ beside it (and told to a screen reader), not a line under it. */}
						<header className="flex items-center gap-2 pr-6">
							<PageIcon aria-hidden className="size-5 flex-none text-muted-foreground" />
							<DialogTitle className="text-(length:--retainnote-fs-heading) font-semibold text-accent-foreground">{info.label}</DialogTitle>
							<Hint text={info.description} />
							<DialogDescription className="sr-only">{info.description}</DialogDescription>
						</header>
						<PointedCard value={pointed}>
							{page === 'general' && <GeneralPage />}
							{page === 'ai' && (
								<div id="settings-ai-models">
									<ModelsSettings
										host={models}
										card={first.page === 'ai' ? first.card : undefined}
										begin={first.page === 'ai' && begin ? first.card : undefined}
										vision={{
											why,
											onSaved: (settings) => {
												saved.current = settings;
												// Asked for by work waiting on it: that goes on.
												if (why) close();
											},
										}}
									/>
								</div>
							)}
							{page === 'auto' && (
								<AutoPage
									onKey={() => goTo({ id: 'pi', page: 'ai' })}
									onManageMemory={() => {
										close();
										openMemory();
									}}
								/>
							)}
							{page === 'connect' && <ConnectPage />}
							{page === 'plugins' && plugins && (
								<SettingsCard id="plugins">
									<PluginSettings host={plugins} />
								</SettingsCard>
							)}
							{page === 'upkeep' && <UpkeepPage onClose={close} />}
						</PointedCard>
					</div>
				</section>
			</DialogContent>
		</Dialog>
	);
}

/** 通用: 语言 in a line; 外观; 编辑; 打开文件 under 更多. */
function GeneralPage() {
	return (
		<div className="grid gap-8">
			<SettingsCard id="locale">
				<LocaleSettings />
			</SettingsCard>
			<SettingsCard id="theme" icon={cardIcon('theme')} title={t('外观')} about={t('亮色、暗色，或者跟着系统变（博客的页面也一样），和正文字号。存在这个浏览器里，马上生效')}>
				<ThemeSettings />
			</SettingsCard>
			<SettingsCard
				id="editing"
				icon={cardIcon('editing')}
				title={t('编辑')}
				about={
					<>
						{t('在页面里打字时的帮手：括号和引号自动配对、中英文之间自动加空格。存在这个浏览器里，马上生效')}
						<br />
						{ALWAYS_TYPED()}
					</>
				}
			>
				<EditingSettings />
			</SettingsCard>
			<Fold id="general-more" label={t('更多')} cards={['files']}>
				<SettingsCard
					id="files"
					icon={cardIcon('files')}
					title={t('打开文件')}
					about={
						<>
							{t('点页面里指向文件的链接（脚本、数据、PDF……）时怎么打开：在 RetainNote 里、用默认程序（比如 VS Code、预览）、在 Finder 中显示。存在这个浏览器里，改了马上生效')}
							<br />
							{IN_RETAINNOTE()}
						</>
					}
				>
					<FileOpenSettings />
				</SettingsCard>
			</Fold>
		</div>
	);
}

/**
 * What all of 自动帮你做 needs (server/ai/cheap-model.mjs): DeepSeek's cheap model, by a DeepSeek API key saved for
 * Claude Code's DeepSeek or for pi's (a DeepSeek account signed in for the AI panel is not a key). Which one it uses, or
 * that there is none, with the way to give it.
 */
function CheapModelNote({ onKey }: { onKey(): void }) {
	const [shown, setShown] = useState<TidyShown | null>(null);
	useEffect(() => {
		tidyShown().then(setShown, () => {});
	}, []);
	if (!shown) return <p className="min-h-9" />;
	const local = shown.why === 'not-local';
	return (
		<div id="settings-cheap-model" data-ready={shown.model ? 'true' : 'false'} className={cn('flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border px-3 py-1.5 text-(length:--retainnote-fs-caption) leading-normal', shown.model ? 'border-border bg-(--retainnote-card) text-muted-foreground' : 'border-dashed border-border text-foreground')}>
			<StateIcon tone={shown.model ? 'ok' : local ? 'off' : 'todo'} />
			<span className="min-w-0 flex-1 truncate">
				{shown.model ? t('便宜的模型：{service} · {model}', { service: shown.model.service, model: shown.model.model }) : local ? t('测试服务器只问本机的模型') : t('还没有便宜的模型')}
			</span>
			<Hint
				text={
					shown.model
						? t('下面这些都用 {service} 的 {model}（便宜的模型），来自你给 Claude Code 或 pi 填的 DeepSeek key。', { service: shown.model.service, model: shown.model.model })
						: local
							? t('测试服务器只问本机的模型，不会去问真的服务。')
							: t('下面这些要先有便宜的模型：在「AI」里给 Claude Code 或 pi 填上 DeepSeek 的 API key（只登录 DeepSeek 账号不算）。没有就都不做。')
				}
			/>
			{!shown.model && !local && (
				<Button id="settings-cheap-model-go" type="button" variant="outline" size="sm" className="h-7 gap-1 px-2.5 text-(length:--retainnote-fs-caption)" onClick={onKey}>
					<KeyRound aria-hidden className="size-(--retainnote-icon-sm)" />
					{t('去填 key')}
				</Button>
			)}
		</div>
	);
}

/** 自动帮你做: what the cheap model is (or that there is none); 记忆's switches and 管理记忆…, 对话整理, 每天简报, 论文推荐. */
function AutoPage({ onKey, onManageMemory }: { onKey(): void; onManageMemory(): void }) {
	return (
		<div className="grid gap-8">
			<CheapModelNote onKey={onKey} />
			<SettingsCard id="ai-memory" icon={cardIcon('ai-memory')} title={t('记忆')} about={t('AI 跨对话记住的东西：你的偏好、项目做到哪、试出来的经验。只在这台电脑上。')}>
				<MemorySwitches onManage={onManageMemory} />
			</SettingsCard>
			<SettingsCard id="ai-chats" icon={cardIcon('ai-chats')} title={t('对话整理')} about={t('AI 面板的对话停下后，起个认得出的标题、放进合适的文件夹；30 天没动的归档。AI 做的都标着、能撤销，你自己改的名字和放的位置从不动。')}>
				<ChatTidySettings />
			</SettingsCard>
			<SettingsCard id="ai-brief" icon={cardIcon('ai-brief')} title={t('简报和论文推荐')} about={t('每天早上一份简报（昨天做了什么、今天要注意的），和按你关心的方向从 arXiv 找来的新论文；你不在电脑前时发到手机上。只根据你的对话、计算、记忆和笔记写。')}>
				<BriefSettings />
			</SettingsCard>
		</div>
	);
}

/** 连接: QQ and what is told there, other devices, Notion. */
function ConnectPage() {
	return (
		<div className="grid gap-8">
			<SettingsCard id="reach" icon={cardIcon('reach')} title={t('QQ 和主动消息')} about={t('离开电脑时，计算跑完、AI 做完或在等你，RetainNote 发到你的 QQ；在 QQ 里也能回它、和 AI 说话。')}>
				<ReachSettings />
			</SettingsCard>
			<SettingsCard id="remote" icon={cardIcon('remote')} title={t('其他设备访问')} about={t('让配对过的别的电脑（浏览器）或 iPad 经局域网或 Tailscale 用这台 Mac 上的 RetainNote：页面、AI、终端都在 Mac 上跑。默认关着')}>
				<RemoteSettings />
			</SettingsCard>
			<SettingsCard id="notion" icon={cardIcon('notion')} title="Notion" about={t('从 Notion 导入页面和数据库，把这里的页面发送到 Notion。用你自己建的 Notion 集成的密钥，只存在这台电脑上。')}>
				<NotionSettings />
			</SettingsCard>
		</div>
	);
}

const UPKEEP = ['upkeep-files', 'upkeep-storage', 'upkeep-errors'] as const;
type UpkeepTab = (typeof UPKEEP)[number];
const isUpkeep = (card: string | undefined): card is UpkeepTab => (UPKEEP as readonly string[]).includes(card ?? '');

/** 诊断 (server/routes/upkeep.mjs): 文件检查, 存储占用, 出错记录, a tab each. Only looked at; nothing changed unless asked. */
function UpkeepPage({ onClose }: { onClose(): void }) {
	const pointed = usePointed();
	const [tab, setTab] = useState<UpkeepTab>(() => (isUpkeep(pointed?.card) ? pointed.card : 'upkeep-files'));
	useEffect(() => {
		if (pointed && isUpkeep(pointed.card)) setTab(pointed.card);
	}, [pointed]);
	const about: Record<UpkeepTab, string> = {
		'upkeep-files': t('所有页面里没用到的图片和附件（可以移到回收站），和页面引用了却找不到的文件。'),
		'upkeep-storage': t('笔记和 RetainNote 放在旁边的东西各占多少空间：页面、图片和附件、历史版本、AI 对话、回收站、缓存，和最大的文件。只是看，不删东西。'),
		'upkeep-errors': t('RetainNote 的页面里没被处理的错误（界面出错、一块界面不显示了、没能启动完），记在笔记文件夹的缓存里，只在这台电脑上。复制给 AI 就能让它查。'),
	};
	return (
		<div className="grid gap-5">
			<SettingsTabs<UpkeepTab>
				label={t('诊断')}
				shown={tab}
				onShow={setTab}
				end={<Hint key={tab} text={about[tab]} />}
				tabs={[
					{ id: 'upkeep-files', label: t('文件检查'), icon: FileSearch },
					{ id: 'upkeep-storage', label: t('存储占用'), icon: HardDrive },
					{ id: 'upkeep-errors', label: t('出错记录'), icon: Bug },
				]}
			/>
			<SettingsCard id={tab} key={tab}>
				{tab === 'upkeep-files' && <FilesCheckSettings onClose={onClose} />}
				{tab === 'upkeep-storage' && <StorageSettings />}
				{tab === 'upkeep-errors' && <ErrorsSettings />}
			</SettingsCard>
		</div>
	);
}
