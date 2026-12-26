import { useEffect, useState } from 'react';
import { ChevronRight, Copy, Trash2 } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { clearPageErrors, pageErrors, type PageError } from '../../api/upkeep';
import { timeAgo } from '../../common/time-ago';
import { errorText, Status } from './Frame';
import { Hint, StateIcon } from './settings-parts';
import { askConfirm } from './Confirm';

const KINDS = (): Record<PageError['kind'], string> => ({
	error: t('出错'),
	rejection: t('没人处理的失败'),
	react: t('一块界面不显示了'),
	start: t('没能启动完'),
});

/** One error as text, for the clipboard (to hand to an AI, or to look at elsewhere). */
export function errorAsText(error: PageError): string {
	return [
		`${error.message}`,
		`${KINDS()[error.kind] ?? error.kind} · ${error.where || '—'} · ×${error.count} · ${error.first} → ${error.last}`,
		error.page ? `${t('页面')}: ${error.page}` : '',
		error.agent ? `${t('浏览器')}: ${error.agent}` : '',
		error.stack,
	]
		.filter(Boolean)
		.join('\n');
}

/**
 * 设置 › 诊断 › 出错记录: what went wrong in RetainNote's pages that nothing caught (page/early-watch.mjs,
 * common/page-errors.ts), the latest first, the same one counted; each opened to its stack. 复制全部 (to hand to an AI),
 * 清空.
 */
export function ErrorsSettings() {
	const [errors, setErrors] = useState<PageError[] | null>(null);
	const [open, setOpen] = useState<string | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const load = () =>
		pageErrors().then(
			(list) => setErrors(list),
			(error: unknown) => setStatus({ text: errorText(error, t('读不到出错记录')), error: true }),
		);
	useEffect(() => void load(), []);

	async function copyAll(): Promise<void> {
		if (!errors?.length) return;
		try {
			await navigator.clipboard.writeText(errors.map(errorAsText).join('\n\n----\n\n'));
			setStatus({ text: t('复制了 {count} 条', { count: errors.length }), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能复制')), error: true });
		}
	}

	async function clear(): Promise<void> {
		if (!(await askConfirm(t('清空出错记录？'), t('清空')))) return;
		try {
			await clearPageErrors();
			setStatus({ text: t('清空了'), error: false });
			await load();
		} catch (error) {
			setStatus({ text: errorText(error, t('没能清空')), error: true });
		}
	}

	const kinds = KINDS();
	return (
		<div id="errors-settings" className="flex flex-col gap-4">
			<div className="flex items-center gap-2">
				<p className="flex flex-1 items-center gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">
					{errors && <StateIcon tone={errors.length ? 'todo' : 'ok'} />}
					{errors ? t('{count} 条', { count: errors.length }) : t('正在读…')}
					<Hint text={t('最近的在前；同一个错再出现只记次数。最多留 100 条。')} />
				</p>
				<Button type="button" variant="outline" size="xs" className="gap-1" disabled={!errors?.length} onClick={() => void copyAll()}>
					<Copy aria-hidden className="size-3" />
					{t('复制全部')}
				</Button>
				<Button type="button" variant="outline" size="xs" className="gap-1" disabled={!errors?.length} onClick={() => void clear()}>
					<Trash2 aria-hidden className="size-3" />
					{t('清空')}
				</Button>
			</div>
			<ul id="errors-list" className="grid gap-1">
				{errors?.map((error) => {
					const opened = open === error.key;
					return (
						<li key={error.key} className="page-error rounded-md border border-border">
							<button type="button" aria-expanded={opened} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-(--retainnote-hover)" onClick={() => setOpen(opened ? null : error.key)}>
								<ChevronRight aria-hidden className={cn('mt-0.5 size-3.5 flex-none text-muted-foreground transition-transform', opened && 'rotate-90')} />
								<span className="grid min-w-0 flex-1 gap-0.5">
									<span className={cn('page-error-message font-mono text-(length:--retainnote-fs-caption) text-foreground', !opened && 'truncate')}>{error.message}</span>
									<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">
										{[kinds[error.kind] ?? error.kind, error.where, error.count > 1 ? t('{count} 次', { count: error.count }) : '', timeAgo(Date.parse(error.last))].filter(Boolean).join(' · ')}
									</span>
								</span>
							</button>
							{opened && (
								<div className="grid gap-1.5 border-t border-border px-3 py-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
									{error.page && <span>{t('页面')}：{error.page}</span>}
									<span>{t('第一次')}：{new Date(error.first).toLocaleString()}</span>
									{error.agent && <span className="break-all">{t('浏览器')}：{error.agent}</span>}
									{error.stack && <pre className="m-0 max-h-56 overflow-auto rounded-md border border-border bg-(--retainnote-card) p-2 whitespace-pre-wrap break-all font-mono text-(length:--retainnote-fs-caption) text-foreground">{error.stack}</pre>}
								</div>
							)}
						</li>
					);
				})}
				{errors?.length === 0 && <li className="px-2 py-6 text-center text-(length:--retainnote-fs-ui) text-muted-foreground">{t('没有出错记录。')}</li>}
			</ul>
			<Status id="errors-status" {...status} />
		</div>
	);
}
