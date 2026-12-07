/**
 * An `<svg>` an AI writes into its answer as raw HTML, made an ```svg block before the answer is read, so it is drawn
 * as a picture (ai/drawings/SvgBlock.tsx) like one it fenced. As HTML it was dropped (an answer's raw HTML is never
 * drawn), and a blank line inside it ended the HTML block, so the rest showed as words and code.
 */

// From Kettu: src/renderer/src/features/session/markdown/inline-svg.ts and code-fence.ts (adapted).

/** A top-level code fence (0-3 spaces before it) and what follows it on its line. */
const TOP_LEVEL_FENCE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n?$/u;
const TRAILING_SPACES = /^[ \t]*$/u;
const OPEN = /^ {0,3}<svg(?=[\s>/])/iu;
const TAG = /<(\/?)svg(?=[\s>/])/giu;
const SVG_HINT = /<svg[\s>/]/iu;

/** The fence (```, ~~~…) `line` opens a code block with, or null (CommonMark §4.5: a backtick fence's info has none). */
export function openingFence(line: string): string | null {
	const match = TOP_LEVEL_FENCE.exec(line);
	if (!match) return null;
	const marker = match[1]!;
	if (marker[0] === '`' && match[2]!.includes('`')) return null;
	return marker;
}

/** Whether `line` closes a code block opened with `fence`: the same character, as many or more, nothing after. */
export function closesFence(line: string, fence: string): boolean {
	const match = TOP_LEVEL_FENCE.exec(line);
	return match !== null && match[1]![0] === fence[0] && match[1]!.length >= fence.length && TRAILING_SPACES.test(match[2]!);
}

/** What was scanned of a growing answer, up to its last line that is settled (`fenceInlineSvgIncremental`). */
export type InlineSvgState = {
	input: string;
	live: boolean;
	output: string;
	/** Whether an `<svg` has been seen: from then on the code fences are followed across the pieces. */
	active: boolean;
	settledInput: string;
	settledOutput: string;
	fence: string | null;
};

/** Where the `<svg>` element begun on `line` ends (an index), or -1 when it goes on past it. */
function elementEnd(line: string, depth: { value: number }): number {
	for (const tag of line.matchAll(TAG)) {
		if (tag[1] === '/') depth.value -= 1;
		else {
			const close = line.indexOf('>', tag.index);
			if (close === -1 || line[close - 1] !== '/') depth.value += 1;
		}
		if (depth.value <= 0) return line.indexOf('>', tag.index) + 1;
	}
	return -1;
}

const longestRun = (text: string): number => Math.max(0, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length));

function scan(tail: string, live: boolean, initialFence: string | null): { tailOut: string; settledEnd: number; settledTailOut: string; settledFence: string | null } {
	const lines = tail.split(/(?<=\n)/u);
	let tailOut = '';
	let fence = initialFence;
	let consumed = 0;
	let canSettle = true;
	let settledEnd = 0;
	let settledTailOut = '';
	let settledFence = initialFence;
	const settle = () => {
		settledEnd = consumed;
		settledTailOut = tailOut;
		settledFence = fence;
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (fence !== null) {
			tailOut += line;
			consumed += line.length;
			if (closesFence(line, fence)) fence = null;
			if (canSettle && line.endsWith('\n')) settle();
			continue;
		}
		const open = openingFence(line);
		if (open !== null || !OPEN.test(line)) {
			if (open !== null) fence = open;
			tailOut += line;
			consumed += line.length;
			if (canSettle && line.endsWith('\n')) settle();
			continue;
		}
		const depth = { value: 0 };
		let element = '';
		let rest = '';
		let closed = false;
		let length = 0;
		for (let j = i; j < lines.length && !closed; j++) {
			const current = lines[j]!;
			length += current.length;
			const end = elementEnd(current, depth);
			if (end === -1) {
				element += current;
				continue;
			}
			element += current.slice(0, end);
			rest = current.slice(end);
			closed = true;
			i = j;
		}
		const ticks = '`'.repeat(Math.max(3, longestRun(element) + 1));
		if (!closed) {
			canSettle = false;
			// Finished but never closed: left as it was, not swallowing what follows. Still being written: an open
			// block, so it never shows as words first.
			if (!live) {
				tailOut += line;
				consumed += line.length;
				continue;
			}
			tailOut += `${ticks}svg\n${element}`;
			break;
		}
		tailOut += `${ticks}svg\n${element}${element.endsWith('\n') ? '' : '\n'}${ticks}\n`;
		if (rest.trim() !== '') tailOut += rest.replace(/^\s+/u, '');
		consumed += length;
		if (canSettle && lines[i]!.endsWith('\n')) settle();
	}
	return { tailOut, settledEnd, settledTailOut, settledFence };
}

const untouched = (markdown: string, live: boolean): InlineSvgState => ({ input: markdown, live, output: markdown, active: false, settledInput: '', settledOutput: '', fence: null });

/**
 * `fenceInlineSvg` for an answer that grows: what was settled in `previous` kept while `markdown` only grows, only
 * the rest scanned again at each piece.
 */
export function fenceInlineSvgIncremental(markdown: string, live: boolean, previous?: InlineSvgState): InlineSvgState {
	if (previous && previous.input === markdown && previous.live === live) return previous;
	if (previous && !previous.active && markdown.startsWith(previous.input)) {
		// Four back, so an `<svg` cut over two pieces (`<sv` + `g>`) is still seen.
		if (!SVG_HINT.test(markdown.slice(Math.max(0, previous.input.length - 4)))) return untouched(markdown, live);
	}
	if (previous?.active && markdown.startsWith(previous.settledInput)) {
		const base = previous.settledInput.length;
		const { tailOut, settledEnd, settledTailOut, settledFence } = scan(markdown.slice(base), live, previous.fence);
		const settled = settledEnd > 0;
		return {
			input: markdown,
			live,
			output: previous.settledOutput + tailOut,
			active: true,
			settledInput: settled ? markdown.slice(0, base + settledEnd) : previous.settledInput,
			settledOutput: settled ? previous.settledOutput + settledTailOut : previous.settledOutput,
			fence: settled ? settledFence : previous.fence,
		};
	}
	if (!SVG_HINT.test(markdown)) return untouched(markdown, live);
	const { tailOut, settledEnd, settledTailOut, settledFence } = scan(markdown, live, null);
	const settled = settledEnd > 0;
	return { input: markdown, live, output: tailOut, active: true, settledInput: settled ? markdown.slice(0, settledEnd) : '', settledOutput: settled ? settledTailOut : '', fence: settled ? settledFence : null };
}

/**
 * Each `<svg>` element that begins a line written as an ```svg block. Code blocks stay as written. `live` (still
 * being written): one not closed yet becomes an open block; finished, one never closed is left alone.
 */
export function fenceInlineSvg(markdown: string, live: boolean): string {
	return fenceInlineSvgIncremental(markdown, live).output;
}
