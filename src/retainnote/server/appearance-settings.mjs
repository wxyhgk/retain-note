import { t } from '@blog/i18n/index.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { DEFAULT_TEXT_SIZE, isSeasonalThemeChoice, isSeasonalTouch, isTheme, isTextSize } from '../common/appearance-values.mjs';
import { refuse } from './refusal.mjs';

const EMPTY = { theme: 'system', textSize: DEFAULT_TEXT_SIZE, seasonalTouch: true, seasonalTheme: 'auto', revision: 0 };

function appearanceOf(settings) {
	const saved = settings.appearance;
	return {
		theme: isTheme(saved?.theme) ? saved.theme : EMPTY.theme,
		textSize: isTextSize(saved?.textSize) ? saved.textSize : EMPTY.textSize,
		seasonalTouch: isSeasonalTouch(saved?.seasonalTouch) ? saved.seasonalTouch : EMPTY.seasonalTouch,
		seasonalTheme: isSeasonalThemeChoice(saved?.seasonalTheme) ? saved.seasonalTheme : EMPTY.seasonalTheme,
		revision: Number.isSafeInteger(saved?.revision) && saved.revision > 0 ? saved.revision : 0,
	};
}

export class AppearanceSettings {
	#listeners;

	constructor(settingsFile, listeners = new Set()) {
		this.#listeners = listeners;
		this.settingsFile = settingsFile;
	}

	async shown() {
		return appearanceOf(await readSettings(this.settingsFile));
	}

	subscribe(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	async refresh() {
		const current = await this.shown();
		for (const listener of this.#listeners) listener(current);
	}

	async set(patch, { seed = false, expectedRevision } = {}) {
		if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw refuse(400, t('外观设置无效'));
		const keys = Object.keys(patch);
		if (!keys.length || keys.some((key) => key !== 'theme' && key !== 'textSize' && key !== 'seasonalTouch' && key !== 'seasonalTheme')) throw refuse(400, t('外观设置无效'));
		if (keys.includes('theme') && !isTheme(patch.theme)) throw refuse(400, t('没有这种主题'));
		if (keys.includes('textSize') && !isTextSize(patch.textSize)) throw refuse(400, t('不支持这个正文字号'));
		if (keys.includes('seasonalTouch') && !isSeasonalTouch(patch.seasonalTouch)) throw refuse(400, t('季节动效开关无效'));
		if (keys.includes('seasonalTheme') && !isSeasonalThemeChoice(patch.seasonalTheme)) throw refuse(400, t('没有这种季节主题'));
		let before;
		let after;
		let fieldRevisions;
		await updateSettings(this.settingsFile, (settings) => {
			before = appearanceOf(settings);
			after = before;
			if (seed && before.revision > 0) return settings;
			const saved = settings.appearance?.fieldRevisions;
			fieldRevisions = { theme: saved?.theme ?? before.revision, textSize: saved?.textSize ?? before.revision, seasonalTouch: saved?.seasonalTouch ?? before.revision, seasonalTheme: saved?.seasonalTheme ?? before.revision };
			if (expectedRevision !== undefined && keys.some((key) => expectedRevision !== fieldRevisions[key])) {
				throw refuse(409, t('该设置已经被修改，请重新查看'));
			}
			if (!seed && keys.every((key) => before[key] === patch[key])) return settings;
			after = { ...before, ...patch, revision: before.revision + 1 };
			for (const key of keys) {
				if (before[key] !== after[key]) fieldRevisions[key] = after.revision;
			}
			return { ...settings, appearance: { ...after, fieldRevisions } };
		});
		if (after !== before) {
			for (const listener of this.#listeners) listener(after);
		}
		return { before, after, fieldRevisions };
	}
}
