import { link, pencilLine } from '@blog/icons/actions.ts';
import { bold, code, colour, highlight, inlineEquation, italic, strike, subscript, superscript, underline } from '@blog/icons/blocks.ts';
import { markup, type Drawing } from '@blog/icons/draw.ts';
import { keyboard } from '@blog/icons/objects.ts';

type Item = { key: string; icon: string };
type Group = { key: string; label: string; items: Item[] };

/** The buttons over selected words, group by group, as Notion's: how the words are set, their colours, the rarer marks. */
const ORDER: { key: string; items: Record<string, Drawing> }[] = [
	{ key: 'formatting', items: { bold, italic, underline, strikethrough: strike, code, latex: inlineEquation, link } },
	{ key: 'colours', items: { highlight, color: colour, annotate: pencilLine } },
	{ key: 'marks', items: { superscript, subscript, keyboard } },
];

/** What an icon carries for its button to be found by (`data-color-icon`, `data-annotate-icon`): kept on ours. */
const marksOf = (icon: string) => (/^<svg([^>]*)>/u.exec(icon)?.[1] ?? '').match(/\bdata-[\w-]+/gu)?.join(' ') ?? '';

/**
 * The toolbar's buttons in their order, with this folder's icons, once Crepe's, the marks' (inline-marks.ts), 颜色 and
 * 手绘标注 are all in it; the rest (复制, 清除格式, what a plugin adds) stay after them in the groups they were in.
 */
export function arrangeToolbar(builder: { build(): Group[] }): void {
	const groups = builder.build();
	const start = groups.findIndex((group) => group.key === 'formatting');
	if (start < 0) return;
	const arranged = ORDER.map(({ key, items }) => ({
		key,
		label: groups[start]!.label,
		items: Object.entries(items).flatMap(([name, drawing]) => {
			for (const group of groups) {
				const at = group.items.findIndex((item) => item.key === name);
				if (at < 0) continue;
				const [item] = group.items.splice(at, 1);
				return [Object.assign(item!, { icon: markup(drawing, { attrs: marksOf(item!.icon) }) })];
			}
			return [];
		}),
	}));
	const left = groups.splice(start).filter((group) => group.items.length);
	groups.push(...arranged.filter((group) => group.items.length), ...left);
}
