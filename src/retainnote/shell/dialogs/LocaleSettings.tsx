import { useEffect, useState } from 'react';
import { Languages } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { localeSettings, saveLocale, type LocalesShown } from '../../api/client';
import { errorText, Status } from './Frame';
import { IconTile } from './settings-parts';

/** 设置 › 通用 › 语言, a line at the top: the RetainNote's, chosen among those there are, or the system's; the page loaded again in it. */
export function LocaleSettings() {
	const [shown, setShown] = useState<LocalesShown | null>(null);
	const [chosen, setChosen] = useState('system');
	const [status, setStatus] = useState({ text: '', error: false });
	useEffect(() => {
		localeSettings().then(
			(locales) => {
				setShown(locales);
				setChosen(locales.chosen);
			},
			(error: unknown) => setStatus({ text: errorText(error, t('读不到语言设置')), error: true }),
		);
	}, []);
	if (!shown) return <Status id="locale-status" {...status} />;
	// Chosen, it is the language at once (the page loaded again in it), as Notion's settings take effect without a 保存.
	const choose = (value: string) => {
		setChosen(value);
		setStatus({ text: t('正在切换…'), error: false });
		saveLocale(value).then(
			() => window.location.reload(),
			(error: unknown) => setStatus({ text: errorText(error, t('没能保存')), error: true }),
		);
	};
	const options = [{ id: 'system', name: t('跟随系统') }, ...shown.locales.map((entry) => ({ id: entry.id, name: entry.name }))];
	return (
		<div className="grid gap-2.5">
			<div className="flex flex-wrap items-start gap-2.5">
				<IconTile icon={Languages} />
				<div className="grid min-w-0 flex-1 gap-0.5">
					<span className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{t('语言')}</span>
					<span className="text-pretty text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">{t('RetainNote 界面和提示用的语言，选了马上生效。')}</span>
				</div>
				<div id="retainnote-locale" role="radiogroup" aria-label={t('语言')} className="flex flex-none flex-wrap gap-1 rounded-lg bg-(--retainnote-fill) p-1">
					{options.map((entry) => (
						<button
							key={entry.id}
							type="button"
							role="radio"
							aria-checked={chosen === entry.id}
							className={cn('rounded-md px-2.5 py-1 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:text-foreground', chosen === entry.id && 'bg-background font-medium text-foreground shadow-sm')}
							onClick={() => choose(entry.id)}
						>
							{entry.name}
						</button>
					))}
				</div>
			</div>
			{status.text && <Status id="locale-status" {...status} />}
		</div>
	);
}
