import { t } from '@blog/i18n/index.mjs';
import { jsonOptions, request } from '../api/http';
import { isTextSize, isTheme } from './appearance-values.mjs';
import { createStore } from './create-store';
import { watchAppearance } from './disk-events';
import { setTheme, themeChoice, type ThemeChoice } from './theme';
import { setTextSize, textSize } from './text-size';
import { showToast } from './toast';

type Appearance = { theme: ThemeChoice; textSize: number; seasonalTouch: boolean; revision: number; canWrite: boolean };
const URL = '/api/retainnote/settings/appearance';
export const appearance = createStore<Appearance>({ theme: themeChoice(), textSize: textSize(), seasonalTouch: true, revision: 0, canWrite: false });

function accept(value: unknown): void {
	if (typeof value !== 'object' || !value) return;
	const next = value as Appearance;
	if (!isTheme(next.theme) || !isTextSize(next.textSize) || !Number.isSafeInteger(next.revision) || next.revision < 1 || next.revision < appearance.get().revision) return;
	setTheme(next.theme);
	setTextSize(next.textSize);
	appearance.set({ ...next, seasonalTouch: next.seasonalTouch !== false, canWrite: typeof next.canWrite === 'boolean' ? next.canWrite : appearance.get().canWrite });
}

export function followAppearance(): void {
	const refresh = () => void request<Appearance>(URL).then((saved) => {
		if (saved.revision > 0) return accept(saved);
		const { theme, textSize } = appearance.get();
		// Whichever desktop seeds first preserves the old browser-local values.
		return request<Appearance>(URL, jsonOptions('PUT', { seed: true, appearance: { theme, textSize } })).then(accept);
	}).catch(() => {});
	watchAppearance(accept, refresh);
	refresh();
}

let saving: Promise<void> = Promise.resolve();

export function changeAppearance(patch: Partial<Pick<Appearance, 'theme' | 'textSize' | 'seasonalTouch'>>): void {
	saving = saving.then(async () => {
		try {
			accept(await request<Appearance>(URL, jsonOptions('PUT', { appearance: patch })));
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能保存外观设置'), true);
		}
	});
}
