import { keep, kept } from './kept';

/**
 * 设置 › 编辑: how typing in the article is helped (the editor's smart typing, @blog/editor-kit/typing): brackets and
 * quotes paired (on unless turned off), a space put between Chinese and Latin as typed (off unless asked). Kept in this
 * browser; read at each key, so a change is at once in every editor open.
 */
export type TypingSettings = { pairs: boolean; autoSpace: boolean };

const KEY = 'retainnote.typing';

export const TYPING_DEFAULTS: TypingSettings = { pairs: true, autoSpace: false };

export function typingSettings(): TypingSettings {
	const stored = kept<Partial<TypingSettings>>(KEY, {}, (value) => typeof value === 'object' && !Array.isArray(value));
	return {
		pairs: typeof stored.pairs === 'boolean' ? stored.pairs : TYPING_DEFAULTS.pairs,
		autoSpace: typeof stored.autoSpace === 'boolean' ? stored.autoSpace : TYPING_DEFAULTS.autoSpace,
	};
}

export function setTypingSettings(change: Partial<TypingSettings>): TypingSettings {
	const next = { ...typingSettings(), ...change };
	keep(KEY, next);
	return next;
}
