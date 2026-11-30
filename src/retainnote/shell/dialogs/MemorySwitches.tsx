import { useEffect, useState, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Switch } from '@retainnote/ui/switch';
import { memorySuggest, saveMemorySuggest, type MemorySuggestShown } from '../../api/client';
import { memoryDream, memoryState, saveMemoryDream, saveMemoryState, type DreamShown } from '../../api/memory';
import { errorText, Status } from './Frame';
import { lastRunText } from './MemorySettings';

/**
 * 设置 › 自动帮你做 › 记忆: whether the AIs remember at all, 记住这条？ after a conversation, the nightly 整理 (how its last
 * run went); and 管理记忆…, the memory itself in a window of its own (MemorySettings.tsx: the entries, the proposals of 整理,
 * 改动记录, 已归档), saying how many proposals wait there.
 */
export function MemorySwitches({ onManage }: { onManage(): void }) {
	const [on, setOn] = useState<boolean | null>(null);
	const [suggest, setSuggest] = useState<MemorySuggestShown | null>(null);
	const [dream, setDream] = useState<DreamShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const said = (text: string, error = false) => setStatus({ text, error });
	const failed = (error: unknown) => said(errorText(error, t('没能保存')), true);

	useEffect(() => {
		memoryState().then((state) => setOn(state.on), () => setOn(true));
		memorySuggest().then(setSuggest, () => {});
		memoryDream().then(setDream, () => {});
	}, []);

	const noModel = t('还没有便宜的模型（见这一页开头），先不做。');
	const waiting = dream?.proposals.length ?? 0;

	return (
		<div id="memory-switches" className="grid gap-1">
			<div className="grid gap-0.5">
				<Row id="memory-on" title={t('让 AI 记东西')} about={t('每个对话开头把记忆的目录和你的偏好带给 AI，告诉它记忆是干什么的；它觉得以后用得上的，自己记下来，对话里会出一张「记下了」，可以撤销。关了，AI 就不知道有记忆，也不往里写。')}>
					<Switch
						checked={on ?? true}
						disabled={on === null}
						aria-label={t('让 AI 记东西')}
						onCheckedChange={(value) => void saveMemoryState(value).then((state) => (setOn(state.on), said(state.on ? t('已打开：从下一句话起 AI 就知道记忆') : t('已关上：从下一句话起 AI 不再记'))), failed)}
					/>
				</Row>
				{suggest && (
					<Row id="memory-suggest" title={t('对话后问要不要记住偏好')} about={suggest.model ? t('你说了「以后都这样」的话，这一轮之后问一句「记住这条？」，点了才记进你的偏好。用 {service} 的 {model}，很便宜。', { service: suggest.model.service, model: suggest.model.model }) : noModel}>
						<Switch checked={suggest.on} aria-label={t('对话后问要不要记住偏好')} onCheckedChange={(value) => void saveMemorySuggest(value).then(setSuggest, failed)} />
					</Row>
				)}
				{dream && (
					<Row
						id="memory-dream"
						title={t('每天夜里整理记忆')}
						about={dream.model ? t('夜里 3 点左右拿当天的对话和最近改过的笔记把记忆过一遍：错的、过时的、重复的、该记的，还有从笔记里看出的你在做什么、怎么做，提成建议，每条附上对话或笔记里的原话；你同意了才改。用 {service} 的 {model}，很便宜。', { service: dream.model.service, model: dream.model.model }) : noModel}
						more={<span className={cn('mt-1 text-(length:--retainnote-fs-caption) text-muted-foreground', dream.lastRun?.status === 'failed' && !dream.running && 'text-destructive')}>{dream.running ? t('正在整理…') : dream.lastRun ? lastRunText(dream.lastRun) : t('还没有整理过。')}</span>}
					>
						<Switch checked={dream.on} aria-label={t('每天夜里整理记忆')} onCheckedChange={(value) => void saveMemoryDream(value).then(setDream, failed)} />
					</Row>
				)}
			</div>
			<div className="flex flex-wrap items-center gap-2 px-2 pt-1">
				<Button id="memory-manage" type="button" variant="outline" size="sm" onClick={onManage}>
					{t('管理记忆…')}
				</Button>
				<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{waiting ? t('整理有 {count} 条建议等你看', { count: waiting }) : t('看、改、归档、撤销 AI 记下的每一条')}</span>
			</div>
			<Status id="memory-switches-status" {...status} />
		</div>
	);
}

/** A setting: its name and what it does on the left, its switch on the right. */
export function Row({ id, title, about, more, children }: { id: string; title: string; about: string; more?: ReactNode; children: ReactNode }) {
	return (
		<div id={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3.5 rounded-sm px-2 py-2.5 hover:bg-(--retainnote-hover)">
			<div className="grid min-w-0 gap-0.5">
				<strong className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{title}</strong>
				<span className="text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{about}</span>
				{more}
			</div>
			<span className="pt-0.5">{children}</span>
		</div>
	);
}
