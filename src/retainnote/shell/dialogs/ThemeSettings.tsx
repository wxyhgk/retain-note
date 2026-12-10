import { ALargeSmall, Monitor, Moon, Shirt, Snowflake, Sun, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { appearance, changeAppearance, type SeasonalThemeChoice } from '../../common/appearance';
import { useStore } from '../../common/store';
import type { ThemeChoice } from '../../common/theme';
import { DEFAULT_TEXT_SIZE, TEXT_SIZES } from '../../common/text-size';
import { Switch } from '@retainnote/ui/switch';
import { SettingRow, SettingsGroup } from './settings-parts';

/** What a page looks like in each, small: its sidebar, a title and two lines of text (the theme's own colours, whatever is shown now). */
const LOOKS: Record<'light' | 'dark', { page: string; side: string; ink: string; line: string }> = {
	light: { page: '#ffffff', side: '#f8f8f7', ink: 'rgba(55, 53, 47, 0.55)', line: 'rgba(55, 53, 47, 0.16)' },
	dark: { page: '#191919', side: '#202020', ink: 'rgba(255, 255, 255, 0.6)', line: 'rgba(255, 255, 255, 0.16)' },
};

function Look({ theme }: { theme: 'light' | 'dark' }) {
	const look = LOOKS[theme];
	return (
		<span className="flex h-full min-w-0 flex-1" style={{ background: look.page }}>
			<span className="w-1/4 flex-none" style={{ background: look.side }} />
			<span className="grid flex-1 content-start gap-1 p-2">
				<span className="h-1.5 w-3/5 rounded-full" style={{ background: look.ink }} />
				<span className="h-1 w-full rounded-full" style={{ background: look.line }} />
				<span className="h-1 w-4/5 rounded-full" style={{ background: look.line }} />
			</span>
		</span>
	);
}

/** A choice of 外观 as it looks: the system's half light, half dark. */
function Preview({ theme }: { theme: ThemeChoice }) {
	return (
		<span aria-hidden className="flex h-14 w-full overflow-hidden rounded-md border border-border">
			{theme === 'system' ? (
				<>
					<Look theme="light" />
					<Look theme="dark" />
				</>
			) : (
				<Look theme={theme} />
			)}
		</span>
	);
}

/** 设置 › 通用 › 外观: light, dark, or the system's (followed as it changes), each shown as it looks; the article's text size, each in its size; shown at once. */
export function ThemeSettings() {
	const { theme: chosen, textSize: size, seasonalTouch, seasonalTheme, canWrite } = useStore(appearance);
	const choices: Array<{ id: ThemeChoice; label: string; icon: LucideIcon }> = [
		{ id: 'system', label: t('跟随系统'), icon: Monitor },
		{ id: 'light', label: t('亮色'), icon: Sun },
		{ id: 'dark', label: t('暗色'), icon: Moon },
	];
	return (
		<div className="flex flex-col gap-4">
			{!canWrite && <p role="status" className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('其他设备访问只能查看外观设置，请在 RetainNote 桌面端修改。')}</p>}
			<div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('外观')}>
				{choices.map((choice) => (
					<button
						key={choice.id}
						type="button"
						role="radio"
						data-theme-choice={choice.id}
						aria-checked={chosen === choice.id}
						disabled={!canWrite}
						className={cn(
							'grid gap-1.5 rounded-lg border border-input p-1.5 pb-1 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover)',
							chosen === choice.id && 'border-foreground font-medium text-foreground',
						)}
						onClick={() => changeAppearance({ theme: choice.id })}
					>
						<Preview theme={choice.id} />
						<span className="flex items-center justify-center gap-1.5">
							<choice.icon aria-hidden className="size-(--retainnote-icon-sm)" />
							{choice.label}
						</span>
					</button>
				))}
			</div>
			<SettingsGroup>
				<SettingRow icon={ALargeSmall} title={t('正文字号')} about={t('只改页面正文的字；整个窗口一起放大缩小用 ⌘= 和 ⌘-（Mac 应用里），⌘0 还原。')}>
					<div className="flex flex-wrap justify-end gap-1" role="radiogroup" aria-label={t('正文字号')}>
						{TEXT_SIZES.map((each) => (
							<button
								key={each}
								type="button"
								role="radio"
								data-text-size={each}
								aria-checked={size === each}
								aria-label={each === DEFAULT_TEXT_SIZE ? t('{size}（默认）', { size: each }) : String(each)}
								title={each === DEFAULT_TEXT_SIZE ? t('{size}（默认）', { size: each }) : undefined}
								disabled={!canWrite}
								className={cn(
									'relative grid h-8 min-w-8 place-items-center rounded-md border border-transparent px-1.5 leading-none text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover)',
									size === each && 'border-foreground bg-background font-medium text-foreground',
								)}
								style={{ fontSize: Math.min(each, 18) }}
								onClick={() => changeAppearance({ textSize: each })}
							>
								{each}
								{each === DEFAULT_TEXT_SIZE && <span aria-hidden className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current opacity-60" />}
							</button>
						))}
					</div>
				</SettingRow>
				<SettingRow icon={Snowflake} title={t('季节动效')} about={t('冬天给 AI 输入框加一层随上下文用量变厚的积雪和随打字退场的窗角霜花（悬停输入框上方点「藏起雪景」也关同一个开关）。')}>
					<Switch checked={seasonalTouch} disabled={!canWrite} aria-label={t('季节动效')} onCheckedChange={(on) => changeAppearance({ seasonalTouch: on })} />
				</SettingRow>
				<SettingRow icon={Shirt} title={t('季节主题（换装）')} about={t('跟日期：12 月是雪，21–23 日冬至、25 日圣诞；选中一套主题就常年穿它（仍受上面开关控制）。')}>
					<div className="flex flex-wrap justify-end gap-1" role="radiogroup" aria-label={t('季节主题')}>
						{([
							{ id: 'auto' as SeasonalThemeChoice, label: t('跟日期') },
							{ id: 'snow' as SeasonalThemeChoice, label: t('原版雪') },
							{ id: 'winter' as SeasonalThemeChoice, label: t('冬至') },
							{ id: 'christmas' as SeasonalThemeChoice, label: t('圣诞') },
						]).map((choice) => (
							<button
								key={choice.id}
								type="button"
								role="radio"
								data-seasonal-theme={choice.id}
								aria-checked={seasonalTheme === choice.id}
								disabled={!canWrite || !seasonalTouch}
								className={cn(
									'grid h-8 place-items-center rounded-md border border-transparent px-1.5 leading-none text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover)',
									seasonalTheme === choice.id && 'border-foreground bg-background font-medium text-foreground',
								)}
								onClick={() => changeAppearance({ seasonalTheme: choice.id })}
							>
								{choice.label}
							</button>
						))}
					</div>
				</SettingRow>
			</SettingsGroup>
			<div className="rounded-lg border border-border bg-background p-4">
				<p className="leading-(--retainnote-lh-text)" style={{ fontSize: size }}>
					{t('用 B3LYP 算的一组构象，ΔG = ΔH − TΔS。这一行跟着上面选的字号变。')}
				</p>
			</div>
		</div>
	);
}
