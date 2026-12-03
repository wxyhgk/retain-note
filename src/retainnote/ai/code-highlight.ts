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

/**
 * A code element already on the page (an answer the server drew, panel/ServerAnswer.tsx) put in `name`'s colours as
 * useCodeTokens colours one: its runs the same `tok-*` spans, its last line break dropped as Streamdown's is. Whether it
 * was (false: a language not known, too long, or the element gone meanwhile).
 */
export async function highlightCodeElement(code: HTMLElement, name: string): Promise<boolean> {
	const words = (code.textContent ?? '').replace(/\n$/u, '');
	if (!name || !words || words.length > MOST) return false;
	const language = await languageNamed(name);
	if (!language || !code.isConnected) return false;
	let tokens: CodeToken[];
	try {
		tokens = codeTokens(language, words);
	} catch {
		return false;
	}
	const runs = document.createDocumentFragment();
	for (const [text, classes] of tokens) {
		if (!classes) {
			runs.append(text);
			continue;
		}
		const span = document.createElement('span');
		span.className = classes;
		span.textContent = text;
		runs.append(span);
	}
	code.replaceChildren(runs);
	return true;
}

/** A file longer than this is shown plain (the file view, FileView.tsx: read once, not as it streams in). */
const FILE_MOST = 400_000;

/** Each file's language by its name, as found (null: none known); a promise while it loads. */
const byName = new Map<string, Language | null | Promise<Language | null>>();

function languageOfFile(name: string): Language | null | Promise<Language | null> {
	const key = name.toLowerCase();
	const known = byName.get(key);
	if (known !== undefined) return known;
	const description = LanguageDescription.matchFilename(languages, name);
	if (!description) {
		byName.set(key, null);
		return null;
	}
	const loading = description.load().then(
		(support) => {
			byName.set(key, support.language);
			return support.language;
		},
		() => {
			byName.set(key, null);
			return null;
		},
	);
	byName.set(key, loading);
	return loading;
}

/**
 * A file's text as its lines, each the runs of its tokens (its language found by its name, `a.py`, `Makefile`); each
 * line one plain run till the language is loaded, and for one not known or a file too long.
 */
export function useFileLines(name: string, code: string): CodeToken[][] {
	const [language, setLanguage] = useState<Language | null>(() => {
		const now = languageOfFile(name);
		return now instanceof Promise ? null : now;
	});
	useEffect(() => {
		const now = languageOfFile(name);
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
		const plain = () => code.split('\n').map((line): CodeToken[] => [[line, '']]);
		if (!language || code.length > FILE_MOST) return plain();
		try {
			const lines: CodeToken[][] = [[]];
			for (const token of codeTokens(language, code)) {
				if (token[0] === '\n' && !token[1]) lines.push([]);
				else lines.at(-1)!.push(token);
			}
			return lines;
		} catch {
			return plain();
		}
	}, [language, code]);
}
