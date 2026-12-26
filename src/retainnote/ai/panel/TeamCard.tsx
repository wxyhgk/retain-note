import { useEffect, useState } from 'react';

import { ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleSlash, CircleX, Folder, Gauge, KeyRound, LogIn, MessageSquareText, PackageX, PowerOff, RotateCcw, ServerOff, Settings2, ShieldAlert, Timer, Wallet, WifiOff, type LucideIcon } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem, Delegation } from '@blog/agent-protocol/conversation.ts';
import { followUpDelegation, requestTeamHandoff } from '../../api/conversations';
import { useItems } from './item-base';
import { DetailBox } from './activity/detail-box';
import { describeTool, thoughtTitle } from './activity/model';
import { kindText, THOUGHT_ICON, toolIcon } from './activity/step-visuals';
import { glyphKindOf, type GlyphKind } from './activity/activity-glyph';
import { costText, shortTokens } from './turn-words';
import { settingsCardOf } from './troubles';
import { isActive, isStarting, type TeamTrouble } from './team';
import type { Billing } from './panel-types';

export { isActive, isWaiting } from './team';

/** The server's delegation events, shared by the timeline, tabs and comparison, own the handoff state. */
export function TaskCoordination({ record, summaryOnly = false }: { record: Delegation; summaryOnly?: boolean }) {
	const { conversation, delegations } = useItems();
	const [form, setForm] = useState<{ text: string; id: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	if (!conversation || conversation.id !== record.parentConversationId || conversation.groupChat || conversation.delegatedFrom) return null;
	const turn = delegations.filter((row) => row.parentItemId === record.parentItemId);
	const status = turn.find((row) => row.handoff)?.handoff;
	const waiting = status === 'waiting';
	const schedule = record.parentItemId && (waiting || status === 'paused' || (turn.some(isActive) && (!status || status === 'cancelled')));
	const ask = !summaryOnly && record.status === 'completed' && record.childConversationId && !delegations.some((row) => row.followUpOf === record.id && (row.childConversationId || isActive(row)));
	const message = status === 'uncertain' ? t('汇总发送状态不明，请先检查主对话，未自动重发')
		: status === 'paused' ? t('汇总已暂停，请检查当前轮次') : status === 'sent' ? t('已交主 AI 汇总')
		: status === 'sending' ? t('正在交给主 AI…') : waiting ? t('本轮结束后汇总一次') : '';
	if (!ask && !schedule && !message && !error) return null;
	async function send(question?: {text: string; id: string}) {
		if (busy) return;
		setError('');
		setBusy(true);
		try {
			if (question) {
				await followUpDelegation(record.parentConversationId, record.id, question.text, question.id);
				setForm(null);
			} else await requestTeamHandoff(record.parentConversationId, record.id, !waiting);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : t('委派请求失败，请重试'));
		} finally {
			setBusy(false);
		}
	}
	return (
		<div className="ai-also-foot" data-coordination={record.id}>
			{message && <span className="text-xs text-muted-foreground" role="status">{message}</span>}
			{schedule && <button className="ai-also-act" type="button" disabled={busy} title={t('全部子任务结束后再请求主 AI 一次，可能产生模型费用。新消息优先。')} onClick={() => void send()}>
				{waiting ? t('取消自动汇总') : status === 'paused' ? t('重新安排汇总') : t('完成后自动汇总')}
			</button>}
			{ask && !form && <button className="ai-also-act" type="button" onClick={() => setForm({ text: '', id: crypto.randomUUID() })}>{t('追问这个 AI')}</button>}
			{ask && form && <div className="flex w-full flex-wrap items-center gap-2" onKeyDown={(event) => event.stopPropagation()}>
				<textarea className="w-full rounded border bg-transparent p-2 text-sm" aria-label={t('追问内容')} placeholder={t('在这个 AI 的原对话里接着问…')} rows={2} maxLength={4000}
					disabled={busy} value={form.text} onChange={(event) => setForm({ text: event.target.value, id: crypto.randomUUID() })} />
				<span className="text-xs text-muted-foreground">{record.readOnly ? t('沿用只读权限，可能产生模型费用') : t('沿用原任务权限，可能产生模型费用')}</span>
				<button type="button" className="ai-also-act" disabled={busy || !form.text.trim()} onClick={() => void send(form)}>{t('发送追问')}</button>
				<button type="button" className="ai-also-act" disabled={busy} onClick={() => { setForm(null); setError(''); }}>{t('取消')}</button>
			</div>}
			{error && <span className="text-xs text-destructive" role="alert">{error}</span>}
		</div>
	);
}

/**
 * What the 子 AI given work in a turn are drawn with, wherever they are: an AI's tasks as steps of its turn's timeline
 * (activity/delegate-rows.tsx), the author's own as tabs beside the main AI's answer (AlsoTabs.tsx), 并排比较
 * (TeamCompare.tsx): what each used (a small gray figure, the whole of it on hover), its latest step in a few words
 * (「>_ 运行 xtb …」), what went wrong with one that failed (its icon and a word in the colour of what went wrong: amber
 * what passes, red what the author puts right; under it what to do, 重试, 去设置, the service's own words in a light red
 * box opened: team.ts), its output folder. After codeg's delegation rows (Apache-2.0, THIRD_PARTY_NOTICES.md):
 * rewritten in RetainNote's own way.
 */

/** How a task is, as its row says it: as the server has it, or waiting for a paid AI's yes, being tried again, its program starting. */
export type TaskStatus = Delegation['status'] | 'approval' | 'retrying' | 'starting';
type Status = TaskStatus;

export const MARKS: Record<Status, LucideIcon | null> = { approval: CircleAlert, queued: CircleDashed, running: null, retrying: null, starting: null, blocked: CircleAlert, completed: CircleCheck, failed: CircleX, cancelled: CircleSlash, interrupted: CircleSlash };
/** What went wrong, by an icon (as the turn's own failure card has them, Items.tsx). */
const TROUBLE_ICONS: Record<string, LucideIcon> = { 'no-balance': Wallet, 'no-key': KeyRound, 'bad-key': KeyRound, 'no-model': CircleAlert, rate: Timer, busy: ServerOff, network: WifiOff, 'no-start': PowerOff, 'no-program': PackageX, 'no-login': LogIn, timeout: Timer, interrupted: CircleSlash, 'too-much': Gauge, other: CircleX };

export const statusOf = (record: Delegation, retrying: boolean): Status => (retrying ? 'retrying' : record.approval === 'waiting' && record.status === 'queued' ? 'approval' : isStarting(record) ? 'starting' : record.status);

export function statusWords(status: Status): string {
	switch (status) {
		case 'approval':
			return t('等你同意');
		case 'queued':
			return t('排队');
		case 'running':
			return t('运行中');
		case 'retrying':
			return t('重试中');
		case 'starting':
			return t('启动中');
		case 'blocked':
			return t('等你处理');
		case 'completed':
			return t('完成');
		case 'failed':
			return t('失败');
		case 'cancelled':
			return t('已停');
		case 'interrupted':
			return t('中断');
	}
}

const BILLING_WORDS: Record<Billing, string> = { free: t('免费'), metered: t('按量'), account: t('账号') };
export const billingWords = (billing: Billing | null | undefined): string => (billing ? BILLING_WORDS[billing] : '');

/** The tokens a task used: its turns' (input and output), or how full its context is while none is said. */
export function delegationTokens(record: Delegation): number {
	const usage = record.usage as (Delegation['usage'] & { context?: number }) | null | undefined;
	if (!usage) return 0;
	return usage.input + usage.output || usage.context || 0;
}

/** What tasks cost together (of one currency; null when none says). */
export function delegationsCost(records: Delegation[]): { amount: number; currency: string } | null {
	let total: { amount: number; currency: string } | null = null;
	for (const record of records) {
		const cost = record.usage?.cost;
		if (!cost) continue;
		total = total && total.currency === cost.currency ? { amount: total.amount + cost.amount, currency: total.currency } : total ?? { ...cost };
	}
	return total;
}

/** What tasks used together, said short: 3.2K tokens · $0.012. */
export function spentWords(records: Delegation[]): string {
	const tokens = records.reduce((sum, record) => sum + delegationTokens(record), 0);
	const cost = delegationsCost(records);
	return [tokens ? t('{tokens} tokens', { tokens: shortTokens(tokens) }) : '', cost ? costText(cost) : ''].filter(Boolean).join(' · ');
}

/** What tasks used, in its parts (the small figure's hover): 输入 1,200 · 输出 300 · 花费 $0.420. */
export function spentDetail(records: Delegation[]): string {
	const sum = (key: 'input' | 'output' | 'cacheRead' | 'cacheWrite') => records.reduce((total, record) => total + (record.usage?.[key] ?? 0), 0);
	const cost = delegationsCost(records);
	return [
		t('输入 {count}', { count: sum('input').toLocaleString() }),
		t('输出 {count}', { count: sum('output').toLocaleString() }),
		sum('cacheRead') ? t('读缓存 {count}', { count: sum('cacheRead').toLocaleString() }) : '',
		sum('cacheWrite') ? t('写缓存 {count}', { count: sum('cacheWrite').toLocaleString() }) : '',
		cost ? t('花费 {cost}', { cost: costText(cost) }) : '',
	]
		.filter(Boolean)
		.join(' · ');
}

/** The time now, again every second while `going`. */
export function useNow(going: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!going) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [going]);
	return now;
}

/**
 * A 子 AI's latest step as its row says it: the icon of its kind (the timeline's, step-visuals.tsx) and a few words, a
 * verb and what it acts on (运行 xtb input.xyz, 读取 input.xyz); a thought by its title; its answer being written.
 */
export function stepShown(step: ConversationItem, relative: (path: string) => string): { icon: LucideIcon; glyph: GlyphKind; words: string } | null {
	switch (step.kind) {
		case 'tool': {
			const tool = describeTool(step, undefined, relative);
			const target = tool.target?.text ?? '';
			const verb: Record<string, string> = { command: t('运行'), read: t('读取'), search: t('搜索'), fetch: t('打开'), 'web-search': t('搜索网页'), edit: t('编辑'), delete: t('删除'), move: t('移动') };
			const said = verb[tool.kind];
			return { icon: toolIcon(tool), glyph: glyphKindOf(tool.kind), words: said ? `${said} ${target}`.trim() : target || kindText(tool.kind) };
		}
		case 'thought': {
			const title = thoughtTitle(step.text, !step.endedAt);
			return { icon: THOUGHT_ICON, glyph: 'think', words: title ? t('思考 · {title}', { title }) : t('思考') };
		}
		case 'message':
			return { icon: MessageSquareText, glyph: 'quill', words: t('在写回答') };
		case 'permission':
			return { icon: ShieldAlert, glyph: 'blocked', words: step.chosen ? step.title : t('等你允许：{title}', { title: step.title }) };
		case 'question':
			return { icon: ShieldAlert, glyph: 'blocked', words: t('在问你') };
		default:
			return null;
	}
}

/** A failed task's icon, in the colour of what went wrong. */
export function TroubleMark({ trouble }: { trouble: TeamTrouble }) {
	const Icon = TROUBLE_ICONS[trouble.kind] ?? CircleX;
	return <Icon className="ai-team-trouble-icon" data-tone={trouble.tone} aria-hidden />;
}

/** What went wrong with a failed task, what to do; 重试, 去设置; the service's own words opened (a light red box). */
export function TroubleSaid({ record, trouble, retrying }: { record: Delegation; trouble: TeamTrouble; retrying: boolean }) {
	const { actions } = useItems();
	const [raw, setRaw] = useState(false);
	const error = record.error?.trim() ?? '';
	const card = settingsCardOf(record.agentId);
	return (
		<div className="ai-team-trouble" data-trouble={trouble.kind}>
			<p className="ai-team-trouble-line">
				<span className="ai-team-trouble-title">{trouble.title}</span>
				{trouble.hint && (
					<span className="ai-team-trouble-hint" title={trouble.hint}>
						{trouble.hint}
					</span>
				)}
			</p>
			<div className="ai-team-trouble-acts">
				<button type="button" className="ai-team-retry" disabled={retrying} onClick={() => void actions.retryDelegation(record.id)}>
					<RotateCcw aria-hidden />
					{retrying ? t('重试中…') : t('重试')}
				</button>
				{trouble.settings && (
					<button type="button" className="ai-team-settings" onClick={() => actions.openModels(card)}>
						<Settings2 aria-hidden />
						{t('去设置')}
					</button>
				)}
				{error && (
					<button type="button" className="ai-team-raw-toggle" aria-expanded={raw} onClick={() => setRaw(!raw)}>
						<ChevronRight aria-hidden />
						{t('原话')}
					</button>
				)}
			</div>
			{raw && error && (
				<DetailBox tone="danger" anchor="end" className="ai-team-raw">
					<pre className="ai-team-raw-text">{error}</pre>
				</DetailBox>
			)}
		</div>
	);
}

/**
 * Where a 子 AI that may write wrote (ai/delegations/<id>/, from where the AIs work: delegation-tools.mjs): its folder
 * looked at in the file view (FileView.tsx) once it is done or failed; none for one that only reads.
 */
export function OutputFolder({ record, name, className }: { record: Delegation; name: string; className: string }) {
	if (record.readOnly || !['completed', 'failed', 'cancelled', 'interrupted'].includes(record.status)) return null;
	const folder = `ai/delegations/${record.id}/`;
	return (
		<button type="button" className={className} title={t('打开它的输出文件夹（{folder}）', { folder })} aria-label={t('打开 {name} 的输出文件夹', { name })} data-file-path={folder}>
			<Folder aria-hidden />
		</button>
	);
}
