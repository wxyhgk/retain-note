import { resolve } from 'node:path';

import { availableLocales, matchLocale, t } from '@blog/i18n/index.mjs';
import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { notesRoot } from './notes-root.mjs';
import { ownEnv, settingsFile } from './own-names.mjs';

/** The RetainNote's settings (out of git): in the notes' folder beside blog/ (notes-root.mjs), or beside the browser tests' copy of it. */
export function retainnoteSettingsFile(projectRoot) {
	return settingsFile(ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : notesRoot(projectRoot));
}

function chosenLocale(saved) {
	return typeof saved === 'string' && availableLocales().some((entry) => entry.id === saved) ? saved : 'system';
}

/**
 * The language the RetainNote speaks: `locale` in its settings, one of the languages there are (@blog/i18n), or `system`
 * (the default): the first of the browser's that there is.
 */
export class LocaleSettings {
	/** @param {string} settingsFile the RetainNote's settings (.retainnote-settings.json) */
	constructor(settingsFile) {
		this.settingsFile = settingsFile;
	}

	/** What is chosen: a language's id, or `system`. */
	async chosen() {
		return chosenLocale((await readSettings(this.settingsFile)).locale);
	}

	/** The language spoken, for a browser asking for these (its Accept-Language, in order). */
	async spoken(asked) {
		const chosen = await this.chosen();
		return chosen === 'system' ? matchLocale(asked) : chosen;
	}

	/** What is chosen and what there is to choose from. */
	async shown() {
		return { chosen: await this.chosen(), locales: availableLocales() };
	}

	/** `expected` guards an edit or undo against a concurrent change. */
	async set(choice, { expected } = {}) {
		if (choice !== 'system' && !availableLocales().some((entry) => entry.id === choice)) throw Object.assign(new Error(t('没有这种语言')), { statusCode: 400 });
		await updateSettings(this.settingsFile, (settings) => {
			if (expected !== undefined && chosenLocale(settings.locale) !== expected) {
				throw Object.assign(new Error(t('语言设置已被修改，请重新查看')), { statusCode: 409 });
			}
			const { locale: _, ...rest } = settings;
			return choice === 'system' ? rest : { ...rest, locale: choice };
		});
		return this.shown();
	}
}
