import { setLocale } from './index.mjs';
import { registerLocales } from './locales/index.mjs';

/**
 * The page's language, as the server drew it (`<html data-retainnote-locale>`, the RetainNote's setting or the browser's):
 * the words from now on, and the cookie each request carries for the server to answer in it.
 */
export function usePageLocale(): string {
	registerLocales();
	const spoken = document.documentElement.dataset.retainnoteLocale || document.documentElement.lang || 'zh-CN';
	setLocale(spoken);
	document.cookie = `retainnote-locale=${encodeURIComponent(spoken)}; path=/; SameSite=Strict`;
	return spoken;
}
