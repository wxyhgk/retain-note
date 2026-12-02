import { useEffect, useState } from 'react';

import { Ban, ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleSlash, CircleX, Columns3, Folder, Gauge, KeyRound, LogIn, MessageSquare, MessageSquareText, PackageX, PowerOff, RotateCcw, ServerOff, Settings2, ShieldAlert, Sparkles, Square, Timer, Users, Wallet, WifiOff, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem, Delegation } from '@blog/agent-protocol/conversation.ts';
import { AgentLogo } from '../logos/AgentLogo';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';
import { Markdown, relativeTo, useItems, useTeam } from './item-base';
import { Changes } from './Changes';
import { DetailBox } from './activity/detail-box';
import { describeTool, thoughtTitle } from './activity/model';
import { kindText, THOUGHT_ICON, toolIcon } from './activity/step-visuals';
import { lasted } from './tool-words';
import { costText, shortTokens } from './turn-words';
import { settingsCardOf } from './troubles';
import { countsWords, delegationTrouble, isActive, isFailed, isStarting, latestTries, teamCounts, type TeamTrouble } from './team';
import type { Billing, DelegationStep } from './panel-types';

export { isActive, isWaiting } from './team';

/**
 * The 子 AI given work in a turn (tasks delegated by its AI, delegation-tools.mjs, or by the author, 同时问几个 AI), as
 * a card at the end of the turn, following each task as it goes (the delegations' events, and what each is doing,
 * delegation-steps.mjs): a row each, on one line: its AI and model, its task, how it is going (at work: its latest
 * step, as the timeline says one, 「>_ 运行 xtb …」; done: the files it changed, 改了 2 个文件 +12 −3), how long, what it
 * used (a small gray figure, the whole of it on hover); 打开对话 and 停止. Waiting for the author: amber, 去批准, or a
 * paid AI's 同意 / 不用. Failed: its icon and a word in the colour of what went wrong (amber what passes, red what the
 * author puts right), under it what went wrong and what to do (team.ts), 重试 and 去设置, the service's own words in a
 * light red box opened. Its head: how many are at work, done, failed (2 个完成 · 1 个失败), what they used together,
 * 重试失败的, 全部停止. After codeg's delegation rows (Apache-2.0, THIRD_PARTY_NOTICES.md): rewritten in RetainNote's
 * own way.
 */

type Status = Delegation['status'] | 'approval' | 'retrying' | 'starting';

const MARKS: Record<Status, LucideIcon | null> = { approval: CircleAlert, queued: CircleDashed, running: null, retrying: null, starting: null, blocked: CircleAlert, completed: CircleCheck, failed: CircleX, cancelled: CircleSlash, interrupted: CircleSlash };
/** What went wrong, by an icon (as the turn's own failure card has them, Items.tsx). */
const TROUBLE_ICONS: Record<string, LucideIcon> = { 'no-balance': Wallet, 'no-key': KeyRound, 'bad-key': KeyRound, 'no-model': CircleAlert, rate: Timer, busy: ServerOff, network: WifiOff, 'no-start': PowerOff, 'no-program': PackageX, 'no-login': LogIn, timeout: Timer, interrupted: CircleSlash, 'too-much': Gauge, other: CircleX };

const statusOf = (record: Delegation, retrying: boolean): Status => (retrying ? 'retrying' : record.approval === 'waiting' && record.status === 'queued' ? 'approval' : isStarting(record) ? 'starting' : record.status);

function statusWords(status: Status): string {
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
function useNow(going: boolean): number {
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
export function stepShown(step: ConversationItem, relative: (path: string) => string): { icon: LucideIcon; words: string } | null {
	switch (step.kind) {
		case 'tool': {
			const tool = describeTool(step, undefined, relative);
			const target = tool.target?.text ?? '';
			const verb: Record<string, string> = { command: t('运行'), read: t('读取'), search: t('搜索'), fetch: t('打开'), 'web-search': t('搜索网页'), edit: t('编辑'), delete: t('删除'), move: t('移动') };
			const said = verb[tool.kind];
			return { icon: toolIcon(tool), words: said ? `${said} ${target}`.trim() : target || kindText(tool.kind) };
		}
		case 'thought': {
			const title = thoughtTitle(step.text, !step.endedAt);
			return { icon: THOUGHT_ICON, words: title ? t('思考 · {title}', { title }) : t('思考') };
		}
		case 'message':
			return { icon: MessageSquareText, words: t('在写回答') };
		case 'permission':
			return { icon: ShieldAlert, words: step.chosen ? step.title : t('等你允许：{title}', { title: step.title }) };
		case 'question':
			return { icon: ShieldAlert, words: t('在问你') };
		default:
			return null;
	}
}

export function TeamCard({ turn }: { turn: string }) {
	const { delegations, actions } = useItems();
	const all = delegations.filter((record) => record.parentItemId === turn);
	// One tried again stands for the one before (重试): the latest try of each.
	const tries = latestTries(all);
	const records = tries.map((entry) => entry.record);
	const now = useNow(records.some((record) => record.status === 'running' || record.status === 'blocked'));
	if (!records.length) return null;
	const counts = teamCounts(records);
	const active = counts.running + counts.waiting;
	const byAuthor = records.every((record) => record.origin === 'author');
	const spent = spentWords(all);
	const state = counts.waiting ? 'waiting' : active ? 'running' : 'over';
	const failed = records.filter(isFailed);
	return (
		<div className="ai-team" data-state={state} data-all-done={counts.done === counts.total ? '' : undefined} data-failed={counts.failed || undefined} data-turn={turn} role="group" aria-label={t('子 AI')}>
			<div className="ai-team-head">
				<Users className="ai-team-icon" aria-hidden />
				<span className="ai-team-title">{byAuthor ? t('也问了 {count} 个 AI', { count: records.length }) : t('{count} 个子 AI', { count: records.length })}</span>
				<span className="ai-team-count">{countsWords(counts)}</span>
				{spent && (
					<span className="ai-team-spent" title={t('子 AI 一共用了：{detail}', { detail: spentDetail(all) })}>
						{spent}
					</span>
				)}
				{failed.length > 0 && (
					<button type="button" className="ai-team-head-act ai-team-retry-failed" title={t('同样的任务、同样的 AI 和模型，再做一次')} onClick={() => failed.forEach((record) => void actions.retryDelegation(record.id))}>
						<RotateCcw aria-hidden />
						<span className="ai-team-head-words">{failed.length === records.length ? t('全部重试') : t('重试失败的')}</span>
					</button>
				)}
				{active > 0 && (
					<button type="button" className="ai-team-head-act ai-team-stop-all" title={t('停下还在做的子 AI')} onClick={() => actions.stopTeam(turn)}>
						<Square aria-hidden />
						<span className="ai-team-head-words">{t('全部停止')}</span>
					</button>
				)}
			</div>
			{tries.map(({ record, tries: times }) => (
				<TeamRow key={record.id} record={record} tries={times} now={now} />
			))}
			{/* All over, something said: side by side, or summed up by the main AI (only when asked: it does not go on by itself). */}
			{!active && counts.done > 0 && (
				<div className="ai-team-foot">
					<button type="button" className="ai-team-compare" onClick={() => actions.compareTeam(turn)}>
						<Columns3 aria-hidden />
						{t('并排比较')}
					</button>
					<button type="button" className="ai-team-summarize" onClick={() => actions.summarizeTeam(turn)}>
						<Sparkles aria-hidden />
						{t('让主 AI 汇总')}
					</button>
				</div>
			)}
		</div>
	);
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

function TeamRow({ record, tries, now }: { record: Delegation; tries: number; now: number }) {
	const { actions, conversation } = useItems();
	const { steps, retrying: retryingIds, agents } = useTeam();
	const [open, setOpen] = useState(false);
	const [changesOpen, setChangesOpen] = useState(false);
	const retrying = retryingIds.includes(record.id);
	const status = statusOf(record, retrying);
	const trouble = retrying ? null : delegationTrouble(record);
	const Mark = MARKS[status];
	const started = record.startedAt ? Date.parse(record.startedAt) : null;
	const ended = record.endedAt ? Date.parse(record.endedAt) : null;
	const took = started ? (ended ?? now) - started : null;
	const facts = spentWords([record]);
	const name = record.agentName || record.agentId;
	const child = record.childConversationId;
	const error = record.error?.trim() ?? '';
	const doing: DelegationStep | undefined = steps[record.id];
	const relative = (path: string) => relativeTo(conversation, path);
	const step = status === 'running' && doing?.step ? stepShown(doing.step, relative) : null;
	// What its turns changed (one that only reads changes nothing: what another changed in the same folder meanwhile is
	// not its).
	const changes = record.readOnly ? [] : (doing?.changes ?? []).filter((item) => item.files.length);
	const changed = changes.flatMap((item) => item.files);
	const added = changed.reduce((sum, file) => sum + (file.added ?? 0), 0);
	const removed = changed.reduce((sum, file) => sum + (file.removed ?? 0), 0);
	const billing = agents.find((agent) => agent.id === record.agentId)?.billing;
	// The files on its row (its output folder, what it changed or said) are its conversation's (`data-file-of`: FileView.tsx).
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-team-row${open ? ' is-open' : ''}`} data-status={status} data-delegation={record.id} data-trouble={trouble?.kind} data-file-of={child ?? undefined}>
				<div className={`ai-team-line${step ? ' is-stepping' : ''}`}>
					<CollapsibleTrigger asChild>
						<button type="button" className="ai-team-main" aria-label={t('{name}：{task}', { name, task: record.task })}>
							<span className="ai-team-mark" aria-hidden>
								{trouble ? <TroubleMark trouble={trouble} /> : Mark && <Mark />}
							</span>
							<AgentLogo id={record.agentId} name={name} className="ai-team-logo" />
							<span className="ai-team-name">{record.modelName ? `${name} · ${record.modelName}` : name}</span>
							{status === 'approval' && billing && <span className="ai-team-billing">{billingWords(billing)}</span>}
							{tries > 1 && <span className="ai-team-tries">{t('第 {count} 次', { count: tries })}</span>}
							<span className="ai-team-task" title={record.task}>
								{record.task}
							</span>
						</button>
					</CollapsibleTrigger>
					{/* How it is going, in its place on the line: its step at work, waiting for the author, what went wrong. */}
					{step ? (
						<span className="ai-team-step" title={step.words}>
							<step.icon aria-hidden />
							<span className="ai-team-step-words">{step.words}</span>
						</span>
					) : status === 'blocked' && child ? (
						<button type="button" className="ai-team-attention" title={t('它在等你允许或回答：去它的对话里处理')} onClick={() => actions.openConversation(child)}>
							{t('去批准')}
						</button>
					) : status === 'approval' ? (
						<span className="ai-team-approval" title={t('按量计费：等你同意再开始')}>
							<button type="button" className="ai-team-approve" onClick={() => void actions.approveDelegation(record.id)}>
								{t('同意')}
							</button>
							<button type="button" className="ai-team-decline" onClick={() => void actions.stopDelegation(record.id)}>
								{t('不用')}
							</button>
						</span>
					) : (
						<span className="ai-team-status" data-status={status} data-tone={trouble?.tone}>
							{trouble ? trouble.word : statusWords(status)}
						</span>
					)}
					{/* Its own 子 AI (their card in its conversation) waiting for the author: there. */}
					{child && (doing?.waiting ?? 0) > 0 && (
						<button type="button" className="ai-team-attention ai-team-below" title={t('它派出去的子 AI 在等你同意或处理：去它的对话里')} onClick={() => actions.openConversation(child)}>
							{t('下面有 {count} 个在等你', { count: doing!.waiting! })}
						</button>
					)}
					{changed.length > 0 && (
						<button type="button" className="ai-team-changed" aria-expanded={changesOpen} title={t('它改了的文件')} onClick={() => setChangesOpen(!changesOpen)}>
							<span>{t('改了 {count} 个文件', { count: changed.length })}</span>
							{added > 0 && <span className="is-added">{`+${added}`}</span>}
							{removed > 0 && <span className="is-removed">{`−${removed}`}</span>}
						</button>
					)}
					{took !== null && <span className="ai-team-time">{lasted(took)}</span>}
					{facts && (
						<span className="ai-team-facts" title={spentDetail([record])}>
							{facts}
						</span>
					)}
					<span className="ai-team-acts">
						<OutputFolder record={record} name={name} className="ai-team-open ai-team-output" />
						{child ? (
							<button type="button" className="ai-team-open" title={t('打开它的对话')} aria-label={t('打开 {name} 的对话', { name })} onClick={() => actions.openConversation(child)}>
								<MessageSquare aria-hidden />
							</button>
						) : trouble ? (
							// Never started: no conversation to open; tried again instead.
							<button type="button" className="ai-team-open ai-team-retry-icon" title={t('重试')} aria-label={t('重试 {name}', { name })} onClick={() => void actions.retryDelegation(record.id)}>
								<RotateCcw aria-hidden />
							</button>
						) : null}
						{isActive(record) && status !== 'approval' && (
							<button type="button" className="ai-team-stop" title={t('停下它')} aria-label={t('停下 {name}', { name })} onClick={() => void actions.stopDelegation(record.id)}>
								<Square aria-hidden />
							</button>
						)}
					</span>
				</div>
				{trouble && <TroubleSaid record={record} trouble={trouble} retrying={retrying} />}
				{changesOpen && changes.length > 0 && (
					<div className="ai-team-changes">
						{changes.map((item) => (
							<Changes key={item.id} item={item} of={child ?? undefined} working={isActive(record)} bare />
						))}
					</div>
				)}
				<CollapsibleContent className="ai-team-detail">
					{record.sent ? (
						<details className="ai-team-sent">
							<summary>{t('发给它的内容')}</summary>
							<pre>{record.sent}</pre>
						</details>
					) : (
						<p className="ai-team-given">{record.task}</p>
					)}
					{record.readOnly && (
						<p className="ai-team-note">
							<Ban aria-hidden />
							{t('只读：不改文件，不运行会改动东西的命令')}
						</p>
					)}
					{doing && doing.steps > 0 && <p className="ai-team-took">{t('做了 {count} 步', { count: doing.steps })}</p>}
					{record.result && <Markdown className="ai-team-result" text={record.result} />}
					{error && !trouble && (
						<DetailBox tone="danger" anchor="end" className="ai-team-raw">
							<pre className="ai-team-raw-text">{error}</pre>
						</DetailBox>
					)}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}
