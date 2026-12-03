import { LanguageDescription, type Language } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { classHighlighter, highlightCode } from '@lezer/highlight';

/** A run of the code and its classes ('' for none). */
export type CodeToken = [text: string, classes: string];

/** Longer than this, left plain (read again as each word comes in). */
export const ANSWER_CODE_LIMIT = 30_000;

/** Each language as found: null when there is none of that name; a promise while it loads. */
const found = new Map<string, Language | null | Promise<Language | null>>();

export function languageNamed(name: string): Language | null | Promise<Language | null> {
	const key = name.toLowerCase();
	const known = found.get(key);
	if (known !== undefined) return known;
	const description = LanguageDescription.matchLanguageName(languages, key, false);
	if (!description) {
		found.set(key, null);
		return null;
	}
	const loading = description.load().then(
		(support) => {
			found.set(key, support.language);
			return support.language;
		},
		() => {
			found.set(key, null);
			return null;
		},
	);
	found.set(key, loading);
	return loading;
}

/** `code` as runs of its tokens, read by `language`'s parser. */
export function codeTokens(language: Language, code: string): CodeToken[] {
	const tokens: CodeToken[] = [];
	highlightCode(
		code,
		language.parser.parse(code),
		classHighlighter,
		(text, classes) => tokens.push([text, classes]),
		() => tokens.push(['\n', '']),
	);
	return tokens;
}
