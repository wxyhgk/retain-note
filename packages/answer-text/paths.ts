/**
 * What in an AI's answer is a path to a file (code written as one: `src/a.ts:12`, `ai/work/plot.png`, `~/x/`), and how a
 * path written with its place after it is read: the panel marks such code to be looked at when clicked
 * (ai-streamdown.tsx, FileView.tsx), the server the same when it draws an answer ahead (docs/backend-render.md).
 */

/** Lines of a file to be shown and marked (a read's, `a.ts:12`, `#L10-L40`). */
export type FileLines = { from: number; to: number };

/**
 * A path as written with its place after it (`a.ts:12`, `a.ts:12:3`, `a.ts:12-20`, `a.md#L10-L40`, `file:///a.md`):
 * the path and its lines.
 */
export function parseFileRef(written: string): { path: string; lines: FileLines | null } {
	let path = written.trim().replace(/^file:\/\//u, '');
	try {
		if (/%[0-9a-f]{2}/iu.test(path)) path = decodeURI(path);
	} catch {
		// Not encoded after all: as written.
	}
	const anchor = /#L(\d+)(?:[-–]L?(\d+))?$/u.exec(path);
	if (anchor) {
		const from = Number(anchor[1]);
		return { path: path.slice(0, anchor.index), lines: { from, to: Math.max(from, Number(anchor[2] ?? from)) } };
	}
	const place = /:(\d+)(?:[-–](\d+)|:\d+)?:?$/u.exec(path);
	if (place && place.index > 0) {
		const from = Number(place[1]);
		const to = place[2] ? Number(place[2]) : from;
		return { path: path.slice(0, place.index), lines: { from, to: Math.max(from, to) } };
	}
	return { path: path.replace(/#.*$/u, ''), lines: null };
}

/** Extensions a bare name (`report.md`, `run.py`) is taken for a file by. */
const FILE_EXTENSIONS = /\.(?:md|markdown|mdx|txt|rst|tex|bib|log|out|err|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|xml|html?|css|scss|svg|png|jpe?g|gif|webp|avif|bmp|pdf|ts|tsx|js|jsx|mjs|cjs|py|ipynb|rs|go|java|kt|swift|c|h|cc|cpp|hpp|cs|rb|php|lua|r|jl|m|f|f90|f95|sh|zsh|bash|fish|sql|gjf|com|inp|xyz|mol|mol2|sdf|pdb|cif|fchk|chk|cube|dat|vue|svelte|pptx|docx|xlsx|zip)$/iu;

/**
 * Whether code written in what the AI said is a path to a file or a folder (`src/a.ts`, `a.py:12`, `~/x/`, `/tmp/a.log`,
 * `ai/delegations/t1/`): one word, no address, a `/` in it or a file's extension.
 */
export function looksLikePath(text: string): boolean {
	const written = text.trim();
	if (!written || written.length > 400 || /[\s"'`<>{}()=,;|*?$!]/u.test(written) || /^[a-z][a-z0-9+.-]*:\/\//iu.test(written)) return false;
	const { path } = parseFileRef(written);
	if (!path || path === '/' || path === '~' || path.startsWith('//') || /^-/u.test(path) || /^@[\w-]+\//u.test(path)) return false;
	const segments = path.replace(/^~\//u, '').replace(/^\.{1,2}\//u, '').split('/').filter(Boolean);
	if (!segments.length || segments.some((segment) => segment === '...')) return false;
	if (path.includes('/')) return segments.every((segment) => /^[\p{L}\p{N}._@+%~-]+$/u.test(segment)) && (FILE_EXTENSIONS.test(path) || (path.endsWith('/') && !/^\/[^/]+\/$/u.test(path)) || (path.startsWith('/') && segments.length >= 2) || path.startsWith('~/') || path.startsWith('./') || path.startsWith('../') || segments.length >= 3);
	if (!FILE_EXTENSIONS.test(path) || !/^[\p{L}\p{N}._@+-]+$/u.test(path) || /^\.\w+$/u.test(path)) return false;
	// A bare name whose ending is also a word of code or prose (`console.log`, `System.out`, `Node.js`): a file only
	// when it looks like one (`run-1.log`, `index.js`).
	const [, stem = '', ending = ''] = /^(.*)\.([^.]+)$/u.exec(path) ?? [];
	if (/^(?:log|out|err|m|r|f|h|c|cc|com|dat|chk)$/iu.test(ending)) return /[\d_-]/u.test(stem);
	if (/^(?:js|ts)$/iu.test(ending)) return !/^\p{Lu}/u.test(stem);
	return true;
}
