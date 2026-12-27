import { useEffect, useState, useSyncExternalStore } from 'react';
import { Wrench } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { PluginStatus } from '@blog/kernel/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Switch } from '@retainnote/ui/switch';
import { setModEnabled, undoMod, type ModEntry } from '../../api/mods';
import { errorText, Status } from './Frame';
import { Hint, StateLine } from './settings-parts';

/** What 设置 › 插件 asks of the RetainNote's 改装 (mods.ts). */
export type ModsHost = {
	/** The mods as last listed, and following them (they change as the AI or the author changes them). */
	list(): readonly ModEntry[];
	watch(listener: () => void): () => void;
	/** How one is doing here: off, active, failed and why. */
	status(name: string): PluginStatus;
	/** Lists them again and puts them in as they are now. */
	refresh(): Promise<void>;
};

/** How a mod is doing, in words; `error` when it is not working. */
function stateOf(mod: ModEntry, status: PluginStatus): { text: string; tone: 'ok' | 'error' | 'off' } {
	if (!mod.enabled) return { text: t('已关闭'), tone: 'off' };
	if (mod.compile && !mod.compile.ok) return { text: t('编译出错：{error}', { error: mod.compile.errors[0]?.text ?? '' }), tone: 'error' };
	if (status.state === 'failed') return { text: t('出错，已关掉：{error}', { error: (status.error ?? '').split('\n')[0] }), tone: 'error' };
	if (status.state === 'waiting') return { text: t('在等它需要的服务（inject），没有启动'), tone: 'error' };
	if (status.state === 'off') return { text: t('还没载入'), tone: 'off' };
	return { text: t('运行中'), tone: 'ok' };
}

/**
 * 改装 in 设置 › 插件, apart from the plugins: the changes to the RetainNote itself (by an AI of its panel, or by hand),
 * kept in its own data, out of git and out of the notes; each on or off, how it is doing, its latest change undone.
 */
export function ModSettings({ host }: { host: ModsHost }) {
	const mods = useSyncExternalStore(host.watch, host.list, host.list);
	const [busy, setBusy] = useState<string | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	useEffect(() => {
		void host.refresh();
	}, []);

	async function act(name: string, work: () => Promise<unknown>, done: string): Promise<void> {
		setBusy(name);
		setStatus({ text: '', error: false });
		try {
			await work();
			await host.refresh();
			setStatus({ text: done, error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能改成')), error: true });
		} finally {
			setBusy(null);
		}
	}

	return (
		<section className="grid gap-1" aria-label={t('改装')} data-settings-card="mods">
			<h3 className="flex items-center gap-1 px-2 text-(length:--retainnote-fs-ui) font-medium">
				{t('改装')}
				<Hint text={t('AI（或你）对 RetainNote 自己界面的改动：按钮、卡片、文字、样式。存在 RetainNote 自己的数据里（代码旁边的 .retainnote-mods/，不进 git，也不在笔记里），改了马上生效；每次改动都是一个版本，可以撤销；出错的改装会被自动关掉。地址加 ?safe 打开时一个都不载入。')} />
			</h3>
			<ul id="mods-list" className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-(--retainnote-card)">
				{mods.map((mod) => {
					const state = stateOf(mod, host.status(mod.name));
					return (
						<li key={mod.name} className="mod-row flex min-h-11 items-center gap-3 px-3 py-2" data-mod={mod.name}>
							<Wrench aria-hidden className="size-(--retainnote-icon-md) flex-none text-muted-foreground" />
							<div className="grid min-w-0 flex-1 gap-0.5">
								<div className="flex min-w-0 items-center gap-2">
									<strong className="truncate font-mono text-(length:--retainnote-fs-ui) font-medium text-foreground">{mod.name}</strong>
									{mod.version !== null && <span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{t('第 {n} 版', { n: mod.version })}</span>}
								</div>
								{mod.description && (
									<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={mod.description}>
										{mod.description}
									</span>
								)}
							</div>
							<StateLine tone={state.tone} className="max-w-[36%] flex-none">
								<span className={cn('mod-state block truncate', state.tone === 'error' && 'is-error')} title={state.text}>
									{state.text}
								</span>
							</StateLine>
							<button
								type="button"
								className="mod-undo h-7 flex-none rounded-sm border border-border px-2 text-(length:--retainnote-fs-caption) text-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover) disabled:opacity-50"
								disabled={busy === mod.name}
								title={t('撤销上一次改动（再点一次往前撤）')}
								onClick={() => void act(mod.name, () => undoMod(mod.name), t('已撤销 {name} 的上一次改动', { name: mod.name }))}
							>
								{t('撤销')}
							</button>
							<Switch checked={mod.enabled} disabled={busy === mod.name} aria-label={t('启用改装 {name}', { name: mod.name })} onCheckedChange={(on) => void act(mod.name, () => setModEnabled(mod.name, on), on ? t('已打开 {name}', { name: mod.name }) : t('已关掉 {name}', { name: mod.name }))} />
						</li>
					);
				})}
				{mods.length === 0 && <li className="px-3 py-3.5 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有改装：在 AI 面板里让 AI 改 RetainNote 的界面，就会出现在这里')}</li>}
			</ul>
			<Status id="mods-status" {...status} />
		</section>
	);
}
