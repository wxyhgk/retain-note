import { ALargeSmall, Check, Monitor, Moon, Shirt, Snowflake, Sun, type LucideIcon } from '../../icons/index.ts';
import type { ComponentProps, KeyboardEvent } from 'react';
import { RadioGroup } from 'radix-ui';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { appearance, changeAppearance, type SeasonalThemeChoice } from '../../common/appearance';
import { useStore } from '../../common/store';
import type { ThemeChoice } from '../../common/theme';
import { DEFAULT_TEXT_SIZE, TEXT_SIZES } from '../../common/text-size';
import { Switch } from '@retainnote/ui/switch';
import { SettingRow, SettingsGroup } from './settings-parts';

// Radix defers arrow focus. A short keypress can end before focus arrives,
// leaving focus and selection on different buttons. Move both on keydown.
function selectChoice(event: KeyboardEvent<HTMLDivElement>) {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
	const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:enabled'));
	const index = choices.indexOf(event.target as HTMLButtonElement);
	if (index < 0) return;
	let next: number;
	switch (event.key) {
		case 'ArrowLeft': case 'ArrowUp': next = index - 1; break;
		case 'ArrowRight': case 'ArrowDown': next = index + 1; break;
		case 'Home': next = 0; break;
		case 'End': next = choices.length - 1; break;
		default: return;
	}
	event.preventDefault();
	event.stopPropagation();
	const choice = choices[(next + choices.length) % choices.length];
	choice.focus();
	choice.click();
}

function AppearanceGroup(props: ComponentProps<typeof RadioGroup.Root>) {
	return <RadioGroup.Root {...props} onKeyDownCapture={selectChoice} />;
}

/** What a page looks like in each, small: its sidebar, a title and two lines of text (the theme's own colours, whatever is shown now). */
function Look({ theme }: { theme: 'light' | 'dark' }) {
	return (
		<span data-preview-theme={theme} className="appearance-preview flex h-full min-w-0 flex-1">
			<span className="w-1/4 flex-none" />
			<span className="grid flex-1 content-start gap-1 p-2">
				<span className="h-1.5 w-3/5 rounded-[1px] bg-current opacity-60" />
				<span className="h-1 w-full rounded-[1px] bg-current opacity-20" />
				<span className="h-1 w-4/5 rounded-[1px] bg-current opacity-20" />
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
		<div className="appearance-settings flex min-w-0 flex-col gap-3">
			{!canWrite && <p role="status" className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('其他设备访问只能查看外观设置，请在 RetainNote 桌面端修改。')}</p>}
			<AppearanceGroup className="appearance-choices grid grid-cols-3 gap-2" aria-label={t('外观')}
				value={chosen} disabled={!canWrite} onValueChange={theme => changeAppearance({ theme: theme as ThemeChoice })}>
				{choices.map((choice) => (
					<RadioGroup.Item
						key={choice.id}
						value={choice.id}
						data-theme-choice={choice.id}
						className={cn(
							'relative grid min-w-0 gap-2 rounded-lg border border-input p-2 text-(length:--retainnote-fs-ui) text-muted-foreground',
							chosen === choice.id && 'border-foreground font-medium text-foreground ring-1 ring-foreground',
						)}
					>
						<Preview theme={choice.id} />
						<RadioGroup.Indicator className="absolute right-3 top-3 grid size-4 place-items-center rounded-xs bg-primary bg-(image:--retainnote-key-main) text-primary-foreground shadow-(--retainnote-key-main-edge)">
							<Check className="size-3" aria-hidden />
						</RadioGroup.Indicator>
						<span className="flex items-center justify-center gap-1">
							<choice.icon aria-hidden className="size-(--retainnote-icon-sm)" />
							{choice.label}
						</span>
					</RadioGroup.Item>
				))}
			</AppearanceGroup>
			<SettingsGroup>
				<SettingRow icon={ALargeSmall} title={t('正文字号')}>
					<AppearanceGroup className="appearance-choices flex flex-wrap justify-end gap-1" aria-label={t('正文字号')}
						value={String(size)} disabled={!canWrite} onValueChange={text => changeAppearance({ textSize: Number(text) })}>
						{TEXT_SIZES.map((each) => (
							<RadioGroup.Item
								key={each}
								value={String(each)}
								data-text-size={each}
								aria-label={each === DEFAULT_TEXT_SIZE ? t('{size}（默认）', { size: each }) : String(each)}
								title={each === DEFAULT_TEXT_SIZE ? t('{size}（默认）', { size: each }) : undefined}
								className={cn(
									'relative grid h-8 min-w-8 place-items-center rounded-md border border-transparent px-1 leading-none text-muted-foreground',
									size === each && 'border-input bg-background bg-(image:--retainnote-key) font-medium text-foreground shadow-(--retainnote-key-edge)',
								)}
								style={{ fontSize: Math.min(each, 18) }}
							>
								{each}
								{each === DEFAULT_TEXT_SIZE && <span aria-hidden className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current opacity-60" />}
							</RadioGroup.Item>
						))}
					</AppearanceGroup>
				</SettingRow>
				<SettingRow icon={Snowflake} title={t('季节动效')} hint={t('AI 输入框的积雪随上下文用量加厚，打字时霜花消退。')}>
					<Switch checked={seasonalTouch} disabled={!canWrite} aria-label={t('季节动效')} onCheckedChange={(on) => changeAppearance({ seasonalTouch: on })} />
				</SettingRow>
				<SettingRow icon={Shirt} title={t('季节主题')} hint={t('跟日期时，12 月显示雪景，冬至和圣诞节自动换景。手动选择后全年使用。')}>
					<AppearanceGroup className="appearance-choices flex flex-wrap justify-end gap-1" aria-label={t('季节主题')}
						value={seasonalTheme} disabled={!canWrite || !seasonalTouch}
						onValueChange={value => changeAppearance({ seasonalTheme: value as SeasonalThemeChoice })}>
						{([
							{ id: 'auto' as SeasonalThemeChoice, label: t('跟日期') },
							{ id: 'snow' as SeasonalThemeChoice, label: t('原版雪') },
							{ id: 'winter' as SeasonalThemeChoice, label: t('冬至') },
							{ id: 'christmas' as SeasonalThemeChoice, label: t('圣诞') },
						]).map((choice) => (
							<RadioGroup.Item
								key={choice.id}
								value={choice.id}
								data-seasonal-theme={choice.id}
								className={cn(
									'grid h-8 place-items-center rounded-md border border-transparent px-2 leading-none text-muted-foreground',
									seasonalTheme === choice.id && 'border-input bg-background bg-(image:--retainnote-key) font-medium text-foreground shadow-(--retainnote-key-edge)',
								)}
							>
								{choice.label}
							</RadioGroup.Item>
						))}
					</AppearanceGroup>
				</SettingRow>
			</SettingsGroup>
			<div className="rounded-lg border border-border bg-background px-3 py-2">
				<p className="leading-(--retainnote-lh-text)" style={{ fontSize: size }}>
					{t('沿河慢走，记下今天的风和树影。')}
				</p>
			</div>
		</div>
	);
}
