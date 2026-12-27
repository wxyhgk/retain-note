import { useEffect, useRef, useState } from 'react';
import { CalendarClock, FileCheck, ListChecks, Notebook, Target } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { followUps, type FollowUp, type FollowUpChange, type FollowUps } from '../../api/assistant';
import { reviewHost } from '../../common/to-review';
import { useActions } from '../shell-state';
import { openMemory, openSettings } from './ask';
import { errorText, Frame } from './Frame';

const sources = {
	goal: { icon: Target, label: () => t('对话目标'), action: () => t('继续对话') },
	plan: { icon: ListChecks, label: () => t('未完成计划'), action: () => t('继续对话') },
	review: { icon: FileCheck, label: () => t('待看笔记'), action: () => t('查看笔记') },
	task: { icon: CalendarClock, label: () => t('今日定时任务'), action: () => t('管理任务') },
	memory: { icon: Notebook, label: () => t('记忆中的近期日期'), action: () => t('查看记忆') },
};

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Opening a source does not submit a prompt or acknowledge an approval. */
export default function FollowUpsDialog({ onClose }: { onClose(): void }) {
	const actions = useActions();
	const [data, setData] = useState<FollowUps | null>(null);
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);
	const [hidden, setHidden] = useState(false);
	const pending = useRef(false);

	async function load(change?: FollowUpChange) {
		if (pending.current) return;
		pending.current = true;
		setBusy(true);
		try {
			setData(await followUps(change));
			setError('');
		} catch (cause) {
			setError(errorText(cause, t('没能更新跟进')));
		} finally {
			pending.current = false;
			setBusy(false);
		}
	}

	useEffect(() => {
		void load();
		const fresh = () => { if (document.visibilityState === 'visible') void load(); };
		const timer = window.setInterval(fresh, 60_000);
		window.addEventListener('focus', fresh);
		return () => { window.clearInterval(timer); window.removeEventListener('focus', fresh); };
	}, []);

	function visit(item: FollowUp) {
		onClose();
		if (item.conversation) actions.openChat(item.conversation);
		else if (item.page) actions.openPage(item.page);
		else if (item.kind === 'memory') openMemory({ path: item.source, line: item.title });
		else if (item.kind === 'task') actions.openAutomations();
	}

	const ready = data?.items.filter((item) => item.state === 'ready') ?? [];
	const later = data?.items.filter((item) => item.state !== 'ready') ?? [];
	const list = hidden ? later : ready;
	return (
		<Frame id="assistant-follow-ups" title={t('今日跟进')} description={t('从对话和笔记接着做。稍后和忽略只影响这里，不会更改原内容。')}
			onClose={onClose} className="grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-3 sm:max-w-[580px]">
			<div className="flex flex-wrap items-center gap-1">
				<Button size="xs" variant={hidden ? 'ghost' : 'secondary'} aria-pressed={!hidden} onClick={() => setHidden(false)}>{t('待跟进')} · {ready.length}</Button>
				<Button size="xs" variant={hidden ? 'secondary' : 'ghost'} aria-pressed={hidden} onClick={() => setHidden(true)}>{t('稍后和已忽略')} · {later.length}</Button>
				<Button size="xs" variant="ghost" className="ml-auto" disabled={busy} onClick={() => void load()}>{t('刷新')}</Button>
			</div>
			<div className="min-h-0 overflow-y-auto overscroll-contain text-(length:--retainnote-fs-body)" aria-busy={busy}>
				{error && <p role="alert" className="py-2 text-destructive">{error}</p>}
				{!data && busy && <p role="status">{t('正在读取…')}</p>}
				{!hidden && data?.brief && (
					<details className="mb-2 rounded-md bg-(--retainnote-hover) px-3 py-2">
						<summary className="cursor-pointer font-medium">{t('最近简报')} · {data.brief.date}</summary>
						<p className="pt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{data.brief.text}</p>
					</details>
				)}
				{data && !list.length && <p className="py-6 text-center text-muted-foreground">{hidden ? t('没有稍后或已忽略的事项') : t('暂无跟进。用 /goal 设置对话目标，或在定时任务里安排提醒。')}</p>}
				{list.map((item) => {
					const { icon: Icon, label, action } = sources[item.kind];
					const title = item.page ? reviewHost()?.title(item.page) || item.title : item.title;
					return (
						<section key={item.id} data-follow-up={item.kind} className="border-b border-border py-3 last:border-none">
							<div className="flex items-center gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">
								<Icon className="size-3.5 shrink-0" aria-hidden />
								<span className="shrink-0">{label()}</span>
								<span className="truncate">{item.kind === 'task' && item.at ? time(item.at) : item.source}</span>
								{item.busy && <span className="shrink-0">{t('进行中')}</span>}
							</div>
							<p className="mt-1 font-medium [overflow-wrap:anywhere]">{title}</p>
							{item.step && <p className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">{item.done}/{item.total}{item.kind === 'goal' && ' · ' + item.step}</p>}
							<div className="mt-2 flex flex-wrap items-center gap-1">
								<Button size="xs" variant="secondary" onClick={() => visit(item)}>{item.busy ? t('查看进度') : action()}</Button>
								{hidden ? (
									<>
										<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{item.until ? t('{time} 再出现', { time: time(item.until) }) : t('已忽略')}</span>
										<Button size="xs" variant="ghost" disabled={busy} onClick={() => void load({ action: 'restore', id: item.id })}>{t('恢复')}</Button>
									</>
								) : (
									<>
										<Button size="xs" variant="ghost" disabled={busy} onClick={() => void load({ action: 'later', id: item.id })}>{t('稍后 1 小时')}</Button>
										<Button size="xs" variant="ghost" disabled={busy} onClick={() => void load({ action: 'ignore', id: item.id })}>{t('忽略')}</Button>
									</>
								)}
							</div>
						</section>
					);
				})}
			</div>
			<div className="flex flex-wrap items-center gap-1 text-(length:--retainnote-fs-caption) text-muted-foreground">
				<label className="mr-auto flex items-center gap-1.5">
					<input type="checkbox" disabled={busy || !data} checked={data?.reminders ?? false} onChange={(event) => void load({ action: 'reminders', enabled: event.target.checked })} />
					{t('稍后到期时在应用内提醒')}
				</label>
				<Button size="xs" variant="ghost" onClick={() => { onClose(); openMemory(); }}>{t('记忆')}</Button>
				<Button size="xs" variant="ghost" onClick={() => { onClose(); actions.openAutomations(); }}>{t('定时任务')}</Button>
				<Button size="xs" variant="ghost" onClick={() => { onClose(); openSettings('ai-memory'); }}>{t('简报设置')}</Button>
			</div>
		</Frame>
	);
}
