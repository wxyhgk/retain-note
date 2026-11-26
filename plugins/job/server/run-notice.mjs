import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

/**
 * What the RetainNote tells the author of a run that ended, wherever they are (主动告诉你: the server's notifier, so it is
 * said with no page open): how it ended, its name, molecule and page, how long it took, and what its program says of
 * its output (`told`: the energy, converged or not, why it failed), as a notice of kind `job`, sent once (its key).
 */

/** How much of the end of its output is read for what its program says of it. */
const OUTPUT_TAIL = 512 * 1024;
/** Facts said of it at most. */
const FACTS_MAX = 5;

/** `seconds` as a person says them: 45 秒, 2 分 13 秒, 1 小时 5 分. */
export function lasted(seconds) {
	const whole = Math.max(0, Math.round(seconds));
	if (whole < 60) return t('{seconds} 秒', { seconds: whole });
	const minutes = Math.floor(whole / 60);
	if (minutes < 60) return t('{minutes} 分 {seconds} 秒', { minutes, seconds: whole % 60 });
	const hours = Math.floor(minutes / 60);
	if (hours < 48) return t('{hours} 小时 {minutes} 分', { hours, minutes: minutes % 60 });
	return t('{days} 天 {hours} 小时', { days: Math.floor(hours / 24), hours: hours % 24 });
}

/** The end of a file (its last `bytes`), as text; '' when it is not there. */
async function tailOf(path, bytes = OUTPUT_TAIL) {
	let handle;
	try {
		handle = await open(path, 'r');
		const { size } = await handle.stat();
		const length = Math.min(size, bytes);
		const buffer = Buffer.alloc(length);
		await handle.read(buffer, 0, length, size - length);
		return buffer.toString('utf8');
	} catch {
		return '';
	} finally {
		await handle?.close();
	}
}

/**
 * The notice of a run that ended (run.json `record`, in `folder`, of the article `slug` titled `article`): its program
 * (`program.told`) asked what its output says.
 * @param {{ slug: string, article: string | null, record: Record<string, any>, folder: string, program?: { told?: (output: string, record: object) => Promise<string[]> } | null }} ended
 */
export async function runNotice({ slug, article, record, folder, program = null }) {
	const name = record.title || record.id;
	const title =
		record.state === 'done' ? t('计算完成：{name}', { name }) : record.state === 'cancelled' ? t('计算已停止：{name}', { name }) : t('计算失败：{name}', { name });
	const from = Date.parse(record.started ?? record.created ?? '');
	const to = Date.parse(record.finished ?? '');
	const took = Number.isFinite(from) && Number.isFinite(to) ? lasted((to - from) / 1000) : '';
	let facts = [];
	if (program?.told && record.output) {
		const output = await tailOf(join(folder, record.output));
		if (output) facts = await program.told(output, record).catch(() => []);
	}
	// Why it failed, as the RetainNote wrote it (not started, results not brought back, its process gone), when its program
	// had nothing to say of it.
	if (record.error && (record.state !== 'failed' || !facts.length)) facts.unshift(String(record.error).split('\n')[0]);
	if (record.state === 'failed' && !facts.length && record.exitCode !== null && record.exitCode !== undefined) facts.push(t('退出码 {code}', { code: record.exitCode }));
	const lines = [
		[article ? t('《{page}》', { page: article }) : slug, record.molecule, record.title ? record.id : ''].filter(Boolean).join(' · '),
		[took ? t('用时 {took}', { took }) : '', record.program, record.hostLabel || record.host].filter(Boolean).join(' · '),
		...facts.slice(0, FACTS_MAX).map((fact) => `- ${fact}`),
	].filter(Boolean);
	return { kind: 'job', title, body: lines.join('\n'), key: `job:${record.id}:${record.run}` };
}
