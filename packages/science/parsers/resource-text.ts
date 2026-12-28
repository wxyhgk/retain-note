import { t } from '@blog/i18n/index.mjs';

/** The largest file of the article a block draws (`@file`): the page, the editor and preview_page all stop there. */
export const MAX_SCIENCE_FILE_BYTES = 8 * 1024 * 1024;

export function scienceFileTooLarge(): Error {
	return new Error(t('文件超过 {limit} MB，太大，没有画', { limit: MAX_SCIENCE_FILE_BYTES / 1024 / 1024 }));
}

/**
 * What a structure file says, from its bytes: UTF-8, or UTF-16 when it is marked so (Windows PowerShell's `>` writes
 * it); without its byte order mark, its lines ended by `\n`. Throws for one that is empty or is not text.
 */
export function scienceFileText(bytes: Uint8Array): string {
	const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
	const text = new TextDecoder(encoding).decode(bytes).replace(/\r\n?/gu, '\n');
	if (!text.trim()) throw new Error(t('文件是空的'));
	if (text.includes('\0')) throw new Error(t('这不是文本文件，读不出结构'));
	return text;
}
