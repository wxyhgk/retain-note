/** A counts line: how many atoms and bonds, three columns each, and the version. */
const COUNTS = /^[ \d]{6}.*V[23]000\s*$/u;
/** A name nothing shows, for a molecule without one. */
const NAME = 'structure';

/**
 * SDF or MOL with its three header lines (name, program, comment) in their places. Many programs leave the name empty;
 * a fence's text loses its blank first lines, and fast-mol drops one of each molecule, which put the counts line one
 * line off. `added` is how many lines were put back above the first one. Text that needs nothing comes back as it is
 * (a saved view is found by it).
 */
export function withMolfileHeader(source: string): { text: string; added: number } {
	const lines = source.split(/\r?\n/u);
	const counts = lines.findIndex((line) => COUNTS.test(line));
	const added = counts >= 0 && counts < 3 ? 3 - counts : 0;
	lines.unshift(...Array<string>(added).fill(''));
	let changed = added > 0;
	for (let start = 0; start < lines.length; start += 1) {
		if (start > 0 && !lines[start - 1].startsWith('$$$$')) continue;
		if (lines[start].trim() || !COUNTS.test(lines[start + 3] ?? '')) continue;
		lines[start] = NAME;
		changed = true;
	}
	return changed ? { text: lines.join('\n'), added } : { text: source, added: 0 };
}
