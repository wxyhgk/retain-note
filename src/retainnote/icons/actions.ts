import { box, dot, drawing, line } from './draw.ts';

// What a button or a menu's item does, and where it goes: arrows, chevrons, ＋, ⋯, copy, delete, panels.

export const plus = drawing('plus', line('M12 4.75v14.5M4.75 12h14.5'));
export const x = drawing('x', line('m6 6 12 12M18 6 6 18'));
export const ellipsis = drawing('ellipsis', dot(5.5, 12, 1.6), dot(12, 12, 1.6), dot(18.5, 12, 1.6));
export const gripVertical = drawing('grip-vertical', ...[6, 12, 18].flatMap((y) => [dot(9, y, 1.5), dot(15, y, 1.5)]));
export const chevronDown = drawing('chevron-down', line('m6.5 9.5 5.5 5.5 5.5-5.5'));
export const copy = drawing('copy', box(8.5, 8.5, 12, 12, 2.75), line('M5.5 15.5h-.25a1.75 1.75 0 0 1-1.75-1.75v-8.5c0-.97.78-1.75 1.75-1.75h8.5c.97 0 1.75.78 1.75 1.75v.25'));
