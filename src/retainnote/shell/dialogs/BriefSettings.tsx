import { useEffect, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { Switch } from '@retainnote/ui/switch';
import { briefShown, foundShown, runBrief, runFound, saveBrief, saveFound, type BriefShown, type FoundShown, type Kept, type ReachRun } from '../../api/reach';
import { errorText, Status } from './Frame';

/** While a run goes on, how often it is asked whether it is over. */
const RUNNING_EVERY = 2000;

/** A time as the page says it: 今天 08:00, 昨天 08:00, 11-20 08:00. */
function when(ms: number): string {
	const date = new Date(ms);
	const pad = (value: number) => String(value).padStart(2, '0');
	const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
	if (days === 0) return t('今天 {time}', { time });
	if (days === -1) return t('昨天 {time}', { time });
	return `${date.getMonth() + 1}-${date.getDate()} ${time}`;
}

/** What became of a notice (server/notify/notifier.mjs), in words. */
function toldText(told: string | undefined): string {
	switch (told) {
		case 'sent':
			return t('已发到手机');
		case 'here':
			return t('你在电脑前，没有发到手机');
		case 'again':
			return t('这一天的已经发过，没有再发');
		case 'off':
			return t('「主动告诉你」里关了这一类，没有发');
		case 'held':
			return t('在免打扰时段，结束后再发');
		default:
			return t('还没有接手机（QQ），只存在这里');
	}
}

/** How the last brief went, in a line. */
function briefLine(run: ReachRun | null, running: boolean): string {
	if (running) return t('正在生成…');
	if (!run) return t('还没有生成过。');
	const at = when(run.started);
	switch (run.status) {
		case 'made':
			return t('上次：{when}，生成了 {date} 的简报，{told}', { when: at, date: run.date ?? '', told: toldText(run.told) });
		case 'nothing':
			return t('上次：{when}，没有新的对话、计算和要注意的事，没有生成', { when: at });
		case 'running':
			return t('上次：{when}，没做完（RetainNote 关了）', { when: at });
		default:
			return t('上次：{when}，没成功：{error}', { when: at, error: run.error });
	}
}

/** How the last look went, in a line. */
function foundLine(run: ReachRun | null, running: boolean): string {
	if (running) return t('正在找…');
	if (!run) return t('还没有找过。');
	const at = when(run.started);
	switch (run.status) {
		case 'found':
			return t('上次：{when}，看了 {count} 篇新的，挑出 {picked} 篇，{told}', { when: at, count: run.candidates ?? 0, picked: run.picked ?? 0, told: toldText(run.told) });
		case 'nothing-found':
			return t('上次：{when}，看了 {count} 篇新的，没有特别相关的，没有发', { when: at, count: run.candidates ?? 0 });
		case 'nothing-new':
			return t('上次：{when}，没有没看过的新论文', { when: at });
		case 'no-interests':
			return t('上次：{when}，还不知道你关心什么（记忆和最近的笔记里都没有），在下面加几个方向吧', { when: at });
		case 'running':
			return t('上次：{when}，没做完（RetainNote 关了）', { when: at });
		default:
			return t('上次：{when}，没成功：{error}', { when: at, error: run.error });
	}
}

const WEEKDAYS = () => [t('周日'), t('周一'), t('周二'), t('周三'), t('周四'), t('周五'), t('周六')];
const NO_MODEL = () => t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），没有就什么都不做。');

/**
 * 设置 › AI › 简报和推荐 (server/notify/daily-brief.mjs, interest-finder.mjs): 每天简报, on or off, when, what it does
 * when there is nothing new; 找你可能感兴趣的, on or off, when, how often, the directions it looks in (those it made of
 * the memory and the notes, each taken out; the author's own, added and taken out), where it looks. Each: how its last
 * run went (what went wrong in red), one now, the latest kept read here.
 */
export function BriefSettings() {
	const [brief, setBrief] = useState<BriefShown | null>(null);
	const [found, setFound] = useState<FoundShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const failed = (error: unknown, fallback: string) => setStatus({ text: errorText(error, fallback), error: true });

	useEffect(() => {
		briefShown().then(setBrief, (error: unknown) => failed(error, t('读不到简报的设置')));
		foundShown().then(setFound, (error: unknown) => failed(error, t('读不到推荐的设置')));
	}, []);

	// A run going on: asked again till it is over.
	useEffect(() => {
		if (!brief?.running) return;
		const timer = window.setTimeout(() => void briefShown().then(setBrief, () => {}), RUNNING_EVERY);
		return () => window.clearTimeout(timer);
	}, [brief]);
	useEffect(() => {
		if (!found?.running) return;
		const timer = window.setTimeout(() => void foundShown().then(setFound, () => {}), RUNNING_EVERY);
		return () => window.clearTimeout(timer);
	}, [found]);

	const changeBrief = (change: Parameters<typeof saveBrief>[0]) =>
		void saveBrief(change).then(
			(shown) => (setBrief(shown), setStatus({ text: t('已保存'), error: false })),
			(error: unknown) => failed(error, t('没能保存')),
		);
	const changeFound = (change: Parameters<typeof saveFound>[0]) =>
		void saveFound(change).then(
			(shown) => (setFound(shown), setStatus({ text: t('已保存'), error: false })),
			(error: unknown) => failed(error, t('没能保存')),
		);

	return (
		<div id="brief-settings" className="grid gap-7">
			{brief && (
				<section className="grid gap-2">
					<Row id="brief-on" title={t('每天简报')} about={brief.model ? t('每天早上把昨天做了什么（AI 对话、计算）、今天要注意的（快到的日期、在等你的对话、定时任务）写成几句，你不在电脑前时发到手机上。只根据这些材料写，不编。用 {service} 的 {model}，很便宜。', { service: brief.model.service, model: brief.model.model }) : NO_MODEL()}>
						<Switch checked={brief.on} aria-label={t('每天简报')} onCheckedChange={(on) => changeBrief({ on })} />
					</Row>
					<div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2">
						<Labeled label={t('几点')}>
							<TimeInput id="brief-at" value={brief.at} onChange={(at) => changeBrief({ at })} />
						</Labeled>
						<Labeled label={t('没有新东西时')}>
							<NativeSelect id="brief-when-nothing" size="sm" value={brief.whenNothing} onChange={(event) => changeBrief({ whenNothing: event.target.value as BriefShown['whenNothing'] })}>
								<NativeSelectOption value="skip">{t('不发')}</NativeSelectOption>
								<NativeSelectOption value="line">{t('发一句')}</NativeSelectOption>
							</NativeSelect>
						</Labeled>
					</div>
					<RunLine
						id="brief"
						line={briefLine(brief.lastRun, brief.running)}
						error={!brief.running && brief.lastRun?.status === 'failed'}
						action={brief.running ? t('生成中…') : t('现在生成一份简报')}
						disabled={!brief.model || brief.running}
						onRun={() => void runBrief().then(setBrief, (error: unknown) => failed(error, t('没能开始')))}
					/>
					<Latest id="brief" kept={brief.latest} label={t('看最近一份简报')} />
				</section>
			)}

			{found && (
				<section className="grid gap-2 border-t border-border pt-5">
					<Row id="found-on" title={t('找你可能感兴趣的')} about={found.model ? t('按你关心的方向（从记忆和最近改的笔记里总结，加上你自己加的）去 arXiv 找新论文，没看过的交给 {service} 的 {model} 挑出真正相关的几篇（最多 5 篇），每篇一句为什么和你有关，你不在电脑前时发到手机上。', { service: found.model.service, model: found.model.model }) : NO_MODEL()}>
						<Switch checked={found.on} aria-label={t('找你可能感兴趣的')} onCheckedChange={(on) => changeFound({ on })} />
					</Row>
					<div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2">
						<Labeled label={t('多久一次')}>
							<NativeSelect id="found-every" size="sm" value={found.every} onChange={(event) => changeFound({ every: event.target.value as FoundShown['every'] })}>
								<NativeSelectOption value="day">{t('每天')}</NativeSelectOption>
								<NativeSelectOption value="week">{t('每周')}</NativeSelectOption>
							</NativeSelect>
						</Labeled>
						{found.every === 'week' && (
							<Labeled label={t('星期几')}>
								<NativeSelect id="found-weekday" size="sm" value={String(found.weekday)} onChange={(event) => changeFound({ weekday: Number(event.target.value) })}>
									{WEEKDAYS().map((name, day) => (
										<NativeSelectOption key={day} value={String(day)}>
											{name}
										</NativeSelectOption>
									))}
								</NativeSelect>
							</Labeled>
						)}
						<Labeled label={t('几点')}>
							<TimeInput id="found-at" value={found.at} onChange={(at) => changeFound({ at })} />
						</Labeled>
					</div>
					<Topics found={found} onChange={changeFound} />
					<div id="found-sources" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 text-(length:--retainnote-fs-ui)">
						<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('去哪找')}</span>
						<label className="flex items-center gap-1.5">
							<input id="found-source-arxiv" type="checkbox" checked={found.sources.arxiv} onChange={(event) => changeFound({ sources: { arxiv: event.target.checked } })} />
							arXiv
						</label>
						<label className="flex items-center gap-1.5">
							<input id="found-source-web" type="checkbox" checked={found.sources.web} onChange={(event) => changeFound({ sources: { web: event.target.checked } })} />
							{t('网页搜索（DuckDuckGo）')}
						</label>
					</div>
					<RunLine
						id="found"
						line={foundLine(found.lastRun, found.running)}
						error={!found.running && found.lastRun?.status === 'failed'}
						more={!found.running && found.lastRun?.status !== 'failed' && found.lastRun?.error ? t('有的没找成：{error}', { error: found.lastRun.error }) : ''}
						action={found.running ? t('正在找…') : t('现在找一次')}
						disabled={!found.model || found.running}
						onRun={() => void runFound().then(setFound, (error: unknown) => failed(error, t('没能开始')))}
					/>
					<Latest id="found" kept={found.latest} label={t('看最近一次找到的')} />
				</section>
			)}
			<Status id="brief-settings-status" {...status} />
		</div>
	);
}

/** The directions looked in: those made of the memory and the notes (each taken out), the author's own (added, taken out). */
function Topics({ found, onChange }: { found: FoundShown; onChange(change: Parameters<typeof saveFound>[0]): void }) {
	const [adding, setAdding] = useState('');
	const add = () => {
		const topic = adding.trim();
		if (!topic) return;
		setAdding('');
		if (!found.topics.includes(topic)) onChange({ topics: [...found.topics, topic] });
	};
	return (
		<div id="found-topics" className="grid gap-2 px-2">
			<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('关注的方向')}</span>
			<div className="flex flex-wrap gap-1.5">
				{found.made.map((topic) => (
					<Chip key={`made-${topic.name}`} kind="made" name={topic.name} title={topic.query} onRemove={() => onChange({ removed: [...found.removed, topic.name] })} />
				))}
				{found.topics.map((topic) => (
					<Chip key={`own-${topic}`} kind="own" name={topic} onRemove={() => onChange({ topics: found.topics.filter((each) => each !== topic) })} />
				))}
				{!found.made.length && !found.topics.length && <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有：找一次后，从记忆和最近改的笔记里总结出来的会列在这里；也可以自己加。')}</span>}
			</div>
			<div className="flex items-center gap-2">
				<Input
					id="found-topic-input"
					className="h-8 max-w-64 text-(length:--retainnote-fs-ui)"
					placeholder={t('加一个方向，比如 溶剂化模型')}
					value={adding}
					maxLength={40}
					onChange={(event) => setAdding(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
							event.preventDefault();
							add();
						}
					}}
				/>
				<Button id="found-topic-add" type="button" variant="outline" size="sm" className="h-8 gap-1 text-(length:--retainnote-fs-caption)" disabled={!adding.trim()} onClick={add}>
					<Plus aria-hidden className="size-3.5" />
					{t('加')}
				</Button>
				{found.removed.length > 0 && (
					<Button id="found-topics-restore" type="button" variant="ghost" size="sm" className="h-8 text-(length:--retainnote-fs-caption)" onClick={() => onChange({ removed: [] })}>
						{t('放回去掉的 {count} 个', { count: found.removed.length })}
					</Button>
				)}
			</div>
		</div>
	);
}

/** A direction: its name (what it is searched by, on hover), × takes it out. Made ones dashed, the author's solid. */
function Chip({ kind, name, title, onRemove }: { kind: 'made' | 'own'; name: string; title?: string; onRemove(): void }) {
	return (
		<span data-topic={name} data-kind={kind} title={title} className={cn('found-topic inline-flex h-6 items-center gap-1 rounded-full border border-border pr-1 pl-2.5 text-(length:--retainnote-fs-caption)', kind === 'made' ? 'border-dashed text-muted-foreground' : 'bg-(--retainnote-hover) text-foreground')}>
			{name}
			<button type="button" aria-label={t('去掉 {topic}', { topic: name })} className="grid size-4 place-items-center rounded-full hover:bg-accent hover:text-foreground" onClick={onRemove}>
				<X aria-hidden className="size-3" />
			</button>
		</span>
	);
}

/** A setting: its name and what it does on the left, its switch on the right. */
function Row({ id, title, about, children }: { id: string; title: string; about: string; children: ReactNode }) {
	return (
		<div id={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3.5 rounded-sm px-2 py-2.5 hover:bg-(--retainnote-hover)">
			<div className="grid min-w-0 gap-0.5">
				<strong className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{title}</strong>
				<span className="text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{about}</span>
			</div>
			<span className="pt-0.5">{children}</span>
		</div>
	);
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
	return (
		<label className="flex items-center gap-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
			{label}
			{children}
		</label>
	);
}

/** A time of day, saved once a whole one is typed. */
function TimeInput({ id, value, onChange }: { id: string; value: string; onChange(value: string): void }) {
	const [typed, setTyped] = useState(value);
	useEffect(() => setTyped(value), [value]);
	return (
		<Input
			id={id}
			type="time"
			className="h-8 w-28"
			value={typed}
			onChange={(event) => setTyped(event.target.value)}
			onBlur={() => typed !== value && /^\d{2}:\d{2}$/u.test(typed) && onChange(typed)}
			onKeyDown={(event) => event.key === 'Enter' && (event.currentTarget as HTMLInputElement).blur()}
		/>
	);
}

/** How the last run went (red when it failed; what went partly wrong under it), and the button to run it now. */
function RunLine({ id, line, error, more = '', action, disabled, onRun }: { id: string; line: string; error: boolean; more?: string; action: string; disabled: boolean; onRun(): void }) {
	return (
		<div className="flex flex-wrap items-center gap-2 px-2">
			<span className="grid min-w-0 flex-1 gap-0.5">
				<span id={`${id}-last-run`} className={cn('text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground', error && 'is-error text-destructive')}>
					{line}
				</span>
				{more && (
					<span id={`${id}-last-error`} className="is-error text-(length:--retainnote-fs-caption) leading-normal text-destructive">
						{more}
					</span>
				)}
			</span>
			<Button id={`${id}-run`} type="button" variant="outline" size="sm" className="h-7 px-2.5 text-(length:--retainnote-fs-caption)" disabled={disabled} onClick={onRun}>
				{action}
			</Button>
		</div>
	);
}

/** The latest kept (chats/briefs/, chats/found/), read here when asked. */
function Latest({ id, kept, label }: { id: string; kept: Kept; label: string }) {
	const [open, setOpen] = useState(false);
	if (!kept) return null;
	return (
		<div className="grid gap-1.5 px-2">
			<button id={`${id}-latest`} type="button" className="w-fit text-(length:--retainnote-fs-caption) text-muted-foreground underline underline-offset-2 hover:text-foreground" aria-expanded={open} onClick={() => setOpen(!open)}>
				{open ? t('收起') : t('{label}（{date}）', { label, date: kept.date })}
			</button>
			{open && (
				<pre id={`${id}-preview`} className="max-h-72 overflow-auto rounded-md border border-border bg-(--retainnote-card) p-3 font-sans text-(length:--retainnote-fs-caption) leading-relaxed whitespace-pre-wrap text-foreground">
					{kept.text}
				</pre>
			)}
		</div>
	);
}
