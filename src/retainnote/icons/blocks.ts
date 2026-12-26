import { box, circle, dot, drawing, line, type Shape } from './draw.ts';

// The editor's: kinds of blocks (/ menu, 转换成), the toolbar over chosen words, a picture's tools.

// Kinds of blocks.
export const text = drawing('type', line('M5.5 7.5V5.25h13V7.5M12 5.25v13.5M9.5 18.75h5'));
const letterH = line('M3.75 6v12M12 6v12M3.75 12H12');
export const heading1 = drawing('heading-1', letterH, line('m16 12.5 2.75-1.75V18'));
export const heading2 = drawing('heading-2', letterH, line('M16 12.75a2.25 2.25 0 1 1 4.1 1.3L16 18h4.75'));
export const heading3 = drawing('heading-3', letterH, line('M16.25 10.75h4.25L18.1 13.6A2.25 2.25 0 1 1 16 17'));
export const bulletList = drawing('list', ...[6, 12, 18].flatMap((y) => [dot(5, y, 1.6), line(`M10 ${y}h10.25`)]));
export const orderedList = drawing('list-ordered', line('M3.75 5.5 5.5 4.5v5M3.6 15.7a1.45 1.45 0 1 1 2.6.9L3.6 19.5h3M11 7h9.25M11 17h9.25'));
export const todoList = drawing('list-todo', box(4, 4, 16, 16, 4), line('m8.25 12.4 2.6 2.6 5-5.6'));
export const toggleList = drawing('list-collapse', line('M4.25 8.4v7.2c0 .4.44.63.77.4l5.1-3.6a.5.5 0 0 0 0-.8L5.02 8c-.33-.23-.77 0-.77.4zM14 8.25h6.25M14 15.75h6.25'));
export const quote = drawing('text-quote', ['path', { d: 'M5 5.5v13', strokeWidth: 2.5 }], line('M10 7h10.25M10 12h10.25M10 17h6'));
export const codeBlock = drawing('square-code', box(3.25, 4.5, 17.5, 15, 3), line('M9.75 9.25 7 12l2.75 2.75M14.25 9.25 17 12l-2.75 2.75'));
export const callout = drawing('callout', box(3.25, 5, 17.5, 14, 3), dot(7.75, 10, 1.5), line('M11.5 10h5.25M7 14.5h9.75'));
export const columns2 = drawing('columns-2', box(3.5, 5, 7, 14, 2.25), box(13.5, 5, 7, 14, 2.25));
export const columns3 = drawing('columns-3', box(3, 5, 4.25, 14, 1.75), box(9.88, 5, 4.25, 14, 1.75), box(16.75, 5, 4.25, 14, 1.75));
const faint = (d: string): Shape => ['path', { d, opacity: 0.4 }];
export const divider = drawing('separator-horizontal', line('M3.5 12h17'), faint('M6.5 6.5h11M6.5 17.5h11'));
export const image = drawing('image', box(3.25, 4.5, 17.5, 15, 3), circle(8.5, 9.5, 1.4), line('m3.6 16.9 4-3.6c.66-.6 1.67-.6 2.34 0l1.96 1.75 2.36-2.2c.67-.63 1.71-.63 2.38 0l3.76 3.5'));
export const attachment = drawing('paperclip', line('M8 8.75v6.75a4 4 0 0 0 8 0V7a2.75 2.75 0 0 0-5.5 0v8.25a1.5 1.5 0 0 0 3 0V8.75'));
export const table = drawing('table', box(3.25, 4.5, 17.5, 15, 3), line('M3.25 9.5h17.5M3.25 14.5h17.5M9.75 9.5v10'));
export const database = drawing('database', ['ellipse', { cx: 12, cy: 6.25, rx: 7.5, ry: 2.75 }], line('M4.5 6.25v11.5c0 1.52 3.36 2.75 7.5 2.75s7.5-1.23 7.5-2.75V6.25M4.5 12c0 1.52 3.36 2.75 7.5 2.75s7.5-1.23 7.5-2.75'));
/** A page gone to: 链接到页面. */
export const pageLink = drawing('page-link', line('M5.5 11V6.5A2.5 2.5 0 0 1 8 4h8.5A2.5 2.5 0 0 1 19 6.5v11a2.5 2.5 0 0 1-2.5 2.5H13M4.5 19.5l7-7M6.5 12.5h5v5'));
export const equation = drawing('sigma', line('M17.25 7.75V5H6.5l6.25 7-6.25 7h10.75v-2.75'));
export const inlineEquation = drawing('radical', line('M3.5 13h2.4l2.6 5.75L12 5.25h8.5M13.25 11.25l5.25 6.25M18.5 11.25l-5.25 6.25'));
export const contents = drawing('table-of-contents', line('M4 6.5h11M7.5 12H15M7.5 17.5H15'), dot(19.25, 6.5), dot(19.25, 12), dot(19.25, 17.5));
export const template = drawing('layout-template', box(3.5, 4, 17, 6, 2), box(3.5, 14, 8.5, 6, 2), line('M16 14.75h4.5M16 19.25h4.5'));
export const sparkle = drawing('sparkles', line('M10.75 4c.75 4.3 2.7 6.25 7 7-4.3.75-6.25 2.7-7 7-.75-4.3-2.7-6.25-7-7 4.3-.75 6.25-2.7 7-7zM18.5 15.5v4.5M16.25 17.75h4.5'));
/** A plugin's command. */
export const command = drawing('terminal', line('m5 7.5 4.5 4.5L5 16.5M12 17h7'));

// The toolbar over chosen words.
export const bold = drawing('bold', ['path', { d: 'M7.25 5h5.4a3.4 3.4 0 0 1 0 6.8h-5.4zM7.25 11.8h6.2a3.6 3.6 0 0 1 0 7.2h-6.2z', strokeWidth: 2.4 }]);
export const italic = drawing('italic', line('M10.25 5h7M6.75 19h7M14 5l-4 14'));
export const underline = drawing('underline', line('M7 4.5v6a5 5 0 0 0 10 0v-6M5.5 19.75h13'));
export const strike = drawing('strikethrough', line('M16.4 7.6C15.8 5.9 14.2 5 12.1 5 9.6 5 7.6 6.2 7.6 8.4c0 1 .4 1.75 1.2 2.35M4 12.25h16M15.4 14.2c.7.55 1.1 1.2 1.1 2.1 0 1.85-1.85 2.8-4.35 2.8-2.6 0-4.4-1-4.9-2.9'));
export const highlight = drawing('highlighter', line('m9 12 6.75-6.75a1.75 1.75 0 0 1 2.5 0l1 1a1.75 1.75 0 0 1 0 2.5L12.5 15.5zM9 12l-1.75 3.5L9 17.25l3.5-1.75M4 20.25h9.5'));
/** The A alone, for a colour's own row. */
export const letter = drawing('letter', line('m6 18 6-12.5L18 18M8.25 13.75h7.5'));
export const colour = drawing('baseline', line('m7 14.75 5-10.5 5 10.5M8.75 11.25h6.5'), ['path', { d: 'M5.5 19.5h13', strokeWidth: 2.75 }]);
export const superscript = drawing('superscript', line('m4 9 7.75 9.5M11.75 9 4 18.5M15.75 6a1.95 1.95 0 1 1 3.55 1.15L15.75 10.5h4.25'));
export const subscript = drawing('subscript', line('m4 5.5 7.75 9.5M11.75 5.5 4 15M15.75 15.25a1.95 1.95 0 1 1 3.55 1.15l-3.55 3.35h4.25'));
export const keyboard = drawing('keyboard', box(3, 5.5, 18, 13, 3), dot(7.25, 10, 1.15), dot(12, 10, 1.15), dot(16.75, 10, 1.15), line('M8.25 14.5h7.5'));
export const code = drawing('code', line('M8.25 7 3.5 12l4.75 5M15.75 7l4.75 5-4.75 5'));
export const link = drawing('link', line('M10 7.5H8a4.5 4.5 0 0 0 0 9h2M14 7.5h2a4.5 4.5 0 0 1 0 9h-2M8.75 12h6.5'));
export const clearFormat = drawing('remove-formatting', line('M4.75 7.25V5h11.5v2.25M10.75 5 8.25 19M5.75 19h5M15.25 14.5l4.5 4.5M19.75 14.5l-4.5 4.5'));
/** 手绘标注: a pen and what it drew. */
export const annotate = drawing('pencil-line', line('m4.75 19 .9-3.9L15.4 5.35a2.05 2.05 0 0 1 2.9 0l.1.1a2.05 2.05 0 0 1 0 2.9L8.65 18.1zM13.5 19.25c1.1-1.3 2-1.3 3.1 0s2.2 1.3 3.4 0'));

// The block menu.
export const turnInto = drawing('repeat', line('M4.5 11v-.75a3.5 3.5 0 0 1 3.5-3.5h11M16.25 4 19 6.75 16.25 9.5M19.5 13v.75a3.5 3.5 0 0 1-3.5 3.5H5M7.75 20 5 17.25l2.75-2.75'));
/** Two of it: 创建副本 (复制 is actions.ts's `copy`). */
export const duplicate = drawing('copy-plus', box(8.5, 8.5, 12, 12, 2.75), line('M5.5 15.5h-.25a1.75 1.75 0 0 1-1.75-1.75v-8.5c0-.97.78-1.75 1.75-1.75h8.5c.97 0 1.75.78 1.75 1.75v.25M14.5 11.75v5.5M11.75 14.5h5.5'));
export const moveTo = drawing('corner-up-right', line('M4.75 18.5v-4a4.5 4.5 0 0 1 4.5-4.5H19M14.75 5.75 19 10l-4.25 4.25'));
export const fold = drawing('chevrons-down-up', line('m7.75 4.5 4.25 4.25 4.25-4.25M7.75 19.5 12 15.25l4.25 4.25'));
export const unfold = drawing('chevrons-up-down', line('M7.75 8.75 12 4.5l4.25 4.25M7.75 15.25 12 19.5l4.25-4.25'));
const corners = 'M4 8.5v-2A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2';
export const focusOn = drawing('focus-section', line(`${corners}M8.5 9.75h7M8.5 14.25H13`));
export const recognize = drawing('scan-text', line(`${corners}M8.75 9.75V8.5h6.5v1.25M12 8.5v7`));
export const transpose = drawing('transpose', box(3.5, 9.75, 5, 10.75, 1.75), box(9.75, 3.5, 10.75, 5, 1.75), line('M18.25 12.5v1.25a4.5 4.5 0 0 1-4.5 4.5H13M15 16l-2.25 2.25L15 20.5'));
export const evenWidths = drawing('even-widths', line('M4 5v14M20 5v14M7.5 12h9M9.75 9.5 7.25 12l2.5 2.5M14.25 9.5l2.5 2.5-2.5 2.5'));
const sheet = 'M13.25 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8.75zM13.25 3v4c0 .97.78 1.75 1.75 1.75h4';
export const saveFile = drawing('file-down', line(`${sheet}M12 11.75v5.5M9.5 14.9l2.5 2.5 2.5-2.5`));
export const subPage = drawing('file-plus', line(`${sheet}M12 11.75v5.5M9.25 14.5h5.5`));
export const run = drawing('play', line('M7.5 6.1v11.8c0 .86.95 1.39 1.68.92l9.1-5.9a1.09 1.09 0 0 0 0-1.84l-9.1-5.9a1.09 1.09 0 0 0-1.68.92z'));

// A picture's tools, a code block's, a link's card, a table's rows and columns.
const above = 'M4 4.5h16M4 19.5h16';
export const placeLeft = drawing('align-horizontal-justify-start', line(above), box(4, 8.25, 9, 7.5, 2));
export const placeCenter = drawing('align-horizontal-justify-center', line(above), box(7.5, 8.25, 9, 7.5, 2));
export const placeRight = drawing('align-horizontal-justify-end', line(above), box(11, 8.25, 9, 7.5, 2));
export const caption = drawing('captions', box(3.25, 4, 17.5, 11, 2.75), line('M7 19.5h10'));
export const replace = drawing('replace', line('M4.5 9h14.25M15.25 5.5 18.75 9M19.5 15H5.25M8.75 18.5 5.25 15'));
export const enlarge = drawing('maximize-2', line('M13.75 4.75h5.5v5.5M10.25 19.25h-5.5v-5.5M19.25 4.75l-6 6M4.75 19.25l6-6'));
export const fullWidth = drawing('move-horizontal', line('M3.75 12h16.5M7.25 8.5 3.75 12l3.5 3.5M16.75 8.5l3.5 3.5-3.5 3.5'));
export const wrap = drawing('text-wrap', line('M4 6h16M4 12h12.9a3 3 0 0 1 0 6H12M14 15.75 11.75 18 14 20.25M4 18h4'));
export const unlink = drawing('unlink', line('M10 16.5H8A4.5 4.5 0 0 1 5.6 8.2M14 7.5h2a4.5 4.5 0 0 1 2.9 7.94M12 12h3.25M4.5 4.5l15 15'));
export const textLeft = drawing('text-align-start', line('M4 6h16M4 12h9.5M4 18h13'));
export const textCenter = drawing('text-align-center', line('M4 6h16M7.25 12h9.5M5.5 18h13'));
export const textRight = drawing('text-align-end', line('M4 6h16M10.5 12H20M7 18h13'));
export const rowAbove = drawing('row-above', box(4, 12.75, 16, 7, 2), line('M12 3.75v5.5M9.25 6.5h5.5'));
export const rowBelow = drawing('row-below', box(4, 4.25, 16, 7, 2), line('M12 14.75v5.5M9.25 17.5h5.5'));
export const columnLeft = drawing('column-left', box(12.75, 4, 7, 16, 2), line('M3.75 12h5.5M6.5 9.25v5.5'));
export const columnRight = drawing('column-right', box(4.25, 4, 7, 16, 2), line('M14.75 12h5.5M17.5 9.25v5.5'));
export const gripHorizontal = drawing('grip-horizontal', ...[6, 12, 18].flatMap((x) => [dot(x, 9, 1.5), dot(x, 15, 1.5)]));

// General ones, used here till actions.ts and objects.ts have them (then theirs).
export const trash = drawing('trash-2', line('M4.5 6.75h15M9.25 6.5V5.25C9.25 4.56 9.81 4 10.5 4h3c.69 0 1.25.56 1.25 1.25V6.5M6.5 6.75l.72 10.9A2.5 2.5 0 0 0 9.71 20h4.58a2.5 2.5 0 0 0 2.49-2.35l.72-10.9M10.25 10.75v5M13.75 10.75v5'));
export const pencil = drawing('pencil', line('m4.75 19.25.95-4.15 9.7-9.7a2.05 2.05 0 0 1 2.9 0l.3.3a2.05 2.05 0 0 1 0 2.9l-9.7 9.7zM13.5 7.3l3.2 3.2'));
export const arrowUp = drawing('arrow-up', line('M12 19.25V4.75M6 10.75l6-6 6 6'));
export const arrowDown = drawing('arrow-down', line('M12 4.75v14.5M6 13.25l6 6 6-6'));
export const openOutside = drawing('arrow-up-right', line('M7 17 17 7M8.75 7H17v8.25'));
export const download = drawing('download', line('M12 4v10.75M7.5 10.5l4.5 4.5 4.5-4.5M4.75 19.5h14.5'));
export const search = drawing('search', circle(10.75, 10.75, 6), line('m15.25 15.25 4.5 4.5'));
export const hide = drawing('eye-off', line('M9.6 6.1A9.3 9.3 0 0 1 12 5.8c4 0 7 2.7 8.75 6.2a13 13 0 0 1-2.2 3.05M6.5 7.8A12.6 12.6 0 0 0 3.25 12C5 15.5 8 18.2 12 18.2c1.6 0 3-.42 4.25-1.15M10.3 10.35a2.4 2.4 0 0 0 3.35 3.35M4.5 4.5l15 15'));
export const globe = drawing('globe', circle(12, 12, 8.25), line('M3.75 12h16.5M12 3.75c2.2 2.3 3.35 5.1 3.35 8.25S14.2 17.95 12 20.25C9.8 17.95 8.65 15.15 8.65 12S9.8 6.05 12 3.75z'));
export const check = drawing('check', line('m5 12.5 4.75 4.75L19 7.5'));
