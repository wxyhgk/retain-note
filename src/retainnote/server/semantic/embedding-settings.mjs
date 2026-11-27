import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * 设置 › AI › 按意思搜: the vector model the notes are indexed with, any service speaking OpenAI's `/embeddings` (a local
 * Ollama's bge-m3, SiliconFlow…): `embeddings` in the RetainNote's settings (.retainnote-settings.json), out of git with the
 * rest of them. The key stays on this machine; the page is told only whether there is one.
 */
export class EmbeddingSettings {
	/** @param {string} settingsFile the RetainNote's settings */
	constructor(settingsFile) {
		this.settingsFile = settingsFile;
	}

	/** @returns {Promise<{ baseUrl: string, model: string, apiKey: string, configured: boolean }>} */
	async config() {
		const saved = (await readSettings(this.settingsFile)).embeddings ?? {};
		const text = (value) => (typeof value === 'string' ? value.trim() : '');
		const config = { baseUrl: text(saved.baseUrl), model: text(saved.model), apiKey: text(saved.apiKey) };
		return { ...config, configured: Boolean(config.baseUrl && config.model) };
	}

	/** What the page may see: the settings without the key. */
	async shown() {
		const { apiKey, ...config } = await this.config();
		return { ...config, keySaved: Boolean(apiKey) };
	}

	/**
	 * Changes what is given; `apiKey: ''` forgets the saved key, and leaving it out keeps it.
	 * @param {{ baseUrl?: string, model?: string, apiKey?: string }} change
	 */
	async set(change) {
		const fail = (message) => Object.assign(new Error(message), { statusCode: 400 });
		if (!change || typeof change !== 'object') throw fail(t('要给出设置'));
		for (const key of ['baseUrl', 'model', 'apiKey']) {
			if (change[key] !== undefined && typeof change[key] !== 'string') throw fail(t('{key} 要是文字', { key }));
		}
		if (change.baseUrl?.trim() && !/^https?:\/\/\S+$/u.test(change.baseUrl.trim())) throw fail(t('接口地址要以 http:// 或 https:// 开头'));
		await updateSettings(this.settingsFile, (settings) => {
			const embeddings = { ...settings.embeddings };
			for (const key of ['baseUrl', 'model', 'apiKey']) {
				if (change[key] === undefined) continue;
				const value = change[key].trim();
				if (value) embeddings[key] = value;
				else delete embeddings[key];
			}
			return { ...settings, embeddings };
		});
		return this.shown();
	}
}
