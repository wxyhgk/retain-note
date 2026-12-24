import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { TurnRecord, TurnUsage } from '@blog/agent-protocol/conversation.ts';
import { Popover, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import { Shimmer } from './Shimmer';
import { ActivityGlyph } from './activity/activity-glyph';
import { PhraseSeat } from '../../ui/PhraseSeat';
import { AgentLogo } from '../logos/AgentLogo';
import type { SwitchLine } from './turn-layout';
import { allTokens, cacheHitPercent, costText, durationParts, durationText, perSecond, promptTokens, shortTokens, turnWorked, wholeTokens, type DurationPart } from './turn-words';

/**
 * What the conversation says of its turns (turn-layout.ts lays them out): over a finished turn's work, how it went and
 * how long it took, folding that work; while one goes on, how long so far, at the end; under the answer that ends one,
 * who answered, how long it took, what it used; a line where the AI or its model changed. After DeepSeek Harness (MIT,
 * Copyright (c) 2026 DeepSeek; THIRD_PARTY_NOTICES.md): packages/client/ui-chat/src/client/chat/TurnProcessNodeView.tsx,
 * RunningStatus.tsx, TurnUsagePanel.tsx; the line, after opencode's timeline-next/separator.tsx (MIT).
 */

/** A time written, its numbers in the code font (of even width, as they tick). */
function Duration({ parts }: { parts: DurationPart[] }) {
	return (
		<>
			{parts.map((part, at) => (
				<span key={at} className={part.numeric ? 'ai-turn-number' : undefined}>
					{part.text}
				</span>
			))}
		</>
	);
}

/** How long a turn took (none when it was begun before it was kept, or is going on). */
const tookOf = (turn: TurnRecord) => (turn.endedAt ? Math.max(1000, turnWorked(turn, turn.endedAt)) : null);

// From OpenChamber: packages/ui/src/components/chat/StatusRow.tsx, message/parts/WorkingPlaceholder.tsx (adapted)
/**
 * At the end, while a turn goes on: OpenChamber's status pill (its AI's logo, what it is doing, 13px and quiet), saying
 * how long so far in whole seconds (a timer of its own, the conversation not drawn again each second). Its place kept
 * when it is over (empty), so nothing under it moves as the turn ends.
 */
export function RunningClock({ since, agent }: { since: number | null; agent?: { id: string; name: string } | undefined }) {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (since === null) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [since]);
	return (
		<div className="ai-running-clock" aria-hidden={since === null || undefined}>
			{since !== null && (
				<span className="ai-status-pill" role="status">
					{agent && <AgentLogo id={agent.id} name={agent.name} className="ai-status-pill-logo" />}
					<span className="ai-running-glyph" aria-hidden="true"><ActivityGlyph kind="default" /></span>
					{/* The time ticking in a seat: the pill does not breathe wider as a digit is added (PhraseSeat.tsx). */}
					<PhraseSeat width="13ch">
						<Shimmer className="ai-running-clock-words" text={t('正在做 · {time}', { time: durationText(Math.max(0, now - since)) })} active />
					</PhraseSeat>
				</span>
			)}
		</div>
	);
}

/** A line where the AI or its model changed from the turn before. */
export function SwitchRow({ line }: { line: SwitchLine }) {
	return (
		<div className="ai-switched" role="separator">
			<span className="ai-switched-words">{t('换成了 {who}', { who: [line.agent, line.model].filter(Boolean).join(' · ') })}</span>
		</div>
	);
}

// From OpenChamber: packages/ui/src/components/chat/message/body/AssistantTurnFooter.tsx (adapted: its facts)
/**
 * Under the answer that ends a turn, first in its row (ai-panel.css), as OpenChamber's footer facts: its AI's logo, who
 * answered (the AI, the model), how long it took, how fast it wrote
 * (only for a turn that did nothing but answer: with steps, the time is theirs too), what it used (opened: how). Where
 * the row is short of room it is what gives way: cut short with …, all of it said on hover (never on lines of its own).
 */
export function AnswerDetails({ turn, previousHit, worked, extra = '', onOpenChange, ...attrs }: { turn: TurnRecord; previousHit?: string; worked: boolean; extra?: string; onOpenChange?(open: boolean): void; 'data-ui-id'?: string }) {
	const took = tookOf(turn);
	const usage = turn.usage;
	const rate = !worked && took && usage?.tokens && usage.output > 0 ? usage.output / (took / 1000) : null;
	const parts = [
		...[turn.agent?.name, turn.model?.name].filter((part): part is string => Boolean(part)),
		...(took !== null ? [<Duration key="took" parts={durationParts(took)} />] : []),
		...(rate !== null ? [t('{rate} tok/s', { rate: perSecond(rate) })] : []),
	];
	const used = usage && (usage.tokens || usage.cost) ? usedWords(usage) : '';
	const said = [...[turn.agent?.name, turn.model?.name].filter(Boolean), ...(took !== null ? [durationText(took)] : []), ...(rate !== null ? [t('{rate} tok/s', { rate: perSecond(rate) })] : []), ...(used ? [t('消耗 {used}', { used })] : []), ...(extra ? [extra] : [])].join(' · ');
	return (
		<span className="ai-answer-details" title={said} {...attrs}>
			{/* Who answered by its logo first (OpenChamber's footer facts: the provider's logo, then the model). */}
			{turn.agent && <AgentLogo id={turn.agent.id} name={turn.agent.name} className="ai-answer-logo" />}
			<span className="ai-answer-meta">
				{parts.map((part, at) => (
					<span key={at} className={at === 0 && turn.agent?.name ? 'ai-answer-provider' : undefined}>
						{part}
						{at < parts.length - 1 && ' · '}
					</span>
				))}
			</span>
			{used && parts.length > 0 && (
				<span className="ai-answer-sep" aria-hidden>
					·
				</span>
			)}
			{used && <UsagePill previousHit={previousHit} usage={usage!} model={turn.model?.name ?? ''} used={used} {...(onOpenChange ? { onOpenChange } : {})} />}
			{extra && <span className="ai-answer-team-spent">{extra}</span>}
		</span>
	);
}

/** What a turn used, short: its tokens (12.4K), else its cost. */
const usedWords = (usage: TurnUsage) => (usage.tokens ? shortTokens(allTokens(usage)) : costText(usage.cost!));

/** 12.3K (消耗, said on hover): opened, what the turn used (as its agent said it): the model, the cache hit, each kind of token, the cost. */
function UsagePill({ usage, previousHit, model, used, onOpenChange }: { usage: TurnUsage; previousHit?: string; model: string; used: string; onOpenChange?(open: boolean): void }) {
	const prompt = promptTokens(usage);
	const hit = usage.tokens && usage.cacheReported !== false ? cacheHitPercent(usage.cacheRead, prompt) : null;
	const drop = previousHit && hit ? t('缓存命中率从 {before}% 降至 {after}%', { before: previousHit, after: hit }) : '';
	const said = usage.model && usage.model !== model ? `${model ? `${model}（${usage.model}）` : usage.model}` : model;
	return (
		<Popover {...(onOpenChange ? { onOpenChange } : {})}>
			<PopoverTrigger asChild>
				<button type="button" className="ai-usage-pill" title={drop || t('这一轮用了多少')} aria-label={[t('消耗 {used}', { used }), drop].filter(Boolean).join(' · ')}>
					{drop && <span className="ai-cache-drop" aria-hidden="true">↓</span>}{used}
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" side="top" sideOffset={6} collisionPadding={8} className="ai-usage-panel w-[260px] p-3" onOpenAutoFocus={(event) => event.preventDefault()}>
				<div className="ai-usage-title">
					<span>{t('这一轮用了')}</span>
					{usage.tokens && <span className="ai-turn-number">{wholeTokens(allTokens(usage))}</span>}
				</div>
				{drop && <p className="ai-cache-drop">{drop}</p>}
				<dl className="ai-usage-list">
					{said && (
						<>
							<dt>{t('模型')}</dt>
							<dd>{said}</dd>
						</>
					)}
					{hit !== null && (
						<>
							<dt>{t('缓存命中')}</dt>
							<dd>{`${hit}%`}</dd>
						</>
					)}
					{usage.tokens && (
						<>
							<dt>{t('输入（没命中缓存）')}</dt>
							<dd>{wholeTokens(usage.input)}</dd>
							<dt>{t('从缓存读')}</dt>
							<dd>{wholeTokens(usage.cacheRead)}</dd>
							{usage.cacheWrite > 0 && (
								<>
									<dt>{t('写进缓存')}</dt>
									<dd>{wholeTokens(usage.cacheWrite)}</dd>
								</>
							)}
							<dt>{t('输出')}</dt>
							<dd>{wholeTokens(usage.output)}</dd>
						</>
					)}
					{usage.cost && (
						<>
							<dt>{t('花费')}</dt>
							<dd>{costText(usage.cost)}</dd>
						</>
					)}
				</dl>
			</PopoverContent>
		</Popover>
	);
}
