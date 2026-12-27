import { useEffect, useState } from 'react';
import { BookmarkPlus, Brain, Library, MoonStar } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Switch } from '@retainnote/ui/switch';
import { memorySuggest, saveMemorySuggest, type MemorySuggestShown } from '../../api/client';
import { memoryDream, memoryState, saveMemoryDream, saveMemoryState, type DreamShown } from '../../api/memory';
import { errorText, Status } from './Frame';
import { lastRunText } from './MemorySettings';
import { SettingRow, SettingsGroup, StateLine } from './settings-parts';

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

	const dreamLine = dream ? (dream.running ? t('正在整理…') : dream.lastRun ? lastRunText(dream.lastRun) : t('还没有整理过。')) : '';
	const dreamTone = !dream ? 'off' : dream.running ? 'busy' : !dream.lastRun ? 'off' : dream.lastRun.status === 'failed' ? 'error' : 'ok';

	return (
		<div id="memory-switches" className="grid gap-2">
			<SettingsGroup>
				<SettingRow id="memory-on" icon={Brain} title={t('让 AI 记东西')} about={t('新对话会读取偏好和记忆目录。AI 新增的记忆可撤销。')}>
					<Switch
						checked={on ?? true}
						disabled={on === null}
						aria-label={t('让 AI 记东西')}
						onCheckedChange={(value) => void saveMemoryState(value).then((state) => (setOn(state.on), said(state.on ? t('已打开：从下一句话起 AI 就知道记忆') : t('已关上：从下一句话起 AI 不再记'))), failed)}
					/>
				</SettingRow>
				{suggest && (
					<SettingRow id="memory-suggest" icon={BookmarkPlus} title={t('对话后问要不要记住偏好')} about={suggest.model ? t('{service} · {model} 提取偏好，确认后保存。', { service: suggest.model.service, model: suggest.model.model }) : noModel}>
						<Switch checked={suggest.on} aria-label={t('对话后问要不要记住偏好')} onCheckedChange={(value) => void saveMemorySuggest(value).then(setSuggest, failed)} />
					</SettingRow>
				)}
				{dream && (
					<SettingRow
						id="memory-dream"
						icon={MoonStar}
						title={t('每天夜里整理记忆')}
						about={dream.model ? t('凌晨 3 点由 {service} · {model} 审阅当天对话和最近改过的笔记，确认后更新。', { service: dream.model.service, model: dream.model.model }) : noModel}
						more={
							<StateLine tone={dreamTone} className="max-w-full">
								<span className={cn('block truncate', dreamTone === 'error' && 'text-destructive')} title={dreamLine}>
									{dreamLine}
								</span>
							</StateLine>
						}
					>
						<Switch checked={dream.on} aria-label={t('每天夜里整理记忆')} onCheckedChange={(value) => void saveMemoryDream(value).then(setDream, failed)} />
					</SettingRow>
				)}
			</SettingsGroup>
			<div className="flex flex-wrap items-center gap-2">
				<Button id="memory-manage" type="button" variant="outline" size="sm" className="gap-1.5" title={t('看、改、归档、撤销 AI 记下的每一条')} onClick={onManage}>
					<Library aria-hidden className="size-(--retainnote-icon-sm)" />
					{t('管理记忆…')}
					{waiting > 0 && <span className="rounded-full bg-(--warning) px-1.5 text-(length:--retainnote-fs-caption) leading-[18px] font-medium text-background">{waiting}</span>}
				</Button>
				{waiting > 0 && <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('整理有 {count} 条建议等你看', { count: waiting })}</span>}
			</div>
			<Status id="memory-switches-status" {...status} />
		</div>
	);
}
