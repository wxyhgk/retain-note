import type { Text } from '@codemirror/state';
import { t } from '@blog/i18n/index.mjs';

// Inspired by Kettu src/renderer/src/features/files/file-quote.ts. Only the selection
// itself is quoted, including for a partially selected line and unsaved changes.
export const PASSAGE_LIMIT = 6000;

function ticks(text: string, minimum: number) {
	let width = minimum;
	for (const match of text.matchAll(/`+/gu)) width = Math.max(width, match[0].length + 1);
	return '`'.repeat(width);
}

function summary(text: string): string {
	const names = new Set<string>();
	for (const match of text.matchAll(/^[ \t]*(?:(?:export|async|public|static|pub)[ \t]+)*(?:class|function|def|fn|func|interface|struct|enum|type)[ \t]+([\w$]+)/gmu)) {
		names.add(match[1]!.slice(0, 70));
		if (names.size === 8) break;
	}
	const note = names.size ? t('已省略中间部分，选区中的声明包括 {names}', { names: [...names].join(', ') }) : t('已省略中间部分');
	const head = text.slice(0, 2400).replace(/[\ud800-\udbff]$/u, '');
	const tail = text.slice(-1600).replace(/^[\udc00-\udfff]/u, '');
	return [head, '… ' + note + ' …', tail].join('\n');
}

export function fileSelection(path: string, doc: Text, { from, to }: { from: number; to: number }, modified: boolean): string | null {
	const raw = doc.sliceString(from, to, '\n');
	if (!raw.trim()) return null;
	// A selection ending at column 1 of another line excludes that line.
	let start = from;
	let end = to;
	while (raw[start - from] === '\n') start++;
	while (raw[end - 1 - from] === '\n') end--;
	const first = doc.lineAt(start).number;
	const last = doc.lineAt(end - 1).number;
	const ref = `${path}#L${first}${first === last ? '' : '-L' + last}`;
	const inline = ticks(ref, 1);
	const text = raw.slice(start - from, end - from);
	const body = text.length > PASSAGE_LIMIT ? summary(text) : text;
	const fence = ticks(body, 3);
	const label = modified ? t('附件选区（未保存）') : t('附件选区');
	return [`${label} ${inline}${ref}${inline}`, fence, body, fence].join('\n');
}
