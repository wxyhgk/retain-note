import { useContext, type KeyboardEvent } from 'react';
import { Ellipsis, MessageSquare, MessagesSquare, RotateCcw, Sparkles, Square, TextQuote } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem, Delegation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { AgentLogo } from '../logos/AgentLogo';
import { ItemsContext, Markdown, relativeTo, useItems, useTeam } from './item-base';
import { lasted } from './tool-words';
import { spentDetail, spentWords, statusOf, stepShown, TaskCoordination, TroubleSaid, useNow } from './TeamCard';
import { ActivityGlyph } from './activity/activity-glyph';
import { byAuthor, delegationTrouble, firstTryOf, isActive, isWaiting, latestTries, type TeamTrouble } from './team';
import { MAIN_TAB } from './turn-layout';

/**
 * 同时问几个 AI, in the turn it was asked in (the author's call, 2026-12-03: not a card at the turn's end, read only in
 * 并排比较): tabs over the answer, the main AI's first and chosen, then each AI asked too, a dot saying how it is (done,
 * writing, failed, waiting); the chosen one's answer under them as an answer is (another's chosen, the main AI's is not
 * drawn meanwhile: turn-layout.ts), with what it said, how long it took and what it used, 接着和它聊 (its own
 * conversation, where it has what it said and was asked) and 让 <主 AI> 汇总. One that failed says what went wrong
 * (重试, 去设置, 原话). 并排 at the right, wide only (AI 问答 in the middle: columns; the narrow panel has the tabs). ⋯: 再问一次,
 * its answer quoted in the input, its conversation, 停下它. Old conversations' (a 「也问了 N 个 AI」 card then) are drawn so
 * too: what is kept is the same.
 */

type Tab = { key: string; agentId: string; name: string; model: string; record: Delegation | null; state: TabState };
type TabState = 'done' | 'writing' | 'failed' | 'waiting' | 'stopped';

const STATE_WORDS: Record<TabState, string> = { done: t('答完了'), writing: t('还在写'), failed: t('没答出来'), waiting: t('等你处理'), stopped: t('已停') };

function tabStateOf(record: Delegation, trouble: TeamTrouble | null): TabState {
	if (trouble) return 'failed';
	if (isWaiting(record)) return 'waiting';
	if (isActive(record)) return 'writing';
	return record.status === 'completed' ? 'done' : 'stopped';
}

/** The turn's tabs: the main AI's, then the AIs asked too (the latest try of each, by its first try's id: kept as it is tried again). */
export function useAlsoTabs(turn: string): { tabs: Tab[]; asked: Extract<ConversationItem, { kind: 'user' }> | null; mainLive: boolean; mainName: string } {
	const { delegations, conversation } = useItems();
	const items = useContext(ItemsContext)?.items ?? [];
	const all = delegations.filter((record) => record.parentItemId === turn && byAuthor(record));
	const asked = (items.find((item) => item.id === turn && item.kind === 'user') ?? null) as Extract<ConversationItem, { kind: 'user' }> | null;
	const latest = items.findLast((item) => item.kind === 'user' && !item.steer);
	const mainLive = Boolean(asked && latest?.id === turn && (conversation?.state === 'running' || conversation?.state === 'starting'));
	const mainAgent = asked?.turn?.agent ?? conversation?.agent ?? { id: 'ai', name: 'AI' };
	const tabs: Tab[] = [
		{ key: MAIN_TAB, agentId: mainAgent.id, name: mainAgent.name, model: asked?.turn?.model?.name ?? '', record: null, state: mainLive ? 'writing' : 'done' },
		...latestTries(all).map(({ record }) => {
			const name = record.agentName || record.agentId;
			return { key: firstTryOf(record, all), agentId: record.agentId, name: record.followUpOf ? t('{name}（追问）', { name }) : record.reviewOf ? t('{name}（复核）', { name }) : name, model: record.modelName ?? '', record, state: tabStateOf(record, delegationTrouble(record)) };
		}),
	];
	return { tabs, asked, mainLive, mainName: mainAgent.name };
}

export function AlsoTabs({ turn, tab, onTab }: { turn: string; tab: string; onTab: (turn: string, tab: string) => void }) {
	const { actions } = useItems();
	const { tabs, mainName } = useAlsoTabs(turn);
	const chosen = tabs.find((each) => each.key === tab) ?? tabs[0]!;
	const others = tabs.slice(1);
	const said = others.some((each) => each.state === 'done');
	// ← → between the tabs (a tablist's keys).
	const keys = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
		event.preventDefault();
		const at = tabs.indexOf(chosen) + (event.key === 'ArrowRight' ? 1 : -1);
		const next = tabs[(at + tabs.length) % tabs.length]!;
		onTab(turn, next.key);
		requestAnimationFrame(() => event.currentTarget.querySelector<HTMLElement>(`[data-tab="${CSS.escape(next.key)}"]`)?.focus());
	};
	return (
		<div className="ai-also-turn" data-turn={turn} data-tab={chosen.key}>
			<div className="ai-also-bar">
				<div className="ai-also-tabs" role="tablist" aria-label={t('同时问的几个 AI')} onKeyDown={keys}>
					{tabs.map((each) => {
						const who = each.model ? `${each.name} · ${each.model}` : each.name;
						const on = each === chosen;
						return (
							<button key={each.key} type="button" role="tab" data-tab={each.key} data-state={each.state} aria-selected={on} tabIndex={on ? 0 : -1} className={cn('ai-also-tab', on && 'is-on')} title={`${who}${each.key === MAIN_TAB ? t('（这个对话的 AI）') : ''} · ${STATE_WORDS[each.state]}`} onClick={() => onTab(turn, each.key)}>
								<span className="ai-also-dot" data-state={each.state} aria-hidden />
								<AgentLogo id={each.agentId} name={each.name} className="ai-also-tab-logo" />
								<span className="ai-also-tab-name">{each.name}</span>
								{each.state !== 'done' && <span className="ai-also-tab-state">{STATE_WORDS[each.state]}</span>}
							</button>
						);
					})}
				</div>
				{/* Side by side: wide only (the narrow panel's room is for one at a time: these tabs). */}
				<button type="button" className="ai-also-side" disabled={!said} title={t('几个 AI 的回答并排放')} onClick={() => actions.compareTeam(turn)}>
					<MessagesSquare aria-hidden />
					<span>{t('并排')}</span>
				</button>
				<AlsoMenu turn={turn} chosen={chosen} />
			</div>
			{chosen.record && <AlsoAnswer turn={turn} record={chosen.record} mainName={mainName} said={said} />}
			{!chosen.record && others[0]?.record && <TaskCoordination record={others[0].record} summaryOnly />}
		</div>
	);
}

/** ⋯: 再问一次 (the same words to the same AIs, a turn of its own); the chosen AI's answer quoted, its conversation, 停下它. */
function AlsoMenu({ turn, chosen }: { turn: string; chosen: Tab }) {
	const { actions } = useItems();
	const record = chosen.record;
	const who = chosen.model ? `${chosen.name} · ${chosen.model}` : chosen.name;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" className="ai-also-more" title={t('更多')} aria-label={t('同时问的更多操作')}>
					<Ellipsis aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="ai-menu w-56">
				<DropdownMenuItem className="ai-menu-item" onSelect={() => actions.askAgain(turn)}>
					<RotateCcw aria-hidden />
					{t('再问一次')}
				</DropdownMenuItem>
				{record && (
					<>
						<DropdownMenuSeparator />
						{record.result?.trim() && (
							<DropdownMenuItem className="ai-menu-item" onSelect={() => actions.goOnWith(who, record.result!)}>
								<TextQuote aria-hidden />
								{t('引用 {name} 的回答到输入框', { name: chosen.name })}
							</DropdownMenuItem>
						)}
						{record.childConversationId && (
							<DropdownMenuItem className="ai-menu-item" onSelect={() => actions.openConversation(record.childConversationId!)}>
								<MessageSquare aria-hidden />
								{t('打开 {name} 的对话', { name: chosen.name })}
							</DropdownMenuItem>
						)}
						{isActive(record) && (
							<DropdownMenuItem className="ai-menu-item" onSelect={() => void actions.stopDelegation(record.id)}>
								<Square aria-hidden />
								{t('停下 {name}', { name: chosen.name })}
							</DropdownMenuItem>
						)}
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** An AI asked too, its tab chosen: what it answered (as an answer is drawn), or how it is going, or what went wrong. */
function AlsoAnswer({ turn, record, mainName, said }: { turn: string; record: Delegation; mainName: string; said: boolean }) {
	const { actions, conversation } = useItems();
	const { steps, retrying } = useTeam();
	const now = useNow(isActive(record));
	const trouble = retrying.includes(record.id) ? null : delegationTrouble(record);
	const status = statusOf(record, retrying.includes(record.id));
	const started = record.startedAt ? Date.parse(record.startedAt) : null;
	const ended = record.endedAt ? Date.parse(record.endedAt) : null;
	const took = started ? (ended ?? now) - started : null;
	const facts = [record.modelName ?? '', took !== null ? lasted(took) : '', spentWords([record])].filter(Boolean).join(' · ');
	const doing = steps[record.id];
	const stepNow = doing?.step ? stepShown(doing.step, (path) => relativeTo(conversation, path)) : null;
	const child = record.childConversationId;
	const text = record.result?.trim() ?? '';
	return (
		<div className="ai-also-answer" role="tabpanel" data-delegation={record.id} data-status={record.status} data-trouble={trouble?.kind} data-file-of={child ?? undefined}>
			{record.followUpOf && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{record.task}</p>}
			{text ? (
				<Markdown className="ai-also-text ai-answer-body" text={text} blocks />
			) : trouble ? (
				<TroubleSaid record={record} trouble={trouble} retrying={retrying.includes(record.id)} />
			) : isWaiting(record) ? (
				<p className="ai-also-waiting">
					{t('它在等你处理')}
					{child && (
						<button type="button" className="ai-team-attention" onClick={() => actions.openConversation(child)}>
							{t('去看看')}
						</button>
					)}
				</p>
			) : isActive(record) ? (
				<p className="ai-also-writing">
					{stepNow ? (
						<>
							{stepNow.glyph ? <span className="ai-step-glyph"><ActivityGlyph kind={stepNow.glyph} /></span> : <stepNow.icon aria-hidden />}
							<span className="ai-also-step">{stepNow.words}</span>
						</>
					) : (
						<span className="ai-also-step">{status === 'starting' ? t('它的程序在启动…') : t('还在写…')}</span>
					)}
				</p>
			) : (
				<p className="ai-also-none">
					{record.status === 'cancelled' ? t('停下了，没有回答') : t('没有说什么')}
					<button type="button" className="ai-team-retry" onClick={() => void actions.retryDelegation(record.id)}>
						<RotateCcw aria-hidden />
						{t('重试')}
					</button>
				</p>
			)}
			<TaskCoordination record={record} />
			<div className="ai-also-foot">
				{child && (
					<button type="button" className="ai-also-act ai-also-go-on" title={t('到它自己的对话里接着聊：它记得这个问题和它的回答')} onClick={() => actions.openConversation(child)}>
						<MessageSquare aria-hidden />
						{t('接着和它聊')}
					</button>
				)}
				{said && (
					<button type="button" className="ai-also-act ai-also-sum" title={t('把几个 AI 的结论交给 {name}，让它说哪里一致、哪里不同、哪个更可信', { name: mainName })} onClick={() => actions.summarizeTeam(turn)}>
						<Sparkles aria-hidden />
						{t('让 {name} 汇总', { name: mainName })}
					</button>
				)}
				{facts && (
					<span className="ai-also-facts" title={spentDetail([record])}>
						{facts}
					</span>
				)}
			</div>
		</div>
	);
}

/** Under the main AI's answer while its tab is chosen: 让 <主 AI> 汇总, once one asked too has answered. */
export function AlsoFoot({ turn }: { turn: string }) {
	const { actions } = useItems();
	const { tabs, mainName } = useAlsoTabs(turn);
	if (!tabs.slice(1).some((each) => each.state === 'done')) return null;
	return (
		<div className="ai-also-foot is-main" data-turn={turn}>
			<button type="button" className="ai-also-act ai-also-sum" title={t('把几个 AI 的结论交给 {name}，让它说哪里一致、哪里不同、哪个更可信', { name: mainName })} onClick={() => actions.summarizeTeam(turn)}>
				<Sparkles aria-hidden />
				{t('让 {name} 汇总', { name: mainName })}
			</button>
		</div>
	);
}
