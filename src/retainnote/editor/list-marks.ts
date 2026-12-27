import type { Ctx } from '@milkdown/kit/ctx';
import { listItemBlockConfig } from '@milkdown/kit/component/list-item-block';

/** 1 → a, 26 → z, 27 → aa. */
export function letters(number: number): string {
	let text = '';
	for (let rest = number; rest > 0; rest = Math.floor((rest - 1) / 26)) text = String.fromCharCode(97 + ((rest - 1) % 26)) + text;
	return text;
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

/** 4 → iv. */
export function roman(number: number): string {
	let text = '';
	let rest = number;
	for (const [worth, sign] of ROMAN) for (; rest >= worth; rest -= worth) text += sign;
	return text;
}

/**
 * Numbered lists by level, as Notion's: 1. then a. then i., and round again. The number stays the text (the file has
 * numbers at every level: Markdown knows no others); what it is as a letter and in Roman goes with it, and
 * retainnote-page.css shows the one of its level.
 */
export function numberByLevel(ctx: Ctx): void {
	ctx.update(listItemBlockConfig.key, (prev) => ({
		...prev,
		renderLabel: (props) => {
			const number = props.checked == null && props.listType === 'ordered' ? Number.parseInt(props.label, 10) : 0;
			return number > 0 ? `<span class="list-number" data-letter="${letters(number)}." data-roman="${roman(number)}."><span>${number}.</span></span>` : prev.renderLabel(props);
		},
	}));
}
