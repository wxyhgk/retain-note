import { useEffect, useState, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { Switch } from '@retainnote/ui/switch';
import { runTidy, saveTidy, stopTidy, tidyShown, type TidyRun, type TidyShown } from '../../api/chat-tidy';
import { errorText, Status } from './Frame';

/** While 现在整理 goes on, how often it is asked how far it is. */
const RUNNING_EVERY = 1500;

/** Why there is no model, in words. */
function noModel(why: TidyShown['why']): string {
	if (why === 'not-local') return t('测试服务器只问本机的模型，不会去问真的服务。');
	return t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），没有就什么都不做。');
}

/** How 现在整理 went (or goes), in a line. */
function runLine(run: TidyRun | null): string {
	if (!run) return t('还没有整理过。');
	if (run.state === 'running') return t('正在整理：{done} / {total}', { done: run.done, total: run.total });
	if (!run.total) return t('上次：没有要整理的对话，都整理过了。');
	const did = [
		t('起了 {count} 个标题', { count: run.titled }),
		t('放好 {count} 个', { count: run.filed }),
		...(run.suggested ? [t('建议放的 {count} 个在等你点头', { count: run.suggested })] : []),
		...(run.made ? [t('新建 {count} 个文件夹', { count: run.made })] : []),
	].join(t('，'));
	if (run.state === 'stopped') return t('上次停在 {done} / {total}：{did}。再点会接着整理剩下的。', { done: run.done, total: run.total, did });
	if (run.state === 'failed') return t('上次没做完（{done} / {total}）：{did}。', { done: run.done, total: run.total, did });
	return t('上次整理了 {total} 个对话：{did}。', { total: run.total, did });
}

/**
 * 设置 › AI › 对话整理 (server/ai/chat-filing.mjs): 自动起标题, 自动归类 (直接放 or 先问我), 30 天没动自动归档, each on or
 * off; the model it asks or why none; 现在整理所有对话 with its progress and what it did; the last error in red.
 */
export function ChatTidySettings() {
	const [shown, setShown] = useState<TidyShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const failed = (error: unknown, fallback: string) => setStatus({ text: errorText(error, fallback), error: true });

	useEffect(() => {
		tidyShown().then(setShown, (error: unknown) => failed(error, t('读不到对话整理的设置')));
	}, []);

	// Going on: asked again till it is over.
	useEffect(() => {
		if (!shown?.running) return;
		const timer = window.setTimeout(() => void tidyShown().then(setShown, () => {}), RUNNING_EVERY);
		return () => window.clearTimeout(timer);
	}, [shown]);

	const change = (next: Parameters<typeof saveTidy>[0]) =>
		void saveTidy(next).then(
			(saved) => (setShown(saved), setStatus({ text: t('已保存'), error: false })),
			(error: unknown) => failed(error, t('没能保存')),
		);

	if (!shown) return <Status id="chat-tidy-status" {...status} />;
	const using = shown.model ? t('用 {service} 的 {model}，很便宜；只读对话里你问的话、最后一个回答和文章标题。', { service: shown.model.service, model: shown.model.model }) : noModel(shown.why);
	const run = shown.run;
	const lastError = shown.lastError && (!run || run.state !== 'running') ? shown.lastError : null;

	return (
		<div id="chat-tidy-settings" className="grid gap-5">
			<section className="grid gap-1">
				<p id="chat-tidy-model" className={cn('px-2 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground', !shown.model && 'text-foreground')}>
					{using}
				</p>
				<Row id="chat-tidy-title" title={t('自动起标题')} about={t('对话停下半小时后，起一个一眼能认出来的标题（像「HF 推导：SCF 收敛问题」）。你自己改过名字的不动；AI 起的你随时能改。')}>
					<Switch checked={shown.title} aria-label={t('自动起标题')} onCheckedChange={(title) => change({ title })} />
				</Row>
				<Row id="chat-tidy-file" title={t('自动归类')} about={t('同时放进最合适的文件夹，没有合适的就新建一个（一天最多几个）。直接放的标着「AI 放的」，一点就撤销；你自己放的从不挪。')}>
					<Switch checked={shown.file} aria-label={t('自动归类')} onCheckedChange={(file) => change({ file })} />
				</Row>
				{shown.file && (
					<label className="flex items-center gap-2 px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
						{t('归类时')}
						<NativeSelect id="chat-tidy-mode" size="sm" value={shown.mode} onChange={(event) => change({ mode: event.target.value as TidyShown['mode'] })}>
							<NativeSelectOption value="move">{t('直接放')}</NativeSelectOption>
							<NativeSelectOption value="ask">{t('先问我')}</NativeSelectOption>
						</NativeSelect>
					</label>
				)}
				<Row id="chat-tidy-archive" title={t('30 天没动自动归档')} about={t('每天一次，把 30 天没说过话的对话归档（置顶的、在置顶文件夹里的、你自己放的除外），能撤销。')}>
					<Switch checked={shown.archive} aria-label={t('30 天没动自动归档')} onCheckedChange={(archive) => change({ archive })} />
				</Row>
			</section>

			<section className="grid gap-2 border-t border-border pt-5">
				<div className="flex flex-wrap items-center gap-2 px-2">
					<span className="grid min-w-0 flex-1 gap-0.5">
						<strong className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{t('现在整理所有对话')}</strong>
						<span id="chat-tidy-run-line" className={cn('text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground', run?.state === 'failed' && 'is-error text-destructive')}>
							{runLine(run)}
						</span>
					</span>
					{shown.running ? (
						<Button id="chat-tidy-stop" type="button" variant="outline" size="sm" className="h-7 px-2.5 text-(length:--retainnote-fs-caption)" onClick={() => void stopTidy().then(setShown, (error: unknown) => failed(error, t('没能停下')))}>
							{t('停下')}
						</Button>
					) : (
						<Button id="chat-tidy-run" type="button" variant="outline" size="sm" className="h-7 px-2.5 text-(length:--retainnote-fs-caption)" disabled={!shown.model || (!shown.title && !shown.file)} onClick={() => void runTidy().then(setShown, (error: unknown) => failed(error, t('没能开始')))}>
							{t('现在整理')}
						</Button>
					)}
				</div>
				{shown.running && run && (
					<div className="mx-2 h-1 overflow-hidden rounded-full bg-accent" role="progressbar" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done}>
						<div className="h-full bg-foreground transition-[width]" style={{ width: `${run.total ? Math.round((run.done / run.total) * 100) : 0}%` }} />
					</div>
				)}
				<p className="px-2 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('把还没整理过的对话一个一个交给模型：起标题、归类（按上面的设置）。一个一个来，中间停一下；停下后再点会接着整理剩下的。')}</p>
				{lastError && (
					<p id="chat-tidy-error" className="is-error px-2 text-(length:--retainnote-fs-caption) leading-normal text-destructive">
						{t('最近一次出错：{error}', { error: lastError.text })}
					</p>
				)}
			</section>
			<Status id="chat-tidy-status" {...status} />
		</div>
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
