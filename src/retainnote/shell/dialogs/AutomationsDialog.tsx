import { useEffect, useRef, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { applyPreset, describeRule, inferPreset, presetName, PRESETS, weekdayNames, type FrequencyPreset, type ScheduleRule } from '../../ai/automations/schedule-rules';
import { createAutomation, deleteAutomation, listAutomations, pauseAutomation, previewAutomation, runAutomation, updateAutomation, type Automation, type AutomationAsked, type AutomationRun, type SchedulePreview } from '../../api/automations';
import { CalendarClock } from '@blog/icons/index.ts';
import { Actions, Empty, errorText, Frame, Status } from './Frame';
import { emptyLook, listLook } from './TrashDialog';
import { askConfirm } from './Confirm';

/**
 * 定时任务 (the AI panel's 对话记录 menu): `open` shows a run's conversation in the AI panel; `chosen`, the AI and options
 * the panel has now (a new task's, unless changed), `agents` those it can talk to, `models` the models of the chosen
 * AI as its conversation offers them.
 */
export type AutomationsAsk = {
	open(conversationId: string): void;
	chosen: { agent: string; options: Record<string, string> };
	agents: Array<{ id: string; name: string }>;
	models: Array<{ value: string; name: string }>;
};

/** While it is open, the list is read again this often (runs begin and end by themselves). */
const REFRESH_EVERY = 3000;

/** A time as the list says it: 今天 08:00, 明天 08:00, 11-25 08:00. */
function at(ms: number | null, now = new Date()): string {
	if (ms === null) return '';
	const date = new Date(ms);
	const pad = (value: number) => String(value).padStart(2, '0');
	const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
	if (days === 0) return t('今天 {time}', { time });
	if (days === 1) return t('明天 {time}', { time });
	if (days === -1) return t('昨天 {time}', { time });
	return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`}${date.getMonth() + 1}-${date.getDate()} ${time}`;
}

const STATUS: Record<AutomationRun['status'], () => string> = {
	running: () => t('运行中'),
	succeeded: () => t('完成'),
	failed: () => t('失败'),
	stopped: () => t('停下了'),
	skipped: () => t('跳过'),
};

function runWhy(run: AutomationRun): string {
	if (run.trigger === 'manual') return t('手动');
	if (run.missed) return t('补跑（{time} 时 RetainNote 关着）', { time: at(run.due) });
	return t('定时');
}

const blank = (chosen: AutomationsAsk['chosen']): AutomationAsked => ({
	name: '',
	prompt: '',
	agent: chosen.agent,
	options: chosen.options.model ? { model: chosen.options.model } : {},
	rule: { unit: 'daily', interval: 1, hour: 8, minute: 0, weekdays: null, monthDays: null },
	reuse: true,
});

export function AutomationsDialog({ open, chosen, agents, models, onClose }: AutomationsAsk & { onClose(): void }) {
	const [tasks, setTasks] = useState<Automation[] | null>(null);
	const [shownRuns, setShownRuns] = useState<string | null>(null);
	/** The task being written: a new one (id null), or one changed. */
	const [editing, setEditing] = useState<{ id: string | null; asked: AutomationAsked } | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const refresh = () =>
		listAutomations().then(
			(listed) => setTasks(listed.tasks),
			(error: unknown) => setStatus({ text: errorText(error, t('读不到定时任务')), error: true }),
		);
	useEffect(() => {
		void refresh();
		const timer = window.setInterval(() => void refresh(), REFRESH_EVERY);
		return () => clearInterval(timer);
	}, []);

	const act = async (doing: () => Promise<unknown>, said = '') => {
		try {
			await doing();
			setStatus({ text: said, error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能做到')), error: true });
		}
		await refresh();
	};
	const agentName = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;

	if (editing) {
		return (
			<Frame id="automations-dialog" title={editing.id ? t('改定时任务') : t('新建定时任务')} description={t('到时间，RetainNote 把这段话发给 AI，就像你在 AI 面板里说的一样。')} className="sm:max-w-[560px]" onClose={() => setEditing(null)}>
				<TaskForm
					asked={editing.asked}
					agents={agents}
					models={editing.asked.agent === chosen.agent ? models : []}
					onCancel={() => setEditing(null)}
					onSave={async (asked) => {
						try {
							if (editing.id) await updateAutomation(editing.id, asked);
							else await createAutomation(asked);
							setEditing(null);
							setStatus({ text: '', error: false });
							await refresh();
						} catch (error) {
							return errorText(error, t('没能保存'));
						}
						return '';
					}}
				/>
			</Frame>
		);
	}

	return (
		<Frame
			id="automations-dialog"
			title={t('定时任务')}
			description={t('到时间就让 AI 做一件事，比如每天早上看看 ChemRxiv、arXiv 上的新论文。RetainNote 关着时错过的，下次打开时补跑一次，不会每错过一次就跑一次。AI 在对话里给自己设的定时也在这里，标着「AI 自己设的」。')}
			className="sm:max-w-[640px]"
			onClose={onClose}
		>
			<ul id="automations-list" className={cn(listLook, 'max-h-[60vh]')} aria-label={t('定时任务')}>
				{tasks && !tasks.length && <li className={emptyLook}><Empty icon={CalendarClock} title={t('还没有定时任务')} /></li>}
				{tasks?.map((task) => {
					const last = task.runs[0];
					const model = task.options.model ? ` · ${task.options.model}` : '';
					return (
						<li key={task.id} className="automation grid gap-1 rounded-sm px-2 py-2 hover:bg-(--retainnote-hover)" data-automation={task.id}>
							<div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
								<button type="button" className="grid min-w-0 gap-0.5 text-left" aria-expanded={shownRuns === task.id} title={t('运行记录')} onClick={() => setShownRuns(shownRuns === task.id ? null : task.id)}>
									<span className="flex items-baseline gap-2">
										<span className="automation-name truncate text-(length:--retainnote-fs-ui) font-medium text-accent-foreground">{task.name}</span>
										<span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{`${describeRule(task.rule)} · ${agentName(task.agent)}${model}`}</span>
										{task.timer && <span className="automation-by-ai flex-none rounded-sm border border-border px-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('AI 自己设的')}</span>}
									</span>
									<span className="automation-when truncate text-(length:--retainnote-fs-caption) text-muted-foreground">
										{task.enabled ? (task.nextRunAt !== null ? t('下次：{time}', { time: at(task.nextRunAt) }) : task.timer?.watch ? t('盯着 {page}，等它有改动', { page: task.timer.watch.slug }) : t('不会再运行')) : t('已暂停')}
										{last && ` · ${t('上次：{time} {status}', { time: at(last.started), status: STATUS[last.status]() })}`}
									</span>
								</button>
								<span className="flex flex-none gap-1">
									<Button type="button" variant="outline" size="sm" className="automation-run h-7 px-2 text-(length:--retainnote-fs-caption)" disabled={task.running} onClick={() => void act(() => runAutomation(task.id), t('已开始：打开运行记录看它'))}>
										{t('立即运行')}
									</Button>
									<Button type="button" variant="ghost" size="sm" className="automation-pause h-7 px-2 text-(length:--retainnote-fs-caption)" onClick={() => void act(() => pauseAutomation(task.id, task.enabled))}>
										{task.enabled ? t('暂停') : t('继续')}
									</Button>
									{task.timer ? (
										<Button type="button" variant="ghost" size="sm" className="automation-open-timer-chat h-7 px-2 text-(length:--retainnote-fs-caption)" title={t('这个定时是那个对话里的 AI 设的，到点在那个对话里提醒它')} onClick={() => (onClose(), open(task.timer!.conversation))}>
											{t('打开对话')}
										</Button>
									) : (
										<Button type="button" variant="ghost" size="sm" className="automation-edit h-7 px-2 text-(length:--retainnote-fs-caption)" onClick={() => setEditing({ id: task.id, asked: { name: task.name, prompt: task.prompt, agent: task.agent, options: task.options, rule: task.rule, reuse: task.reuse } })}>
											{t('改')}
										</Button>
									)}
									<Button
										type="button"
										variant="ghost"
										size="sm"
										className="automation-delete h-7 px-2 text-(length:--retainnote-fs-caption)"
										onClick={async () => {
											if (!(await askConfirm(t('删除定时任务「{name}」？\n它的运行记录也会删掉；它说过话的对话还在。', { name: task.name }), t('删除')))) return;
											void act(() => deleteAutomation(task.id));
										}}
									>
										{t('删除')}
									</Button>
								</span>
							</div>
							{shownRuns === task.id && <Runs task={task} open={(id) => (onClose(), open(id))} />}
						</li>
					);
				})}
			</ul>
			<Status id="automations-status" {...status} />
			<Actions>
				<Button id="automation-new" type="button" size="sm" onClick={() => setEditing({ id: null, asked: blank(chosen) })}>
					{t('新建定时任务')}
				</Button>
			</Actions>
		</Frame>
	);
}

/** A task's runs, the latest first: when, why, how it went; its conversation, opened in the AI panel. */
function Runs({ task, open }: { task: Automation; open(id: string): void }) {
	if (!task.runs.length) return <p className="automation-runs pl-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没运行过')}</p>;
	return (
		<ol className="automation-runs grid gap-px border-l border-border pl-3" aria-label={t('运行记录')}>
			{task.runs.map((run) => (
				<li key={run.id} className="automation-run-entry grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-0.5 text-(length:--retainnote-fs-caption)" data-status={run.status}>
					<span className="min-w-0 truncate text-muted-foreground">
						<span className={cn('mr-2 font-medium', run.status === 'failed' ? 'text-destructive' : 'text-foreground')}>{STATUS[run.status]()}</span>
						{`${at(run.started)} · ${runWhy(run)}`}
						{run.error && <span title={run.error}>{` · ${run.error}`}</span>}
					</span>
					{run.conversationId && (
						<button type="button" className="automation-open-chat flex-none text-(length:--retainnote-fs-caption) text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => open(run.conversationId!)}>
							{t('打开对话')}
						</button>
					)}
				</li>
			))}
		</ol>
	);
}

const fieldLook = 'grid gap-1 text-(length:--retainnote-fs-caption) text-muted-foreground';
const two = (value: number) => String(value).padStart(2, '0');

/** Only send the scheduling fields. Discard a delayed result if a new rule superseded it. */
function UpcomingRuns({ rule }: { rule: ScheduleRule }) {
	const [preview, show] = useState<SchedulePreview | string | null>(null);
	useEffect(() => {
		const controller = new AbortController();
		show(null);
		const refresh = async () => {
			try {
				const result = await previewAutomation(rule, controller.signal);
				if (controller.signal.aborted) return;
				show(result);
				const first = result.runs[0];
				if (first !== undefined) timer = window.setTimeout(refresh, Math.max(1000, Math.min(first - result.now + 250, 86_400_000)));
			} catch (error) {
				if (!controller.signal.aborted) show(errorText(error, t('暂时无法预览运行时间')));
			}
		};
		let timer = window.setTimeout(refresh, 180);
		return () => {
			controller.abort();
			window.clearTimeout(timer);
		};
	}, [rule]);
	const label = 'text-(length:--retainnote-fs-caption) text-muted-foreground';
	if (typeof preview === 'string') return <p id="automation-preview" className={label}>{preview}</p>;
	if (!preview) return <p id="automation-preview" className={label}>{t('正在计算运行时间…')}</p>;
	const format = new Intl.DateTimeFormat(document.documentElement.lang || 'zh-CN', {
		timeZone: preview.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
	});
	return (
		<div id="automation-preview" aria-live="polite" className={cn('grid gap-1 rounded-md bg-muted/50 px-3 py-2', label)}>
			<span>{t('接下来的运行时间（{zone}）', { zone: preview.timeZone })}</span>
			<div className="flex flex-wrap gap-x-4 gap-y-1 text-foreground tabular-nums">
				{preview.runs.map(time => <time key={time} dateTime={new Date(time).toISOString()}>{format.format(time)}</time>)}
				{!preview.runs.length && (rule.unit === 'watch' ? t('页面变化时运行') : t('不会再运行'))}
			</div>
		</div>
	);
}

/** A task's name, what the AI is told, when, which AI and model, which conversation; saved or given up. */
function TaskForm({ asked: start, agents, models, onSave, onCancel }: { asked: AutomationAsked; agents: AutomationsAsk['agents']; models: AutomationsAsk['models']; onSave(asked: AutomationAsked): Promise<string>; onCancel(): void }) {
	const [asked, setAsked] = useState(start);
	const [error, setError] = useState('');
	const name = useRef<HTMLInputElement>(null);
	useEffect(() => name.current?.focus(), []);
	const rule = asked.rule;
	const setRule = (next: ScheduleRule) => setAsked({ ...asked, rule: next });
	const preset = inferPreset(rule);
	const names = weekdayNames();
	// The model kept for it may be one the panel no longer lists: still offered.
	const modelChoices = asked.options.model && !models.some((model) => model.value === asked.options.model) ? [{ value: asked.options.model, name: asked.options.model }, ...models] : models;
	const save = async () => setError(await onSave(asked));
	return (
		<div className="automation-form grid gap-3">
			<label className={fieldLook}>
				{t('名字')}
				<Input ref={name} id="automation-name" value={asked.name} placeholder={t('比如「晨读新论文」')} onChange={(event) => setAsked({ ...asked, name: event.target.value })} />
			</label>
			<label className={fieldLook}>
				{t('让 AI 做什么')}
				<textarea
					id="automation-prompt"
					className="min-h-24 rounded-md border border-input bg-transparent px-3 py-2 text-(length:--retainnote-fs-body) text-foreground outline-none focus-visible:border-ring"
					value={asked.prompt}
					placeholder={t('比如「看看 ChemRxiv 和 arXiv 上昨天以来关于过渡态搜索的新论文，挑出值得读的，每篇一两句话说为什么」')}
					onChange={(event) => setAsked({ ...asked, prompt: event.target.value })}
				/>
			</label>
			<div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
				<label className={fieldLook}>
					{t('什么时候')}
					<NativeSelect id="automation-preset" size="sm" value={preset} onChange={(event) => setRule(applyPreset(event.target.value as FrequencyPreset, rule))}>
						{PRESETS.map((entry) => (
							<NativeSelectOption key={entry} value={entry}>
								{presetName(entry)}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</label>
				<div className="flex flex-wrap items-end gap-2">
					{rule.unit === 'minute' && (
						<label className={fieldLook}>
							{t('每隔几分钟')}
							<Input id="automation-interval" type="number" min={1} max={1440} className="h-8 w-24" value={rule.interval} onChange={(event) => setRule({ ...rule, interval: Number(event.target.value) })} />
						</label>
					)}
					{rule.unit === 'hourly' && (
						<label className={fieldLook}>
							{t('第几分')}
							<Input id="automation-minute" type="number" min={0} max={59} className="h-8 w-20" value={rule.minute} onChange={(event) => setRule({ ...rule, minute: Number(event.target.value) })} />
						</label>
					)}
					{rule.unit === 'monthly' && (
						<label className={fieldLook}>
							{t('几日')}
							<Input id="automation-month-day" type="number" min={1} max={31} className="h-8 w-20" value={rule.monthDays?.[0] ?? 1} onChange={(event) => setRule({ ...rule, monthDays: [Number(event.target.value)] })} />
						</label>
					)}
					{['daily', 'weekly', 'monthly'].includes(rule.unit) && (
						<label className={fieldLook}>
							{t('几点')}
							<Input
								id="automation-time"
								type="time"
								className="h-8 w-28"
								value={`${two(rule.hour)}:${two(rule.minute)}`}
								onChange={(event) => {
									const [hour, minute] = event.target.value.split(':').map(Number);
									if (Number.isInteger(hour) && Number.isInteger(minute)) setRule({ ...rule, hour: hour!, minute: minute! });
								}}
							/>
						</label>
					)}
				</div>
			</div>
			{rule.unit === 'weekly' && (
				<div className="flex gap-1" role="group" aria-label={t('星期几')}>
					{[1, 2, 3, 4, 5, 6, 0].map((day) => {
						const on = rule.weekdays?.includes(day) ?? false;
						return (
							<button
								key={day}
								type="button"
								aria-pressed={on}
								className={cn('automation-weekday size-8 rounded-md border text-(length:--retainnote-fs-caption)', on ? 'border-foreground bg-foreground text-background' : 'border-input text-muted-foreground hover:bg-(--retainnote-hover)')}
								onClick={() => setRule({ ...rule, weekdays: on ? (rule.weekdays ?? []).filter((entry) => entry !== day) : [...(rule.weekdays ?? []), day] })}
							>
								{names[day]}
							</button>
						);
					})}
				</div>
			)}
			{rule.unit === 'monthly' && (rule.monthDays?.[0] ?? 1) > 28 && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有这一天的月份，在那个月的最后一天运行。')}</p>}
			<UpcomingRuns rule={rule} />
			<div className="grid grid-cols-2 gap-3">
				<label className={fieldLook}>
					{t('AI')}
					<NativeSelect id="automation-agent" size="sm" className="w-full" value={asked.agent} onChange={(event) => setAsked({ ...asked, agent: event.target.value, options: {} })}>
						{(agents.some((agent) => agent.id === asked.agent) ? agents : [{ id: asked.agent, name: asked.agent }, ...agents]).map((agent) => (
							<NativeSelectOption key={agent.id} value={agent.id}>
								{agent.name}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</label>
				<label className={fieldLook}>
					{t('模型')}
					{modelChoices.length ? (
						<NativeSelect id="automation-model" size="sm" className="w-full" value={asked.options.model ?? ''} onChange={(event) => setAsked({ ...asked, options: event.target.value ? { ...asked.options, model: event.target.value } : {} })}>
							<NativeSelectOption value="">{t('它默认的')}</NativeSelectOption>
							{modelChoices.map((model) => (
								<NativeSelectOption key={model.value} value={model.value}>
									{model.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
					) : (
						<span className="flex h-8 items-center text-(length:--retainnote-fs-caption)">{asked.options.model ?? t('它默认的')}</span>
					)}
				</label>
			</div>
			<label className="flex items-center gap-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
				<input id="automation-fresh" type="checkbox" checked={!asked.reuse} onChange={(event) => setAsked({ ...asked, reuse: !event.target.checked })} />
				{t('每次新开一个对话（默认每次接着同一个对话说，AI 记得上次说了什么）')}
			</label>
			<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('{rule}运行。AI 在你的笔记文件夹里做事，和在 AI 面板里一样；要你点头的事（运行命令这类）会等你在对话里回答。', { rule: describeRule(rule) })}</p>
			<Status id="automation-form-status" text={error} error={Boolean(error)} />
			<Actions>
				<Button type="button" variant="outline" size="sm" onClick={onCancel}>
					{t('取消')}
				</Button>
				<Button id="automation-save" type="button" size="sm" disabled={!asked.name.trim() || !asked.prompt.trim()} onClick={() => void save()}>
					{t('保存')}
				</Button>
			</Actions>
		</div>
	);
}
