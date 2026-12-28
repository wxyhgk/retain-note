import { t } from '@blog/i18n/index.mjs';

/** The most atoms fast-mol draws (its maxAtoms); more, and it refuses rather than hold the page up. */
export const MAX_DRAWN_ATOMS = 4000;

export const tooManyAtoms = (count: number): string => t('有 {count} 个原子，超过三维能画的 {limit} 个', { count, limit: MAX_DRAWN_ATOMS });

/** What a line says, short enough to quote (a file that is no structure may be one long line). */
function quoted(text: string): string {
	const said = text.trim();
	return said.length > 60 ? `${said.slice(0, 60)}…` : said;
}

/** fast-mol's English reason for not reading a structure, as the author's language has it, with the line of `text` it is on (`above` more in the block). */
export function explainStructureError(reason: string, text: string, above = 0): { problem: string; line?: number } {
	const lines = text.split(/\r?\n/u);
	const at = (line: number) => ({ line: line + above });
	let match = /^XYZ: expected atom count on line (\d+), got "(.*)"$/su.exec(reason);
	if (match) {
		const line = Number(match[1]);
		return { ...at(line), problem: line === 1 ? t('应该是原子个数，写的是「{text}」；XYZ 第一行写原子个数，第二行是说明，再往下一行一个原子', { text: quoted(match[2]) }) : t('应该是下一帧的原子个数，写的是「{text}」；多半是第一行的原子个数比实际的少', { text: quoted(match[2]) }) };
	}
	match = /^XYZ: file ends mid-frame \(wanted (\d+) atoms\)/u.exec(reason);
	if (match) return { problem: t('原子个数写的是 {count}，后面的原子行不够', { count: match[1] }) };
	match = /^XYZ: bad (?:atom line|coordinate on line) (\d+): "(.*)"$/su.exec(reason);
	if (match) return { ...at(Number(match[1])), problem: t('不是「元素 x y z」：「{text}」', { text: quoted(match[2]) }) };
	if (reason.startsWith('XYZ: composition changes')) return { problem: t('各帧的原子不一样，不能当成一条轨迹') };
	if (reason.startsWith('XYZ: no frames')) return { problem: t('里面没有结构') };
	if (reason.includes('V2000 only')) return { problem: t('三维只认 V2000 的 molfile，这是 V3000') };
	match = /line 4 is not an MDL counts line/u.exec(reason);
	if (match) {
		const counts = lines.findIndex((line) => /V2000/u.test(line)) + 1;
		if (!counts) return { ...at(4), problem: t('应该是计数行（原子数、键数，以 V2000 结尾），写的是「{text}」', { text: quoted(lines[3] ?? '') }) };
		return { ...at(counts), problem: t('计数行（V2000）要在第 4 行；它上面固定三行：名称、程序、备注') };
	}
	match = /atom (\d+) has no coordinates/u.exec(reason);
	if (match) return { ...at(4 + Number(match[1])), problem: t('第 {number} 个原子没有坐标：计数行写的原子数比实际多，或坐标没按固定列宽对齐（x、y、z 各占 10 列）', { number: match[1] }) };
	match = /bond (\d+) names a missing atom/u.exec(reason);
	if (match) {
		const atoms = Number.parseInt((lines[3] ?? '').slice(0, 3), 10);
		return { ...(Number.isFinite(atoms) ? at(4 + atoms + Number(match[1])) : {}), problem: t('第 {number} 根键连到没有的原子：计数行写的键数或原子数不对，或没按固定列宽对齐（各占 3 列）', { number: match[1] }) };
	}
	if (/the atoms change between frame/u.test(reason)) return { problem: t('里面几个分子的原子不一样；一块只放一个分子') };
	match = /^cube: line (\d+) is not/u.exec(reason);
	if (match) return { ...at(Number(match[1])), problem: t('这一行不符合 cube 格式') };
	match = /(\d+) atoms exceeds maxAtoms/u.exec(reason);
	if (match) return { problem: tooManyAtoms(Number(match[1])) };
	return { problem: reason };
}
