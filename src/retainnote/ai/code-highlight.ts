import { useEffect, useMemo, useState } from 'react';
import { LanguageDescription, type Language } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { classHighlighter, highlightCode } from '@lezer/highlight';

/**
 * A code block of an answer in its language's colours (ai-streamdown.tsx Code): its language read as the editor reads
 * it (CodeMirror's, @codemirror/language-data, loaded the first time it is met), its tokens Lezer's `tok-*` classes
 * (coloured by ai-prose.css). Plain until the language is there, and for a language not known, or code too long to
 * read again at each word as it streams in.
 */

/** A run of the code and its classes ('' for none). */
export type CodeToken = [text: string, classes: string];

/** Longer than this, left plain (read again as each word comes in). */
const MOST = 30_000;

/** Each language as found: null when there is none of that name; a promise while it loads. */
const found = new Map<string, Language | null | Promise<Language | null>>();

function languageNamed(name: string): Language | null | Promise<Language | null> {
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

/** `code` (in `name`, a fence's language) as its tokens once its language is loaded; null till then, or plain. */
export function useCodeTokens(name: string, code: string): CodeToken[] | null {
	const [language, setLanguage] = useState<Language | null>(() => {
		const now = name ? languageNamed(name) : null;
		return now instanceof Promise ? null : now;
	});
	useEffect(() => {
		const now = name ? languageNamed(name) : null;
		if (!(now instanceof Promise)) {
			setLanguage(now);
			return;
		}
		let live = true;
		void now.then((loaded) => live && setLanguage(loaded));
		return () => {
			live = false;
		};
	}, [name]);
	return useMemo(() => {
		if (!language || !code || code.length > MOST) return null;
		try {
			return codeTokens(language, code);
		} catch {
			return null;
		}
	}, [language, code]);
}
