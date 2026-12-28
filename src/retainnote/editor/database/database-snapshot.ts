import { t } from '@blog/i18n/index.mjs';
import { TITLE, viewName, type DatabaseConfig, type Row } from '@blog/database/config.ts';
import { copiedText, tableText } from '@blog/database/clipboard.ts';
import { clip, snapshotText } from '../../ai/panel/context-snapshot.ts';
import type { ArticleRef } from '../../ai/panel/panel-types.ts';

/** Pass only the rows in the current display order. A hidden checkbox selection
 * must never fall back to all rows. No page bodies, covers or hidden properties. */
export function databaseSnapshot(page: ArticleRef, config: DatabaseConfig, visible: Row[], chosen: ReadonlySet<string>, searched: boolean): string | null {
	const selected = config.view === 'table' && chosen.size > 0;
	const rows = selected ? visible.filter(row => chosen.has(row.slug)) : visible;
	if (!rows.length) return null;
	const columns = config.columns.filter(column => !column.hidden);
	const fields = columns.slice(0, 12);
	let cut = columns.length > fields.length;
	const cell = (value: string) => {
		if (value.length > 180) cut = true;
		return clip(value, 180);
	};
	const lines = [tableText([[TITLE, ...fields.map(field => cell(field.name))]])];
	let size = lines[0]!.length;
	for (const row of rows.slice(0, 30)) {
		const line = tableText([[cell(copiedText(row, TITLE)), ...fields.map(field => cell(copiedText(row, field)))]]);
		if (size + line.length + 1 > 10000) break;
		lines.push(line);
		size += line.length + 1;
	}
	const count = lines.length - 1;
	const label = selected ? t('已选 {count} 行', { count }) : t('{count} 行', { count });
	const details = [
		clip(viewName(config.views[config.viewIndex]!), 45),
		config.filter.length || config.filterGroup || searched ? t('已筛选') : '',
		label,
		count !== rows.length ? t('共 {total} 行，已截断', { total: rows.length }) : cut ? t('部分列或内容已截断') : '',
	].filter(Boolean).join(' · ');
	return snapshotText('database', page, details, lines.join('\n'));
}
