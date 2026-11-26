import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { localeSettings, saveLocale, type LocalesShown } from '../../api/client';
import { Field } from './AiSettings';
import { errorText, Status } from './Frame';

/** 设置 › 语言: the RetainNote's, chosen among those there are, or the system's; the page loaded again in it. */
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
	return (
		<div className="grid gap-4">
			<Field label={t('语言')}>
				<NativeSelect id="retainnote-locale" className="w-full" value={chosen} onChange={(event) => choose(event.target.value)}>
					<NativeSelectOption value="system">{t('跟随系统')}</NativeSelectOption>
					{shown.locales.map((entry) => (
						<NativeSelectOption key={entry.id} value={entry.id}>
							{entry.name}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			<Status id="locale-status" {...status} />
		</div>
	);
}
