import { useContext, useEffect, useState } from 'react';

import { Columns3, CornerDownLeft, MessageSquare, RotateCcw, Sparkles, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Delegation } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { AgentLogo } from '../logos/AgentLogo';
import { ItemsContext, Markdown, useItems, useTeam } from './item-base';
import { lasted } from './tool-words';
import { costText, shortTokens } from './turn-words';
import { delegationTokens, OutputFolder, TaskCoordination, TroubleMark, TroubleSaid } from './TeamCard';
import { delegationTrouble, latestTries } from './team';
import { mainAnswer, otherReviewer, reviewBatch, type ReviewBatch } from '../team-review';

/**
 * 并排比较: what the AIs of a turn answered, side by side: the main AI's answer first when the author asked them all
 * (同时问几个 AI), then each 子 AI's last words. Whole in the middle (AI 问答) in columns; in the narrow panel (or any
 * narrow box: a container query), one at a time by tabs. Over the conversation, the input left free; 让主 AI 汇总
 * from here too.
 */

type Column = { key: string; agentId: string; name: string; model: string; status: Delegation['status'] | 'main'; text: string; error: string; facts: string; took: number | null; child: string | null; record: Delegation | null };

export { mainAnswer };

/** What the 子 AI of a turn said in the end, ready to be compared (those that said something). */
export function compared(records: Delegation[]): Delegation[] {
	return records.filter((record) => record.status === 'completed' && record.result?.trim());
}

function columnOf(record: Delegation): Column {
	const started = record.startedAt ? Date.parse(record.startedAt) : null;
	const ended = record.endedAt ? Date.parse(record.endedAt) : null;
	const tokens = delegationTokens(record);
	return {
		key: record.id,
		agentId: record.agentId,
		name: record.followUpOf ? t('{name}（追问）', { name: record.agentName || record.agentId }) : record.reviewOf ? t('{name}（复核）', { name: record.agentName || record.agentId }) : record.agentName || record.agentId,
		model: record.modelName ?? '',
		status: record.status,
		text: record.result?.trim() ?? '',
		error: record.error?.trim() ?? '',
		facts: [tokens ? t('{tokens} tokens', { tokens: shortTokens(tokens) }) : '', record.usage?.cost ? costText(record.usage.cost) : ''].filter(Boolean).join(' · '),
		took: started && ended ? ended - started : null,
		child: record.childConversationId,
		record,
	};
}

function ReviewPicker({ turn, batch }: { turn: string; batch: ReviewBatch }) {
	const { agents, agentModels, retrying } = useTeam();
	const { actions, conversation } = useItems();
	const [selected, select] = useState('');
	const [asking, setAsking] = useState(false);
	const choices = agents.flatMap((agent) => {
		const option = agent.id === conversation?.agent.id ? conversation.configOptions.find((item) => item.category === 'model' && item.type === 'select') : null;
		const models = option?.options?.flatMap((item) => 'options' in item ? item.options : [item]) ?? agentModels[agent.id] ?? [];
		const available = models.length ? models : [{ value: '', name: t('默认模型') }];
		return available.filter((model) => otherReviewer(batch, agent.id, model.value)).map((model) => ({
			key: JSON.stringify([agent.id, model.value]), label: `${agent.name} · ${model.name}`,
			choice: { agent: agent.id, ...(model.value ? { model: model.value, modelName: model.name } : {}) },
		}));
	});
	const picked = choices.find((entry) => entry.key === selected);
	if (!choices.length) return null;
	return (
		<div className="ai-compare-review">
			<select aria-label={t('选择复核模型')} value={picked ? selected : ''} disabled={asking} onChange={(event) => select(event.target.value)}>
				<option value="">{t('选择复核模型')}</option>
				{choices.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
			</select>
			<button type="button" disabled={!picked || asking || !!retrying.length} title={t('将原问题和各方结论交给所选模型，只读复核')} onClick={() => {
				if (!picked) return;
				setAsking(true);
				void actions.reviewTeam(turn, picked.choice).finally(() => setAsking(false));
			}}>{t('交叉复核')}</button>
		</div>
	);
}

export function TeamCompare({ turn }: { turn: string }) {
	const { delegations, actions, conversation } = useItems();
	const { retrying } = useTeam();
	const items = useContext(ItemsContext)?.items ?? [];
	const [tab, setTab] = useState(0);
	// The latest try of each (one tried again stands for the one before).
	const records = latestTries(delegations.filter((record) => record.parentItemId === turn)).map((entry) => entry.record);
	const asked = items.find((item) => item.id === turn);
	const main = records.some((record) => record.origin === 'author' && !record.reviewOf) ? mainAnswer(items, turn) : '';
	const batch = conversation && !conversation.groupChat && conversation.state !== 'running' && conversation.state !== 'starting' ? reviewBatch(items, turn, delegations, conversation.agent) : null;
	const columns: Column[] = [
		...(main && conversation
			? [{ key: 'main', agentId: conversation.agent.id, name: conversation.agent.name, model: asked?.kind === 'user' ? (asked.turn?.model?.name ?? '') : '', status: 'main' as const, text: main, error: '', facts: '', took: null, child: null, record: null }]
			: []),
		...records.map(columnOf),
	];
	const shown = Math.min(tab, columns.length - 1);
	// Esc shuts it (before the panel's own Esc, which stops the AI at work).
	useEffect(() => {
		const key = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
			event.preventDefault();
			event.stopPropagation();
			actions.closeCompare();
		};
		window.addEventListener('keydown', key, true);
		return () => window.removeEventListener('keydown', key, true);
	}, [actions]);
	return (
		<div className="ai-compare" role="dialog" aria-label={t('并排比较')}>
			<div className="ai-compare-bar">
				<Columns3 className="ai-compare-icon" aria-hidden />
				<span className="ai-compare-title">{t('并排比较')}</span>
				<span className="ai-compare-count">{t('{count} 个 AI', { count: columns.length })}</span>
				<button type="button" className="ai-compare-again" title={t('同样的问题再问这几个 AI 一次')} onClick={() => actions.askAgain(turn)}>
					<RotateCcw aria-hidden />
					<span className="ai-compare-words">{t('再问一次')}</span>
				</button>
				<button type="button" className="ai-compare-summarize" title={t('让主 AI 汇总')} disabled={!compared(records).length} onClick={() => actions.summarizeTeam(turn)}>
					<Sparkles aria-hidden />
					<span className="ai-compare-words">{t('让主 AI 汇总')}</span>
				</button>
				<button type="button" className="ai-compare-close" title={t('关上比较')} aria-label={t('关上比较')} onClick={actions.closeCompare}>
					<X aria-hidden />
				</button>
			</div>
			{asked?.kind === 'user' && (
				<p className="ai-compare-asked" title={asked.text}>
					{asked.text}
				</p>
			)}
			{batch && <ReviewPicker turn={turn} batch={batch} />}
			{/* Narrow: one at a time, by these. */}
			<div className="ai-compare-tabs" role="tablist" aria-label={t('哪个 AI')}>
				{columns.map((column, at) => (
					<button key={column.key} type="button" role="tab" aria-selected={at === shown} className={cn('ai-compare-tab', at === shown && 'is-active')} onClick={() => setTab(at)}>
						<AgentLogo id={column.agentId} name={column.name} />
						<span>{column.status === 'main' ? t('{name}（主 AI）', { name: column.name }) : column.name}</span>
					</button>
				))}
			</div>
			<div className="ai-compare-columns" style={{ ['--columns' as string]: String(columns.length) }}>
				{columns.map((column, at) => {
					const trouble = column.record ? delegationTrouble(column.record) : null;
					const who = column.model ? `${column.name} · ${column.model}` : column.name;
					return (
					<section key={column.key} className={cn('ai-compare-column', at === shown && 'is-active')} data-status={column.status} aria-label={column.name} data-file-of={column.child ?? undefined}>
						<header className="ai-compare-head">
							{trouble ? <TroubleMark trouble={trouble} /> : <AgentLogo id={column.agentId} name={column.name} className="ai-compare-logo" />}
							<span className="ai-compare-name">{who}</span>
							{column.status === 'main' && <span className="ai-compare-main">{t('主 AI')}</span>}
							<span className="ai-compare-facts">{[column.took !== null ? lasted(column.took) : '', column.facts].filter(Boolean).join(' · ')}</span>
							{column.text && (
								<button type="button" className="ai-compare-use" title={t('用这个接着聊：把它的回答引用到输入框，接着在这个对话里聊')} onClick={() => actions.goOnWith(who, column.text)}>
									<CornerDownLeft aria-hidden />
									<span>{t('接着聊')}</span>
								</button>
							)}
							{column.record && <OutputFolder record={column.record} name={column.name} className="ai-compare-open ai-compare-output" />}
							{column.child && (
								<button type="button" className="ai-compare-open" title={t('打开它的对话')} aria-label={t('打开 {name} 的对话', { name: column.name })} onClick={() => actions.openConversation(column.child!)}>
									<MessageSquare aria-hidden />
								</button>
							)}
						</header>
						<div className="ai-compare-body">
							{column.record && <TaskCoordination record={column.record} />}
							{column.text ? <Markdown className="ai-compare-text" text={column.text} /> : trouble && column.record ? <TroubleSaid record={column.record} trouble={trouble} retrying={retrying.includes(column.record.id)} /> : column.error ? <pre className="ai-compare-error">{column.error}</pre> : <p className="ai-compare-none">{column.status === 'running' || column.status === 'queued' || column.status === 'blocked' ? t('还在做…') : t('没有说结论')}</p>}
						</div>
					</section>
					);
				})}
			</div>
		</div>
	);
}
