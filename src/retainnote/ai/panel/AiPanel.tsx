import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

import { Ellipsis, History, ListChecks, Maximize2, NotebookPen, PanelRight, PictureInPicture2, Settings2, SquarePen, UsersRound, X, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { useStore, type Store } from '../../common/store';
import { assistant, loadAssistant } from '../../common/assistant';
import { channelName } from '../../common/inbox';
import { openSettings } from '../../shell/dialogs/ask';
import { ItemsContext, PanelContext } from './Items';
import { TeamContext } from './item-base';
import { CitePeek } from './CitePeek';
import { Composer } from './Composer';
import { Transcript } from './Transcript';
import { PagePeek } from './PagePeek';
import { FilePeek } from './FilePeek';
import { FileView } from './FileView';
import { typeToInput } from './type-to-input';
import { moveAnswer, pointedAnswer } from './answer-fold-state';
import { FoldMenu } from './AnswerFold';
import type { FoldLevel } from '@blog/answer-text/fold.ts';
import { waitingAsk, type PanelActions, type PanelState } from './panel-state';
import { AgentLogo } from '../logos/AgentLogo';
import { layoutItems } from '../../common/layout-menu';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { SlotItems, SlotOne, useSlotsVersion, type UiAttrs } from '../../slots/Slot';
import { ColumnGrips } from './ColumnGrips';
import './workbench-chat.css';

/**
 * The 助手's (common/assistant.ts) title: 助手, and each place it is spoken to from (QQ; Telegram once set up),
 * connected or not, quietly; one not connected opens its settings.
 */
function AssistantTitle({ inBar = false }: { inBar?: boolean }) {
	const { channels } = useStore(assistant);
	// Shown: whether each is connected read anew.
	useEffect(() => void loadAssistant(), []);
	return (
		<>
			{/* In the window's bar the name is not written (the author asked for no title text there);
			    the channels it is spoken to from still show. */}
			{!inBar && (
				<span className="ai-title" title={t('助手')}>
					{t('助手')}
				</span>
			)}
			<span className="ai-assistant-channels">
				{channels.map((channel) => {
					const name = channelName(channel.name);
					const text = channel.ready ? t('{name} 已连接', { name }) : t('{name} 未连接', { name });
					return channel.ready ? (
						<span key={channel.name} className="ai-assistant-channel" data-channel={channel.name} data-ready="" title={t('在 {name} 上说的话也到这里，回答发回 {name}', { name })}>
							{text}
						</span>
					) : (
						<button key={channel.name} type="button" className="ai-assistant-channel" data-channel={channel.name} title={t('去设置')} onClick={() => openSettings('reach')}>
							{text}
						</button>
					);
				})}
			</span>
		</>
	);
}

/** Keep the full-page bar free of the conversation title. Both bars show who is working and when they need a reply. */
function Title({ state, inBar = false }: { state: PanelState; inBar?: boolean }) {
	const { conversation: assistantChat } = useStore(assistant);
	if (state.conversation && state.conversation.id === assistantChat) return <AssistantTitle inBar={inBar} />;
	const { conversation, agents } = state;
	const title = conversation?.title || (state.opening ? '' : t('新对话'));
	const agent = conversation?.agent ?? agents.find((entry) => entry.id === state.agent);
	const group = conversation?.groupChat;
	const waiting = waitingAsk(conversation, state.items);
	const who = group
		? group.roomState === 'running'
			? t('群聊 · 第 {round} 轮 · {agent} 发言', { round: group.round, agent: agents.find((entry) => entry.id === group.currentAgentId)?.name ?? '' })
			: t('群聊 · {count} 个 AI', { count: group.members.length })
		: agent?.name ?? 'AI';
	const status = waiting ? (waiting.kind === 'permission' ? t('等你批准') : t('等你回答'))
		: conversation?.state === 'failed' ? t('失败')
		: conversation?.state === 'starting' ? t('正在启动')
		: conversation?.state === 'running' && !group ? t('正在做') : '';
	const source = [who, !group && conversation?.service].filter(Boolean).join(' · ');
	return (
		<span className="ai-session-heading" title={[title, source, status].filter(Boolean).join('\n')}>
			<span className="ai-session-mark" aria-hidden>
				{group || !agent ? <UsersRound /> : <AgentLogo id={agent.id} name={agent.name} />}
			</span>
			<span className="ai-head-names">
				{!inBar && <span className="ai-title" title={title}>{title}</span>}
				<span className="ai-session-info">
					{!group && <span className="ai-session-agent">{who}</span>}
					<span className="ai-where">{group ? who : inBar ? '' : conversation?.service}</span>
					{status && <span className="ai-session-status" data-state={waiting ? 'waiting' : conversation?.state} role="status">{status}</span>}
				</span>
			</span>
		</span>
	);
}

/** How full its context is getting near: past this, it is said, with /compact (where it has it) to make room. */
const NEARLY_FULL = 0.8;
/** Past this, the ring amber (HeaderContextUsage.tsx's tones: muted, then amber, then red). */
const FILLING = 0.6;

/**
 * How much of its context is used, as a ring and a percentage in the panel's bar; the numbers (and what it cost) said
 * as the pointer rests on it. Nearly full, the ring red and, clicked, /compact in the input.
 */
// From OpenChamber: packages/ui/src/components/layout/HeaderContextUsage.tsx (adapted: the RetainNote's usage, /compact).
function Usage({ used, canCompact, onCompact, ...attrs }: UiAttrs & { used: NonNullable<Conversation['usage']>; canCompact: boolean; onCompact(): void }) {
	const share = Math.min(1, used.used / used.size);
	const full = share >= NEARLY_FULL;
	const size = (tokens: number) => (tokens >= 1_000_000 ? `${+(tokens / 1_000_000).toFixed(1)}M` : `${Math.round(tokens / 1000)}k`);
	const detail = [
		t('上下文用了 {used} / {size}（{share}%）', { used: size(used.used), size: size(used.size), share: Math.round(share * 100) }),
		used.cost ? t('这次对话花了 ${amount}', { amount: used.cost.amount.toFixed(2) }) : '',
		full ? (canCompact ? t('快满了：点一下用 /compact 压缩') : t('快满了：可以新开一个对话')) : '',
	].filter(Boolean).join('\n');
	const ring = 2 * Math.PI * 6;
	return (
		<button {...attrs} type="button" className={cn('ai-usage-ring', full && 'is-full')} data-tone={full ? 'critical' : share >= FILLING ? 'warn' : 'safe'} title={detail} aria-label={detail} onClick={() => full && canCompact && onCompact()}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
				<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
				<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={`${share * ring} ${ring}`} transform="rotate(-90 8 8)" strokeLinecap="round" />
			</svg>
			<span>{Math.round(share * 100)}%</span>
		</button>
	);
}

/**
 * The bar's actions, as OpenChamber's header has them (layout/Header.tsx: quiet 24px icons at its end): how full the
 * context is, where it is shown, its conversations, a new one; the rest under ···. Whole in the middle (`whole`):
 * where it is shown under ··· (显示方式 ›), the bar being the window's.
 */
// From OpenChamber: packages/ui/src/components/layout/Header.tsx, HeaderSessionActionsMenuItems.tsx (adapted: the
// RetainNote's actions and menu, in slots).
function Actions({ state, actions, whole = false }: { state: PanelState; actions: PanelActions; whole?: boolean }) {
	const [groupMembers, setGroupMembers] = useState<string[]>([]);
	const button = (attrs: UiAttrs, label: string, Icon: LucideIcon, onClick: (event: MouseEvent<HTMLButtonElement>) => void, hint = label) => (
		<button {...attrs} type="button" title={hint} aria-label={label} onClick={onClick}>
			<Icon aria-hidden />
		</button>
	);
	const said = state.items.some((item) => item.kind === 'user');
	const used = state.conversation?.usage;
	const canCompact = Boolean(state.conversation?.commands.some((entry) => entry.name === 'compact'));
	return (
		// A slot (slots/Slot.tsx): the panel's buttons by their ids, what plugins and 改装 put beside them, hid or replaced.
		<div className="pane-actions" data-slot="ai.panel.header">
			<SlotItems
				name="ai.panel.header"
				props={{ conversation: state.conversation?.id ?? null, title: state.conversation?.title ?? '' }}
				builtins={[
					...(used && used.size > 0 ? [{ id: 'ai.header.usage', order: 10, render: (attrs: UiAttrs) => <Usage {...attrs} used={used} canCompact={canCompact} onCompact={() => actions.ask('/compact')} /> }] : []),
					...(actions.split ? [
						{ id: 'ai.header.expand', order: 20, render: (attrs: UiAttrs) => button(attrs, t('在主栏打开'), Maximize2, () => actions.split?.expand()) },
						{ id: 'ai.header.close', order: 60, render: (attrs: UiAttrs) => button(attrs, t('关闭分屏'), X, () => actions.split?.close()) },
					] : !whole ? [{ id: 'ai.header.layout', order: 20, render: (attrs: UiAttrs) => button(attrs, t('显示方式'), state.full ? Maximize2 : state.floating ? PictureInPicture2 : PanelRight, (event) => actions.layout(event.currentTarget), t('显示方式：侧栏、悬浮、全屏')) }] : []),
					{ id: 'ai.header.history', order: 30, render: (attrs: UiAttrs) => button(attrs, t('对话记录'), History, (event) => actions.history(event.currentTarget)) },
					{ id: 'ai.header.new', order: 40, render: (attrs: UiAttrs) => button(attrs, t('新对话'), SquarePen, actions.newConversation) },
					{ id: 'ai.header.more', order: 50, render: (attrs: UiAttrs) => (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button {...attrs} type="button" title={t('更多')} aria-label={t('更多')}>
						<Ellipsis aria-hidden />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="ai-toolbar-menu min-w-44" data-slot="ai.panel.menu">
					{/* A slot (slots/Slot.tsx): its entries by their ids, what plugins and 改装 put in, hid or replaced. */}
					<SlotItems
						name="ai.panel.menu"
						variant="menu"
						props={{ conversation: state.conversation?.id ?? null }}
						builtins={[
							{
								id: 'ai.menu.group-chat',
								render: (attrs) => (
									<>
										<DropdownMenuSub>
											<DropdownMenuSubTrigger {...attrs}>
												<UsersRound aria-hidden />
												{t('新建群聊')}
											</DropdownMenuSubTrigger>
											<DropdownMenuSubContent className="ai-toolbar-menu min-w-52">
												<DropdownMenuLabel>{t('依次发言，最多 4 个 AI')}</DropdownMenuLabel>
												{state.agents.map((agent) => {
													const checked = groupMembers.includes(agent.id);
													return <DropdownMenuCheckboxItem key={agent.id} checked={checked} disabled={!checked && groupMembers.length >= 4} onSelect={(event) => event.preventDefault()} onCheckedChange={() => setGroupMembers((current) => checked ? current.filter((id) => id !== agent.id) : [...current, agent.id])}>{agent.name}</DropdownMenuCheckboxItem>;
												})}
												<DropdownMenuSeparator />
												<DropdownMenuItem disabled={groupMembers.length < 2} onSelect={() => { actions.newGroupChat(groupMembers); setGroupMembers([]); }}>
													<UsersRound aria-hidden />
													{t('开始群聊（{count} 个）', { count: groupMembers.length })}
												</DropdownMenuItem>
											</DropdownMenuSubContent>
										</DropdownMenuSub>
										<DropdownMenuSeparator />
									</>
								),
							},
							...(said
								? [
										{
											id: 'ai.menu.organize',
											order: 20,
											render: (attrs: UiAttrs) => (
												<DropdownMenuItem {...attrs} onSelect={actions.organize} title={t('AI 把这段对话写成一篇笔记')}>
													<NotebookPen aria-hidden />
													{t('整理成笔记')}
												</DropdownMenuItem>
											),
										},
										{
											id: 'ai.menu.digest',
											order: 30,
											render: (attrs: UiAttrs) => (
												<DropdownMenuItem {...attrs} onSelect={actions.digest} title={t('便宜的模型把结论、数字、命令理成几行，放在对话顶上')}>
													<ListChecks aria-hidden />
													{t('整理要点')}
												</DropdownMenuItem>
											),
										},
									]
								: []),
							// The level a new answer is read at (回答折叠, AnswerFold.tsx).
							{ id: 'ai.menu.fold', order: 40, render: (attrs: UiAttrs) => <FoldMenu {...attrs} /> },
							...(whole
								? [
										{
											id: 'ai.menu.layout',
											order: 50,
											render: (attrs: UiAttrs) => (
												<DropdownMenuSub>
													<DropdownMenuSubTrigger {...attrs}>
														<Maximize2 aria-hidden />
														{t('显示方式')}
													</DropdownMenuSubTrigger>
													<DropdownMenuSubContent className="ai-toolbar-menu min-w-36">
														{layoutItems('full', actions.place).map((item, at) =>
															item === 'separator' ? (
																<DropdownMenuSeparator key={at} />
															) : (
																<DropdownMenuItem key={item.label} onSelect={item.action}>
																	{item.icon && typeof item.icon !== 'string' && <item.icon aria-hidden />}
																	{item.label}
																	{item.hint && <span className="ml-auto text-muted-foreground">{item.hint}</span>}
																</DropdownMenuItem>
															),
														)}
													</DropdownMenuSubContent>
												</DropdownMenuSub>
											),
										},
									]
								: []),
							{
								id: 'ai.menu.settings',
								order: 60,
								render: (attrs: UiAttrs) => (
									<DropdownMenuItem {...attrs} onSelect={() => actions.openModels()} title={t('设置 › AI')}>
										<Settings2 aria-hidden />
										{t('设置 › AI')}
									</DropdownMenuItem>
								),
							},
						]}
					/>
				</DropdownMenuContent>
			</DropdownMenu>
					) },
				]}
			/>
		</div>
	);
}

/** The conversation's title in its slot (`ai.header.title`): drawn as it is unless a plugin or 改装 hid or replaced it. */
function SlottedTitle({ state, inBar = false }: { state: PanelState; inBar?: boolean }) {
	return (
		<SlotOne
			slot="ai.panel.header"
			id="ai.header.title"
			props={{ conversation: state.conversation?.id ?? null, title: state.conversation?.title ?? '' }}
			render={(attrs) => (
				<span {...attrs} className="retainnote-slot-contents">
					<Title state={state} inBar={inBar} />
				</span>
			)}
			wrap={(drawn) => <span className="ai-title ai-mod-title">{drawn}</span>}
		/>
	);
}

/** The panel's bar: its title (and the 要点's chip once it is scrolled past: `digest`, where it goes), then what it does. */
function Toolbar({ state, actions, digest }: { state: PanelState; actions: PanelActions; digest: (node: HTMLElement | null) => void }) {
	return (
		<header className="pane-toolbar ai-toolbar">
			<SlottedTitle state={state} />
			<span ref={digest} className="ai-digest-host" />
			<Actions state={state} actions={actions} />
		</header>
	);
}

/**
 * Whole in the middle (AI 问答): the places in the window's bar for the panel's title and actions (shell/TopBar.tsx),
 * so that there is one bar, not the window's and the panel's under it, both half empty. None (its own window): null.
 */
function windowBar(pane: HTMLElement): { title: HTMLElement; actions: HTMLElement } | null {
	const title = pane.ownerDocument.getElementById('chat-bar-title');
	const actions = pane.ownerDocument.getElementById('chat-bar-actions');
	return title && actions ? { title, actions } : null;
}

/**
 * The AI panel (the right column's AI tab, or whole in the middle: AI 问答): a coding agent (Claude Code, Codex, pi)
 * that does what it is asked by itself, reading, running commands and changing files in the article's folder, shown as
 * it goes; its work (thinking, tools, the plan) one row a stretch, its detail in a dialog. Under the input: which AI,
 * and its options (who decides, model, effort).
 */
export function AiPanel({ store, actions, pane }: { store: Store<PanelState>; actions: PanelActions; pane: HTMLElement }) {
	const state = useStore(store);
	// What plugins and 改装 changed (words, slots): everything that reads the panel's context drawn again with them.
	const slots = useSlotsVersion();
	const context = useMemo(() => ({ conversation: state.conversation, items: state.items, actions }), [state.conversation, state.items, slots]);
	const panel = useMemo(() => ({ conversation: state.conversation, actions, delegations: state.delegations }), [state.conversation, state.delegations, slots]);
	// What the 子 AI are doing, apart (it changes as they work: only their card drawn again).
	const team = useMemo(() => ({ steps: state.delegationSteps, retrying: state.retrying, agents: state.agents, agentModels: state.agentModels }), [state.delegationSteps, state.retrying, state.agents, state.agentModels]);
	// The panel's keys, from wherever in it (the input's own first): ⌘/ the model picker, ⌥⌘↑↓ the starred models in
	// turn, Esc stops it while it works, ⌥1–⌥5 how folded the answer pointed at is read. Menus and dialogs are put outside it (portals): their keys are theirs.
	useEffect(() => {
		const keyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing) return;
			const command = event.metaKey || event.ctrlKey;
			if (command && !event.altKey && !event.shiftKey && event.key === '/') actions.pick();
			else if (command && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) actions.cycleFavorite(event.key === 'ArrowDown' ? 1 : -1);
			else if (event.key === 'Escape' && !command && store.get().conversation?.state === 'running') actions.sendOrStop();
			// ⌥1–⌥5: the level the answer pointed at (or last, else the latest) is read at (回答折叠; by the key's place,
			// whatever ⌥ makes of it: ¡ ™ £…).
			else if (event.altKey && !command && !event.shiftKey && /^Digit[1-5]$/u.test(event.code)) {
				const answers = [...pane.querySelectorAll<HTMLElement>('.ai-answer[data-item]')].filter((each) => each.querySelector('.ai-fold-pick'));
				const pointed = pointedAnswer();
				const id = pointed && answers.some((each) => each.dataset.item === pointed) ? pointed : answers.at(-1)?.dataset.item;
				if (id) moveAnswer(id, Number(event.code.slice(5)) as FoldLevel);
			}
			else return;
			event.preventDefault();
		};
		pane.addEventListener('keydown', keyDown);
		return () => pane.removeEventListener('keydown', keyDown);
	}, [pane]);
	// Typed or pasted with nothing to take it, the panel looked at last: into the input (type-to-input.ts).
	useEffect(() => typeToInput(pane, (text, pasted) => actions.typeAtEnd(text, pasted)), [pane]);
	const bar = state.full ? windowBar(pane) : null;
	// Where the 要点's chip goes by the title (Transcript.tsx puts it there, scrolled past the 要点).
	const [digestHost, setDigestHost] = useState<HTMLElement | null>(null);
	return (
		<ItemsContext value={context}>
			<PanelContext value={panel}>
			<TeamContext value={team}>
				<PagePeek root={pane} pages={actions.articles} open={actions.openArticle} />
				<CitePeek open={actions.openLines} />
				{/* A file the conversation names, the pointer resting on it: a card of it (FilePeek.tsx). */}
				<FilePeek pane={pane} store={store} />
				{bar ? (
					<>
						{createPortal(
							<>
								<SlottedTitle state={state} inBar />
								<span ref={setDigestHost} className="ai-digest-host" />
							</>,
							bar.title,
						)}
						{createPortal(<Actions state={state} actions={actions} whole />, bar.actions)}
					</>
				) : (
					<Toolbar state={state} actions={actions} digest={setDigestHost} />
				)}
				<Transcript state={state} actions={actions} digestHost={digestHost} />
				<Composer state={state} actions={actions} />
				{/* AI 问答: the column's edges, dragged wider or narrower (ColumnGrips.tsx). */}
				{state.full && <ColumnGrips pane={pane} />}
				{/* A file the conversation names, clicked: over it, or beside it where there is room (FileView.tsx). */}
				<FileView pane={pane} store={store} />
			</TeamContext>
			</PanelContext>
		</ItemsContext>
	);
}
