import { t } from '@blog/i18n/index.mjs';
import { snapshotLabel } from './context-snapshot.ts';
import { terminalLines } from '../../panels/terminal-links.ts';

/** What a paste is called on its chip (and under what was said): lines from the terminal as which, else how many. */
export function pasteLabel(paste: string): string {
	const snapshot = snapshotLabel(paste);
	if (snapshot) return snapshot;
	const terminal = terminalLines(paste);
	if (terminal) return terminal.from === terminal.to ? t('终端 · 第 {line} 行', { line: terminal.to }) : t('终端 · 第 {from}–{to} 行', terminal);
	return t('已粘贴 {count} 行', { count: paste.replace(/\n+$/u, '').split('\n').length });
}
