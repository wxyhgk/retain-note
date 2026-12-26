import { box, circle, dot, drawing, line, type Shape } from './draw.ts';

// What a button or a menu's item does, and where it goes: arrows, chevrons, ＋, ⋯, copy, delete, panels.
// A family shares its shapes below, so that a row of them weighs the same.

type Way = 'up' | 'down' | 'left' | 'right';
const WAYS: Record<Way, readonly [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** An open head pointing `way`, its tip at (x, y): a chevron by itself, an arrow with a shaft. */
const head = (way: Way, x: number, y: number, arm: number): string => {
	const [dx, dy] = WAYS[way];
	const [backX, backY] = [x - dx * arm, y - dy * arm];
	return `M${backX - dy * arm} ${backY - dx * arm} ${x} ${y} ${backX + dy * arm} ${backY + dx * arm}`;
};
const turned = ([tag, attrs]: Shape, degrees: number): Shape => [tag, { ...attrs, transform: `rotate(${degrees} 12 12)` }];

/* ---- ＋, ×, ✓ ---- */

const CHECK = 'm4.75 12.75 4.5 4.5L19.25 7';
export const plus = drawing('plus', line('M12 4.75v14.5M4.75 12h14.5'));
export const minus = drawing('minus', line('M4.75 12h14.5'));
export const x = drawing('x', line('m6.25 6.25 11.5 11.5M17.75 6.25l-11.5 11.5'));
export const check = drawing('check', line(CHECK));
export const checkCheck = drawing('check-check', line('m2.25 12.75 4.25 4.25 8.75-8.75M11.75 15.75 13 17l8.75-8.75'));
export const squareCheck = drawing('square-check', box(3.75, 3.75, 16.5, 16.5, 3), line('m8 12.5 2.75 2.75L16 9.5'));
export const ellipsis = drawing('ellipsis', dot(5.5, 12, 1.6), dot(12, 12, 1.6), dot(18.5, 12, 1.6));
export const gripVertical = drawing('grip-vertical', ...[6, 12, 18].flatMap((y) => [dot(9, y, 1.5), dot(15, y, 1.5)]));

/* ---- Chevrons ---- */

export const chevronUp = drawing('chevron-up', line(head('up', 12, 9.25, 5.5)));
export const chevronDown = drawing('chevron-down', line(head('down', 12, 14.75, 5.5)));
export const chevronLeft = drawing('chevron-left', line(head('left', 9.25, 12, 5.5)));
export const chevronRight = drawing('chevron-right', line(head('right', 14.75, 12, 5.5)));
export const chevronsRight = drawing('chevrons-right', line(head('right', 11.75, 12, 5.25) + head('right', 18.25, 12, 5.25)));
export const chevronsUpDown = drawing('chevrons-up-down', line(head('up', 12, 4.75, 4.25) + head('down', 12, 19.25, 4.25)));
export const chevronsDownUp = drawing('chevrons-down-up', line(head('down', 12, 9.25, 4.25) + head('up', 12, 14.75, 4.25)));
export const circleChevronDown = drawing('circle-chevron-down', circle(12, 12, 8.75), line(head('down', 12, 14, 3.5)));

/* ---- Arrows ---- */

export const arrowUp = drawing('arrow-up', line(`M12 19.25V4.75${head('up', 12, 4.75, 5.75)}`));
export const arrowDown = drawing('arrow-down', line(`M12 4.75v14.5${head('down', 12, 19.25, 5.75)}`));
export const arrowLeft = drawing('arrow-left', line(`M19.25 12H4.75${head('left', 4.75, 12, 5.75)}`));
export const arrowRight = drawing('arrow-right', line(`M4.75 12h14.5${head('right', 19.25, 12, 5.75)}`));
export const arrowUpRight = drawing('arrow-up-right', line('m6.75 17.25 10.5-10.5M8.75 6.75h8.5v8.5'));
export const arrowUpDown = drawing('arrow-up-down', line(`M7.5 19V5${head('up', 7.5, 5, 3.75)}M16.5 5v14${head('down', 16.5, 19, 3.75)}`));
export const arrowRightLeft = drawing('arrow-right-left', line(`M5 7.5h14${head('right', 19, 7.5, 3.75)}M19 16.5H5${head('left', 5, 16.5, 3.75)}`));
export const arrowUpToLine = drawing('arrow-up-to-line', line(`M5 4.25h14M12 20V8.5${head('up', 12, 8.5, 5)}`));
export const arrowDownToLine = drawing('arrow-down-to-line', line(`M5 19.75h14M12 4v11.5${head('down', 12, 15.5, 5)}`));
export const arrowLeftToLine = drawing('arrow-left-to-line', line(`M4.25 5v14M20 12H8.5${head('left', 8.5, 12, 5)}`));
export const arrowRightToLine = drawing('arrow-right-to-line', line(`M19.75 5v14M4 12h11.5${head('right', 15.5, 12, 5)}`));
export const arrowDownAZ = drawing('arrow-down-a-z', line(`M7 4.75v14.5${head('down', 7, 19.25, 3.5)}`), line('m14 10.25 2.75-6.5 2.75 6.5M14.9 8.25h3.7M14.25 13.75h5l-5 6.5h5'));
export const moveHorizontal = drawing('move-horizontal', line(`M3.75 12h16.5${head('left', 3.75, 12, 3.75)}${head('right', 20.25, 12, 3.75)}`));
export const cornerDownLeft = drawing('corner-down-left', line(`M19.25 5v5.75a3.5 3.5 0 0 1-3.5 3.5h-11${head('left', 4.75, 14.25, 4.75)}`));
export const cornerUpLeft = drawing('corner-up-left', line(`M19.25 19v-5.75a3.5 3.5 0 0 0-3.5-3.5h-11${head('left', 4.75, 9.75, 4.75)}`));
export const undo2 = drawing('undo-2', line(`M4.75 9h9.5a5.25 5.25 0 0 1 0 10.5H9.5${head('left', 4.75, 9, 4.75)}`));
export const forward = drawing('forward', line(`M4.75 18.75v-4a5 5 0 0 1 5-5h9.5${head('right', 19.25, 9.75, 4.75)}`));
export const rotateCcw = drawing('rotate-ccw', line('M4.75 4.25V9H9.5M4.75 9a7.75 7.75 0 1 1-.35 4.5'));
export const rotateCw = drawing('rotate-cw', line('M19.25 4.25V9H14.5M19.25 9a7.75 7.75 0 1 0 .35 4.5'));
export const refreshCw = drawing('refresh-cw', line('M19.25 4.25V9H14.5M4.4 10.5A7.75 7.75 0 0 1 19.25 9M4.75 19.75V15H9.5M19.6 13.5A7.75 7.75 0 0 1 4.75 15'));

/* ---- Bigger, smaller, elsewhere ---- */

const OUT = [line('M10.5 5H7.25a3 3 0 0 0-3 3v8.75a3 3 0 0 0 3 3H16a3 3 0 0 0 3-3V13.5'), line('M14.5 4.25h5.25V9.5M19.75 4.25l-8.25 8.25')];
export const maximize2 = drawing('maximize-2', line('M14 4.75h5.25V10M19.25 4.75l-5.5 5.5M10 19.25H4.75V14M4.75 19.25l5.5-5.5'));
export const minimize2 = drawing('minimize-2', line('M13.75 5v5.25H19M13.75 10.25l5.5-5.5M10.25 19v-5.25H5M10.25 13.75l-5.5 5.5'));
export const expand = drawing('expand', line('M4.25 9V7.25a3 3 0 0 1 3-3H9M15 4.25h1.75a3 3 0 0 1 3 3V9M19.75 15v1.75a3 3 0 0 1-3 3H15M9 19.75H7.25a3 3 0 0 1-3-3V15'));
export const scaling = drawing('scaling', box(3.75, 3.75, 16.5, 16.5, 3), line('M12.5 8.25h3.25v3.25M11.5 15.75H8.25V12.5M15.75 8.25l-7.5 7.5'));
export const externalLink = drawing('external-link', ...OUT);
export const squareArrowOutUpRight = drawing('square-arrow-out-up-right', ...OUT);
export const logIn = drawing('log-in', line('M14 4.25h2.75a3 3 0 0 1 3 3v9.5a3 3 0 0 1-3 3H14'), line(`M4 12h10.5${head('right', 14.5, 12, 4.25)}`));
export const logOut = drawing('log-out', line('M10 4.25H7.25a3 3 0 0 0-3 3v9.5a3 3 0 0 0 3 3H10'), line(`M9.75 12h10.5${head('right', 20.25, 12, 4.25)}`));

const TRAY = line('M4.25 15v1.75a3 3 0 0 0 3 3h9.5a3 3 0 0 0 3-3V15');
export const upload = drawing('upload', TRAY, line(`M12 15V4.25${head('up', 12, 4.25, 4.5)}`));
export const download = drawing('download', TRAY, line(`M12 4.25V15${head('down', 12, 15, 4.5)}`));
export const send = drawing('send', line('m10.5 13.5-6.1-2.55a1 1 0 0 1 .07-1.87L19.1 3.95a.75.75 0 0 1 .95.95l-5.13 14.63a1 1 0 0 1-1.87.07zM10.5 13.5l4.25-4.25'));

export const link = drawing('link', ...['M9 8.25H6.25a3.75 3.75 0 0 0 0 7.5h4a3.75 3.75 0 0 0 3.6-2.7', 'M15 15.75h2.75a3.75 3.75 0 0 0 0-7.5h-4a3.75 3.75 0 0 0-3.6 2.7'].map((d) => turned(line(d), -45)));
export const link2 = drawing('link-2', line('M9.75 7.75H7.25a4.25 4.25 0 0 0 0 8.5h2.5M14.25 7.75h2.5a4.25 4.25 0 0 1 0 8.5h-2.5M8.5 12h7'));
export const unlink = drawing('unlink', ...['M8.5 8.25H6.25a3.75 3.75 0 0 0 0 7.5H8.5M15.5 8.25h2.25a3.75 3.75 0 0 1 0 7.5H15.5', 'M12 5v2.5M12 16.5V19'].map((d) => turned(line(d), -45)));

/* ---- Doing something to it ---- */

export const copy = drawing('copy', box(8.5, 8.5, 12, 12, 2.75), line('M5.5 15.5h-.25a1.75 1.75 0 0 1-1.75-1.75v-8.5c0-.97.78-1.75 1.75-1.75h8.5c.97 0 1.75.78 1.75 1.75v.25'));
export const clipboardCopy = drawing('clipboard-copy', line('M8.5 5H8a3 3 0 0 0-3 3v9.75a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3h-.5'), box(8.5, 3.25, 7, 3.5, 1.5), line(`M12 10.25v6.25${head('down', 12, 16.5, 2.75)}`));
export const trash2 = drawing('trash-2', line('M4.25 6.5h15.5M9 6.5V5.25c0-.97.78-1.75 1.75-1.75h2.5c.97 0 1.75.78 1.75 1.75V6.5'), line('m6 6.5.68 11.41a2.75 2.75 0 0 0 2.75 2.59h5.14a2.75 2.75 0 0 0 2.75-2.59L18 6.5M10 10.75v5.5M14 10.75v5.5'));
export const search = drawing('search', circle(10.75, 10.75, 6.75), line('m15.75 15.75 4.5 4.5'));

const PENCIL = line('M16.2 4.15a2.1 2.1 0 0 1 2.95 0l.7.7a2.1 2.1 0 0 1 0 2.95L8.9 18.75a2 2 0 0 1-.95.53l-3.2.8a.7.7 0 0 1-.85-.85l.8-3.2a2 2 0 0 1 .53-.95z');
const COLLAR = line('m13.75 6.6 3.65 3.65');
export const pencil = drawing('pencil', PENCIL, COLLAR);
export const pencilLine = drawing('pencil-line', PENCIL, COLLAR, line('M13.75 20.25h6.5'));
export const penLine = drawing('pen-line', PENCIL, line('M13.75 20.25h6.5'));
export const squarePen = drawing('square-pen', line('M11.25 4.75h-4a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-4'), line('M17.45 3.95a1.75 1.75 0 0 1 2.5 0l.1.1a1.75 1.75 0 0 1 0 2.5l-7 7a1.75 1.75 0 0 1-.8.45l-2.3.6a.55.55 0 0 1-.67-.67l.6-2.3a1.75 1.75 0 0 1 .45-.8z'));
export const scissors = drawing('scissors', circle(6.25, 6.75, 2.75), circle(6.25, 17.25, 2.75), line('M8.6 8.25 20 17.25M8.6 15.75 20 6.75'));
export const mousePointerClick = drawing('mouse-pointer-click', line('M10.4 9.45 19.6 12.8a.7.7 0 0 1 0 1.3l-3.3 1.35a1.5 1.5 0 0 0-.85.85l-1.35 3.3a.7.7 0 0 1-1.3 0L9.45 10.4a.75.75 0 0 1 .95-.95z'), line('M9 3.5v2M3.5 9h2M5.1 5.1l1.4 1.4'));
export const merge = drawing('merge', line(`M5.5 19.75c0-5.25 6.5-4.75 6.5-10M18.5 19.75c0-5.25-6.5-4.75-6.5-10V4.25${head('up', 12, 4.25, 4.25)}`));

/* ---- On and off: what is filled when it is on is a closed shape ---- */

const SLASH = line('m4.25 4.25 15.5 15.5');
export const pin = drawing('pin', line('M9.25 3.75h5.5a1 1 0 0 1 .99 1.13l-.6 4.5c-.07.5.13 1 .52 1.33l1.6 1.35c.48.4.74.98.74 1.6V14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-.34c0-.62.27-1.2.74-1.6l1.6-1.35c.4-.33.6-.83.52-1.33l-.6-4.5a1 1 0 0 1 .99-1.13z'), line('M12 15v5.25'));
export const pinOff = drawing('pin-off', line('M9.25 3.75h5.5a1 1 0 0 1 .99 1.13l-.6 4.5c-.07.5.13 1 .52 1.33l1.6 1.35c.48.4.74.98.74 1.6M8.86 9.38c.07.5-.12 1-.52 1.33l-1.6 1.35c-.47.4-.74.98-.74 1.6V14a1 1 0 0 0 1 1h8M12 15v5.25'), SLASH);
export const star = drawing('star', line('M11.34 4.26Q12 2.8 12.66 4.26L14.43 8.17Q14.76 8.9 15.56 8.99L19.83 9.46Q21.42 9.64 20.23 10.72L17.06 13.61Q16.47 14.15 16.63 14.94L17.5 19.14Q17.82 20.71 16.43 19.92L12.7 17.8Q12 17.4 11.3 17.8L7.57 19.92Q6.18 20.71 6.5 19.14L7.37 14.94Q7.53 14.15 6.94 13.61L3.77 10.72Q2.58 9.64 4.17 9.46L8.44 8.99Q9.24 8.9 9.57 8.17z'));
export const starOff = drawing('star-off', line('M10.2 6.78 11.34 4.26Q12 2.8 12.66 4.26L14.43 8.17Q14.76 8.9 15.56 8.99L19.83 9.46Q21.42 9.64 20.23 10.72L17.06 13.61M17.1 17.1l.4 2.04Q17.82 20.71 16.43 19.92L12.7 17.8Q12 17.4 11.3 17.8L7.57 19.92Q6.18 20.71 6.5 19.14L7.37 14.94Q7.53 14.15 6.94 13.61L3.77 10.72Q2.58 9.64 4.17 9.46L7.6 9.08'), SLASH);
export const eye = drawing('eye', line('M3.4 12.7a1.4 1.4 0 0 1 0-1.4C5.3 8 8.4 5.9 12 5.9s6.7 2.1 8.6 5.4a1.4 1.4 0 0 1 0 1.4c-1.9 3.3-5 5.4-8.6 5.4s-6.7-2.1-8.6-5.4z'), circle(12, 12, 2.75));
export const eyeOff = drawing('eye-off', line('M10.25 6.05A9.4 9.4 0 0 1 12 5.9c3.6 0 6.7 2.1 8.6 5.4a1.4 1.4 0 0 1 0 1.4 12 12 0 0 1-1.95 2.55M6.6 7.75a11.6 11.6 0 0 0-3.2 3.55 1.4 1.4 0 0 0 0 1.4c1.9 3.3 5 5.4 8.6 5.4a9.3 9.3 0 0 0 4.35-1.1M10.05 10.05a2.75 2.75 0 0 0 3.9 3.9'), SLASH);
export const play = drawing('play', line('M6.75 5.6v12.8a1.25 1.25 0 0 0 1.9 1.07l10.4-6.4a1.25 1.25 0 0 0 0-2.13L8.65 4.53a1.25 1.25 0 0 0-1.9 1.07z'));
export const pause = drawing('pause', box(6, 4.75, 4, 14.5, 1.5), box(14, 4.75, 4, 14.5, 1.5));
export const square = drawing('square', box(4.75, 4.75, 14.5, 14.5, 3));
export const circleStop = drawing('circle-stop', circle(12, 12, 8.75), box(9, 9, 6, 6, 1.5));

/* ---- Settings, filters ---- */

export const settings = drawing('settings', line('M8.56 6.05Q9.72 5.38 9.88 4.09Q10.05 2.81 11.85 2.81L12.15 2.81Q13.95 2.81 14.12 4.09Q14.28 5.38 15.44 6.05Q16.59 6.72 17.79 6.21Q18.99 5.71 19.89 7.27L20.04 7.54Q20.94 9.1 19.91 9.88Q18.87 10.66 18.87 12Q18.87 13.34 19.91 14.12Q20.94 14.9 20.04 16.46L19.89 16.73Q18.99 18.29 17.79 17.79Q16.59 17.28 15.44 17.95Q14.28 18.62 14.12 19.91Q13.95 21.19 12.15 21.19L11.85 21.19Q10.05 21.19 9.88 19.91Q9.72 18.62 8.56 17.95Q7.41 17.28 6.21 17.79Q5.01 18.29 4.11 16.73L3.96 16.46Q3.06 14.9 4.09 14.12Q5.13 13.34 5.13 12Q5.13 10.66 4.09 9.88Q3.06 9.1 3.96 7.54L4.11 7.27Q5.01 5.71 6.21 6.21Q7.41 6.72 8.56 6.05z'), circle(12, 12, 2.75));
export const settings2 = drawing('settings-2', circle(7.25, 7.5, 2.75), circle(16.75, 16.5, 2.75), line('M10 7.5h10M4 16.5h10'));
export const slidersHorizontal = drawing('sliders-horizontal', circle(15, 7.5, 2.5), circle(9, 16.5, 2.5), line('M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20'));
export const listFilter = drawing('list-filter', line('M4 7h16M7 12h10M10 17h4'));

/* ---- Lines of text, lists ---- */

export const alignLeft = drawing('align-left', line('M4 6.5h16M4 12h10M4 17.5h13'));
export const textAlignStart = drawing('text-align-start', line('M4 6.5h16M4 12h10M4 17.5h13'));
export const alignJustify = drawing('align-justify', line('M4 6.5h16M4 12h16M4 17.5h16'));
export const wrapText = drawing('wrap-text', line(`M4 6.5h16M4 17.5h4.5M4 12h12.75a2.75 2.75 0 0 1 0 5.5H12.5${head('left', 12.5, 17.5, 2.5)}`));
export const space = drawing('space', line('M4 9.75v2.5a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5v-2.5'));
export const textSearch = drawing('text-search', line('M4 6.5h16M4 12h5M4 17.5h5'), circle(15.5, 14.5, 3.5), line('m18.1 17.1 2.4 2.4'));
export const textSelect = drawing('text-select', line('M3.75 9h8M3.75 15h5.5'), line('M14.5 4.5c1.4 0 2.5.8 2.5 2v11c0 1.2-1.1 2-2.5 2M19.5 4.5c-1.4 0-2.5.8-2.5 2M19.5 19.5c-1.4 0-2.5-.8-2.5-2'));
export const list = drawing('list', ...[6.5, 12, 17.5].map((y) => dot(4.75, y)), line('M9 6.5h11M9 12h11M9 17.5h11'));
export const listOrdered = drawing('list-ordered', line('M10.5 6.75H20M10.5 17.25H20'), line('M4.25 5.25 5.75 4.5V9M4 15.9a1.45 1.45 0 0 1 2.8.5c0 1.4-2.8 1.9-2.8 3.6h3'));
export const listTodo = drawing('list-todo', box(3.5, 4.5, 5.25, 5.25, 1.75), line('m3.5 17 1.75 1.75 3.5-3.75'), line('M12.75 7.25h7.5M12.75 16.75h7.5'));
export const listChecks = drawing('list-checks', line('m3.5 7.5 1.75 1.75 3.5-3.75M3.5 17l1.75 1.75 3.5-3.75'), line('M12.75 7.25h7.5M12.75 16.75h7.5'));
export const listCollapse = drawing('list-collapse', line(`M11 6.5h9M11 12h9M11 17.5h9${head('right', 6.75, 12, 3)}`));
export const listRestart = drawing('list-restart', line('M4 6.5h16M4 12h5M4 17.5h5'), line('M12.5 10.75v3.25h3.25M12.5 14a4 4 0 1 1 .2 2.9'));

/* ---- Panels, columns, layouts ---- */

const FRAME = box(3.25, 4.5, 17.5, 15, 3);
export const panelLeft = drawing('panel-left', FRAME, line('M9.25 4.5v15'));
export const panelLeftOpen = drawing('panel-left-open', FRAME, line(`M9.25 4.5v15${head('right', 16.25, 12, 2.5)}`));
export const panelRight = drawing('panel-right', FRAME, line('M14.75 4.5v15'));
export const panelRightOpen = drawing('panel-right-open', FRAME, line(`M14.75 4.5v15${head('left', 7.75, 12, 2.5)}`));
export const panelRightClose = drawing('panel-right-close', FRAME, line(`M14.75 4.5v15${head('right', 10.25, 12, 2.5)}`));
export const columns2 = drawing('columns-2', FRAME, line('M12 4.5v15'));
export const columns3 = drawing('columns-3', FRAME, line('M9 4.5v15M15 4.5v15'));
export const pictureInPicture2 = drawing('picture-in-picture-2', line('M20.75 9.5v-2a3 3 0 0 0-3-3H6.25a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3H9.5'), box(12.75, 12.75, 8, 6.75, 2));
export const rectangleVertical = drawing('rectangle-vertical', box(5.75, 3.25, 12.5, 17.5, 3));
export const layoutGrid = drawing('layout-grid', ...[3.75, 13.5].flatMap((y) => [3.75, 13.5].map((left) => box(left, y, 6.75, 6.75, 2))));
export const table = drawing('table', FRAME, line('M3.25 9.5h17.5M3.25 14.5h17.5M12 9.5v10'));
export const table2 = drawing('table-2', FRAME, line('M3.25 9.5h17.5M9.25 9.5v10'));
export const squareKanban = drawing('square-kanban', box(3.75, 3.75, 16.5, 16.5, 3), line('M8 8v7.5M12 8v3.5M16 8v5.5'));
export const galleryThumbnails = drawing('gallery-thumbnails', box(3.25, 4, 17.5, 11.5, 3), line('M5.25 19.5h2.5M10.75 19.5h2.5M16.25 19.5h2.5'));
export const group = drawing('group', box(3.75, 3.75, 16.5, 7, 2.5), box(3.75, 13.25, 16.5, 7, 2.5));
