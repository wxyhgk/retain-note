import { WEIGHT, bar, block, body, disc, dot, drawing, head, line, mark, pip, post, rect, strip, type Outline, type Point, type Shape } from './draw.ts';
import { corners } from './objects.ts';

// The editor's own: kinds of blocks (/ menu, 转换成), the toolbar over chosen words, the block menu, a picture's and a
// table's tools. Only what is drawn nowhere else: a bin, a list, a link are actions.ts's, a globe or a quote objects.ts's.

const { stem } = WEIGHT;

// Kinds of blocks.
/** A T: its arms, what hangs from them, its stem (and a foot under that). */
const letterT = (left: number, right: number, top: number, foot: number, serif: number): Outline[] => {
	const [middle, under] = [(left + right) / 2, top + stem];
	return [rect(left, top, right - left, stem), rect(left, under, stem, 2.3), rect(right - stem, under, stem, 2.3), rect(middle - stem / 2, under, stem, foot - under - (serif ? stem : 0)), ...(serif ? [rect(middle - serif, foot - stem, 2 * serif, stem)] : [])];
};
export const text = drawing('type', block(...letterT(3.5, 20.5, 3, 21, 4.25)));
const letterH = [rect(1.75, 4.75, stem, 14.5), rect(12.25 - stem, 4.75, stem, 14.5), bar(1.75 + stem, 12, 10.5 - 2 * stem, stem)];
/** A heading's level, at its right. */
const levels: Record<1 | 2 | 3 | 4, Outline[]> = {
	1: [[[21.25 - stem, 4.75], [21.25, 4.75], [21.25, 19.25], [21.25 - stem, 19.25], [21.25 - stem, 8.25], [15.75, 9.75], [15.75, 6.5]]],
	2: [strip([[15.25, 6], [21, 6], [21, 12], [16.5, 12], [16.5, 18], [22.25, 18]], WEIGHT.line)],
	3: [strip([[15.25, 6], [21, 6], [21, 18], [15.25, 18]], WEIGHT.line), bar(16.5, 12, 3.25, WEIGHT.line)],
	4: [strip([[15.5, 4.75], [15.5, 13], [22.75, 13]], WEIGHT.line), rect(20.5 - WEIGHT.line / 2, 4.75, WEIGHT.line, 14.5)],
};
export const heading1 = drawing('heading-1', block(...letterH, ...levels[1]));
export const heading2 = drawing('heading-2', block(...letterH, ...levels[2]));
export const heading3 = drawing('heading-3', block(...letterH, ...levels[3]));
export const heading4 = drawing('heading-4', block(...letterH, ...levels[4]));
/** A toggle heading: a toggle's triangle, and the level. */
const letterToggle: Outline = [[2.25, 4.75], [12, 12], [2.25, 19.25]];
export const toggleHeading1 = drawing('toggle-heading-1', block(letterToggle, ...levels[1]));
export const toggleHeading2 = drawing('toggle-heading-2', block(letterToggle, ...levels[2]));
export const toggleHeading3 = drawing('toggle-heading-3', block(letterToggle, ...levels[3]));
export const toggleHeading4 = drawing('toggle-heading-4', block(letterToggle, ...levels[4]));
export const codeBlock = drawing('square-code', block(body.window, mark.chevron(8, 12, 180, 3.6, WEIGHT.line), mark.chevron(16, 12, 0, 3.6, WEIGHT.line)));
export const callout = drawing('callout', block(rect(1.75, 4, 20.5, 16), rect(5, 7.25, 3.5, 3.5), bar(11, 9, 8, WEIGHT.mark), bar(5, 15.1, 14, WEIGHT.mark)));
export const divider = drawing('separator-horizontal', block(rect(4.5, 2, 15, 5.75), bar(1.5, 12, 21, WEIGHT.line), rect(4.5, 16.25, 15, 5.75)));
/** A slice of a drum: the lower half of an ellipse, `tall` of it. */
const slice = (y: number, tall: number): Outline => {
	const rim = Array.from({ length: 21 }, (_, at): Point => [12 + 9 * Math.cos((at * 9 * Math.PI) / 180), 3.25 * Math.sin((at * 9 * Math.PI) / 180)]);
	return [...rim.map(([x, down]): Point => [x, y + down]), ...rim.reverse().map(([x, down]): Point => [x, y + tall + down])];
};
export const database = drawing('database', block(disc(12, 5, 9, 3.25), slice(7.25, 4.5), slice(14, 4.5)));
export const inlineEquation = drawing('radical', block(strip([[1.25, 12.75], [4.25, 12.75], [6.75, 19.5], [8.75, 19.5], [11.75, 4.25], [22.5, 4.25]], WEIGHT.line), mark.cross(17.25, 14, 5.5, WEIGHT.line)));
export const contents = drawing('table-of-contents', line('M3 6h11.5M7 12h7.5M7 18h7.5'), ...[6, 12, 18].map((y) => dot(19.5, y)));
/** A plugin's command. */
export const prompt = drawing('prompt', line('m3.5 5.5 6.5 6.5-6.5 6.5M12 19h9'));

// The toolbar over chosen words.
export const bold = drawing('bold', block([[4.75, 2.75], [14.5, 2.75], [18, 5.75], [18, 9.25], [16, 11.5], [19.5, 14.25], [19.5, 18], [15.75, 21.25], [4.75, 21.25]], rect(8.75, 6, 5.25, 3.75), rect(8.75, 13.25, 6.5, 4.5)));
const leaning = stem * 1.1;
export const italic = drawing('italic', block(rect(9, 3, 11.5, stem), [[16.3 - leaning, 3 + stem], [16.3, 3 + stem], [7.7 + leaning, 21 - stem], [7.7, 21 - stem]].map(([x, y]) => [x!, y!] as const), rect(3.5, 21 - stem, 11.5, stem)));
export const underline = drawing('underline', block(strip([[6.25, 2], [6.25, 11.75], [9.25, 15], [14.75, 15], [17.75, 11.75], [17.75, 2]], stem), bar(3.5, 20.6, 17, stem)));
export const strike = drawing('strikethrough', block(strip([[19, 4], [6.25, 4], [6.25, 8.75]], stem), bar(1.75, 12, 20.5, WEIGHT.line), strip([[17.75, 15.25], [17.75, 20], [5, 20]], stem)));
/** A marker, its wide tip apart, over the line it has drawn. */
export const highlight = drawing('highlighter', block([[10.25, 8.75], [17, 2], [22, 7], [15.25, 13.75]], [[8.75, 10.25], [13.75, 15.25], [11.25, 17.75], [4, 17.75], [7.25, 14.5]], bar(2, 21.25, 20, WEIGHT.line)));
const letterA = (top: number, foot: number, wide: number): Outline[] => {
	const [tall, half] = [foot - top, wide / 2];
	const at = (y: number) => 2 + ((half - 2) * (y - top)) / tall;
	const [barTop, barFoot] = [top + tall * 0.58, top + tall * 0.75];
	const inner = (y: number) => at(y) - stem * 1.14;
	return [
		[[10, top], [14, top], [12 + half, foot], [12 + half - stem * 1.19, foot], [12 + inner(barFoot), barFoot], [12 - inner(barFoot), barFoot], [12 - half + stem * 1.19, foot], [12 - half, foot]],
		[[12, top + (tall * 1.3) / (half - 2)], [12 + inner(barTop), barTop], [12 - inner(barTop), barTop]],
	];
};
/** The A alone, for a colour's own row. */
export const letter = drawing('letter', block(...letterA(2.75, 21.25, 19)));
export const colour = drawing('baseline', block(...letterA(1.5, 15.75, 16), rect(3, 18.25, 18, 4)));
const small2 = (y: number) => strip([[16.25, y], [20.9, y], [20.9, y + 3.75], [17.35, y + 3.75], [17.35, y + 7.5], [22, y + 7.5]], WEIGHT.fine);
export const superscript = drawing('superscript', block(mark.cross(7.75, 14.75, 7.75, stem), small2(2.75)));
export const subscript = drawing('subscript', block(mark.cross(7.75, 9.25, 7.75, stem), small2(13.75)));
export const code = drawing('code', line('M8.25 5.25 2.25 12l6 6.75M15.75 5.25l6 6.75-6 6.75'));
export const clearFormat = drawing('remove-formatting', block(...letterT(1.75, 17, 2.75, 21.25, 0), mark.cross(17.75, 16.5, 5.75, WEIGHT.line)));

// The block menu.
export const turnInto = drawing('turn-into', line(`M3.75 11.75V6.5h15.5${head('right', 19.5, 6.5, 4)}M20.25 12.25v5.25H4.75${head('left', 4.5, 17.5, 4)}`));
/** Two of it: 创建副本 (复制 is actions.ts's `copy`). */
export const duplicate = drawing('copy-plus', block(body.front, body.behind, mark.plus(15.375, 15.375, 4.1, WEIGHT.line)));
export const focusOn = drawing('focus-section', corners, block(rect(7.5, 7.5, 9, 9)));
export const transpose = drawing('transpose', block(rect(2, 9.75, 6, 12.25), rect(9.75, 2, 12.25, 6)), line(`M19 10.5v7.75h-7.25${head('left', 11.75, 18.25, 3.5)}`));
export const evenWidths = drawing('even-widths', block(post(2.38, 3, 18), post(21.62, 3, 18)), line(`M7.5 12h9${head('left', 7.5, 12, 3)}${head('right', 16.5, 12, 3)}`));
/** The edges come to what is between them: 按内容定宽. */
export const fitWidths = drawing('fit-widths', block(post(8.75, 3, 18), post(15.25, 3, 18)), line(`M1 12h5.5${head('right', 6.5, 12, 3)}M23 12h-5.5${head('left', 17.5, 12, 3)}`));

// A picture's tools, a table's rows and columns.
const placed = (name: string, x: number) => drawing(name, block(bar(2, 3.75, 20, WEIGHT.line), rect(x, 7.5, 11, 9), bar(2, 20.25, 20, WEIGHT.line)));
export const placeLeft = placed('align-horizontal-justify-start', 2);
export const placeCenter = placed('align-horizontal-justify-center', 6.5);
export const placeRight = placed('align-horizontal-justify-end', 11);
export const caption = drawing('captions', block(rect(2, 2, 20, 13.5), pip(6.38, 6.12), [[5, 13], [9.25, 8.75], [11.6, 10.9], [15, 6.75], [19, 13]], bar(5.5, 20, 13, stem)));
/** A picture said in words. */
export const altText = drawing('alt-text', block(body.window, ...letterA(6.75, 17.25, 12.5)));
export const textCenter = drawing('text-align-center', line('M3 6h18M6.75 12h10.5M5 18h14'));
export const textRight = drawing('text-align-end', line('M3 6h18M10.5 12H21M7 18h14'));
export const rowAbove = drawing('row-above', block(rect(2, 13.25, 20, 8.75), mark.plus(12, 6.25, 4.5, WEIGHT.line)));
export const rowBelow = drawing('row-below', block(rect(2, 2, 20, 8.75), mark.plus(12, 17.75, 4.5, WEIGHT.line)));
export const columnLeft = drawing('column-left', block(rect(13.25, 2, 8.75, 20), mark.plus(6.25, 12, 4.5, WEIGHT.line)));
export const columnRight = drawing('column-right', block(rect(2, 2, 8.75, 20), mark.plus(17.75, 12, 4.5, WEIGHT.line)));
export const gripHorizontal = drawing('grip-horizontal', ...[5.5, 12, 18.5].flatMap((x) => [dot(x, 8.5), dot(x, 15.5)]));

/** A task's box: a small well; done, a solid block with the tick cut out of it (their colours: retainnote-page.css). */
const part = (name: string, d: string): Shape => ['path', { class: name, d, fill: 'currentColor', stroke: 'none', 'fill-rule': 'evenodd' }];
const frame = 'M3.25 3.25h17.5v17.5H3.25z';
export const taskOpen = drawing('task-open', part('task-seat', 'M4.75 4.75h14.5v14.5H4.75z'), part('task-shade', 'M4.75 4.75h14.5v1.5H4.75z'), part('task-frame', `${frame}M4.75 4.75v14.5h14.5V4.75z`));
export const taskDone = drawing('task-done', part('task-block', `${frame}M6.4 12.1l4.1 4.1 7.4-7.6-1.6-1.55-5.8 6-2.5-2.5z`), part('task-light', 'M3.25 3.25h17.5v1H3.25z'));
