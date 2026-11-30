import { useEffect, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, CircleStop, Database } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { TurnRecord, TurnUsage } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import { Shimmer } from './Shimmer';
import { pictureUrl } from '../ai-markdown';
import type { SwitchLine, TurnHead } from './turn-layout';
import { allTokens, cacheHitPercent, costText, durationParts, durationText, perSecond, promptTokens, shortTokens, wholeTokens, type DurationPart } from './turn-words';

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

/** How a turn ended, in a word. */
const endedWord = (turn: TurnRecord) => (turn.ended === 'stopped' ? t('已停止') : turn.ended === 'failed' ? t('失败') : t('已完成'));
/** …and by an icon: done in green, stopped in gray, failed in red. */
const ENDED_ICONS = { done: CircleCheck, stopped: CircleStop, failed: CircleAlert } as const;

/** How long a turn took (none when it was begun before it was kept, or is going on). */
const tookOf = (turn: TurnRecord) => (turn.endedAt ? Math.max(1000, turn.endedAt - turn.startedAt) : null);

/**
 * Over a finished turn's work, the whole of it in a line: ✓ 已完成 · 1分3秒 · 8 步; clicked, all its work shown (each
 * step a row) or folded to its answer. After Open Vetta's AgentMessageFold (apps/desktop/src/renderer/domains/
 * conversation/conversation-view/agent-message.tsx, packages/theme-ui/src/chat/AssistantMessageView.tsx) and codeg's
 * ActivityHeader (src/components/message/activity/activity-header.tsx: the steps counted, how many failed), both
 * Apache-2.0; THIRD_PARTY_NOTICES.md.
 */
export function TurnHeadRow({ head, pictures = [], onToggle }: { head: TurnHead; pictures?: string[]; onToggle(): void }) {
	const took = tookOf(head.turn);
	const Icon = ENDED_ICONS[head.turn.ended ?? 'done'];
	return (
		<button
			type="button"
			className={cn('ai-turn-head', head.open && 'is-open')}
			data-turn={head.id}
			data-ended={head.turn.ended ?? 'done'}
			disabled={!head.foldable}
			aria-expanded={head.foldable ? head.open : undefined}
			title={head.foldable ? (head.open ? t('收起这一轮的过程') : t('展开这一轮的过程')) : undefined}
			onClick={onToggle}
		>
			<Icon className="ai-turn-head-icon" aria-hidden />
			<span className="ai-turn-head-words">
				{endedWord(head.turn)}
				{took !== null && (
					<>
						{' · '}
						<Duration parts={durationParts(took)} />
					</>
				)}
				{head.steps > 0 && (
					<>
						{' · '}
						{t('{count} 步', { count: head.steps })}
					</>
				)}
			</span>
			{head.failed > 0 && <span className="ai-turn-head-failed">{t('{count} 步失败', { count: head.failed })}</span>}
			{/* The pictures it looked at, small, while its steps are folded away. */}
			{!head.open && pictures.map((path) => <img key={path} className="ai-turn-head-picture" src={pictureUrl(path)} alt="" />)}
			{head.foldable && <ChevronRight className="ai-turn-head-chevron" aria-hidden />}
		</button>
	);
}

/**
 * At the end, while a turn goes on: how long so far, in whole seconds (a timer of its own, the conversation not drawn
 * again each second). Its place kept when it is over (empty), so nothing under it moves as the turn ends.
 */
export function RunningClock({ since }: { since: number | null }) {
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
				<>
					<span className="ai-running-clock-mark" aria-hidden />
					<Shimmer className="ai-running-clock-words" text={t('正在做 · {time}', { time: durationText(Math.max(0, now - since)) })} active />
				</>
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

/**
 * Under the answer that ends a turn: who answered (the AI, the model), how long it took, how fast it wrote (only for a
 * turn that did nothing but answer: with steps, the time is theirs too); what it used, opened.
 */
export function AnswerDetails({ turn, worked }: { turn: TurnRecord; worked: boolean }) {
	const took = tookOf(turn);
	const usage = turn.usage;
	const rate = !worked && took && usage?.tokens && usage.output > 0 ? usage.output / (took / 1000) : null;
	const parts = [
		...[turn.agent?.name, turn.model?.name].filter((part): part is string => Boolean(part)),
		...(took !== null ? [<Duration key="took" parts={durationParts(took)} />] : []),
		...(rate !== null ? [t('{rate} tok/s', { rate: perSecond(rate) })] : []),
	];
	// After the buttons, or on a line of its own under them when the panel is narrow (never squeezed into a few letters).
	return (
		<span className="ai-answer-details">
			<span className="ai-answer-meta">
				{parts.map((part, at) => (
					<span key={at}>
						{at > 0 && ' · '}
						{part}
					</span>
				))}
			</span>
			{usage && (usage.tokens || usage.cost) && <UsagePill usage={usage} model={turn.model?.name ?? ''} />}
		</span>
	);
}

/** 消耗 12.3K: opened, what the turn used (as its agent said it): the model, the cache hit, each kind of token, the cost. */
function UsagePill({ usage, model }: { usage: TurnUsage; model: string }) {
	const prompt = promptTokens(usage);
	const hit = usage.tokens ? cacheHitPercent(usage.cacheRead, prompt) : null;
	const said = usage.model && usage.model !== model ? `${model ? `${model}（${usage.model}）` : usage.model}` : model;
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button type="button" className="ai-usage-pill" title={t('这一轮用了多少')}>
					<Database aria-hidden />
					{usage.tokens ? t('消耗 {tokens}', { tokens: shortTokens(allTokens(usage)) }) : costText(usage.cost!)}
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" side="top" sideOffset={6} collisionPadding={8} className="ai-usage-panel w-[260px] p-3" onOpenAutoFocus={(event) => event.preventDefault()}>
				<div className="ai-usage-title">
					<span>{t('这一轮用了')}</span>
					{usage.tokens && <span className="ai-turn-number">{wholeTokens(allTokens(usage))}</span>}
				</div>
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
