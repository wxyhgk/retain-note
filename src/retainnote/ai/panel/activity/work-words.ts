import { t } from '@blog/i18n/index.mjs';
import type { ActivityWork } from './model';

/** Said of a finished turn: at most this many kinds of work, the rest as 「等」. */
const KINDS_MAX = 3;

/**
 * A finished turn's work in a line, by what was done rather than how many steps it took: 「编辑了 1 个文件，运行了 2 条
 * 命令」. What changed something first. Null when it called no tool (or was allowed none).
 */
export function workWords(work: ActivityWork): string | null {
	const said = [
		work.edited ? t('编辑了 {count} 个文件', { count: work.edited }) : '',
		work.commands ? t('运行了 {count} 条命令', { count: work.commands }) : '',
		work.delegated ? t('委派了 {count} 个任务', { count: work.delegated }) : '',
		work.read ? t('查看了 {count} 个文件', { count: work.read }) : '',
		work.searches ? t('搜索了 {count} 次', { count: work.searches }) : '',
		work.pages ? t('打开了 {count} 个网页', { count: work.pages }) : '',
		work.other ? t('用了 {count} 次工具', { count: work.other }) : '',
	].filter(Boolean);
	if (!said.length) return null;
	const line = said.slice(0, KINDS_MAX).join(t('，'));
	return said.length > KINDS_MAX ? t('{work} 等', { work: line }) : line;
}
