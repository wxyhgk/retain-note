import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { appearance, changeAppearance } from '../../common/appearance';
import { useStore } from '../../common/store';
import type { ThemeChoice } from '../../common/theme';
import { DEFAULT_TEXT_SIZE, TEXT_SIZES } from '../../common/text-size';

/** 设置 › 通用 › 外观: light, dark, or the system's (followed as it changes); the article's text size; shown at once. */
export function ThemeSettings() {
	const { theme: chosen, textSize: size, canWrite } = useStore(appearance);
	const choices: Array<{ id: ThemeChoice; label: string; icon: LucideIcon }> = [
		{ id: 'system', label: t('跟随系统'), icon: Monitor },
		{ id: 'light', label: t('亮色'), icon: Sun },
		{ id: 'dark', label: t('暗色'), icon: Moon },
	];
	return (
		<div className="flex flex-col gap-6">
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
							'flex h-20 flex-col items-center justify-center gap-2 rounded-lg border border-input text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors hover:bg-(--retainnote-hover)',
							chosen === choice.id && 'border-foreground font-medium text-foreground',
						)}
						onClick={() => changeAppearance({ theme: choice.id })}
					>
						<choice.icon aria-hidden className="size-4" />
						{choice.label}
					</button>
				))}
			</div>
			<section className="flex flex-col gap-2">
				<h3 className="text-(length:--retainnote-fs-ui) font-medium text-foreground">{t('正文字号')}</h3>
				<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('只改页面正文的字；整个窗口一起放大缩小用 ⌘= 和 ⌘-（Mac 应用里），⌘0 还原。')}</p>
				<div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('正文字号')}>
					{TEXT_SIZES.map((each) => (
						<button
							key={each}
							type="button"
							role="radio"
							data-text-size={each}
							aria-checked={size === each}
							disabled={!canWrite}
							className={cn(
								'h-8 min-w-12 rounded-md border border-input px-2 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors hover:bg-(--retainnote-hover)',
								size === each && 'border-foreground font-medium text-foreground',
							)}
							onClick={() => changeAppearance({ textSize: each })}
						>
							{each === DEFAULT_TEXT_SIZE ? t('{size}（默认）', { size: each }) : each}
						</button>
					))}
				</div>
			</section>
		</div>
	);
}
