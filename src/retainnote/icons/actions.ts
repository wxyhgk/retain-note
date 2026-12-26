import { box, circle, dot, drawing, hex, line, type Shape } from './draw.ts';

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

const CHECK = 'm4 12.25 5.5 5.5L20 7.25';
export const plus = drawing('plus', line('M12 4v16M4 12h16'));
export const minus = drawing('minus', line('M4 12h16'));
export const x = drawing('x', line('m5.5 5.5 13 13M18.5 5.5l-13 13'));
export const check = drawing('check', line(CHECK));
export const checkCheck = drawing('check-check', line('m2.25 12.75 4.25 4.25 8.75-8.75M11.75 15.75 13 17l8.75-8.75'));
export const squareCheck = drawing('square-check', box(4, 4, 16, 16), line('m7.75 12 3 3 5.5-5.5'));
export const ellipsis = drawing('ellipsis', dot(5, 12, 1.55), dot(12, 12, 1.55), dot(19, 12, 1.55));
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

const OUT = [line('M10.5 5H4v15h15v-6.5'), line('M14 4h6v6M20 4l-9 9')];
export const maximize2 = drawing('maximize-2', line('M14 4.75h5.25V10M19.25 4.75l-5.5 5.5M10 19.25H4.75V14M4.75 19.25l5.5-5.5'));
export const minimize2 = drawing('minimize-2', line('M13.75 5v5.25H19M13.75 10.25l5.5-5.5M10.25 19v-5.25H5M10.25 13.75l-5.5 5.5'));
export const expand = drawing('expand', line('M4.25 9V7.25a3 3 0 0 1 3-3H9M15 4.25h1.75a3 3 0 0 1 3 3V9M19.75 15v1.75a3 3 0 0 1-3 3H15M9 19.75H7.25a3 3 0 0 1-3-3V15'));
export const scaling = drawing('scaling', box(3.75, 3.75, 16.5, 16.5, 3), line('M12.5 8.25h3.25v3.25M11.5 15.75H8.25V12.5M15.75 8.25l-7.5 7.5'));
export const externalLink = drawing('external-link', ...OUT);
export const squareArrowOutUpRight = drawing('square-arrow-out-up-right', ...OUT);
export const logIn = drawing('log-in', line('M14 4.25h2.75a3 3 0 0 1 3 3v9.5a3 3 0 0 1-3 3H14'), line(`M4 12h10.5${head('right', 14.5, 12, 4.25)}`));
export const logOut = drawing('log-out', line('M10 4.25H7.25a3 3 0 0 0-3 3v9.5a3 3 0 0 0 3 3H10'), line(`M9.75 12h10.5${head('right', 20.25, 12, 4.25)}`));

const TRAY = line('M4 15v5h16v-5');
export const upload = drawing('upload', TRAY, line(`M12 15V4.25${head('up', 12, 4.25, 4.5)}`));
export const download = drawing('download', TRAY, line(`M12 4.25V15${head('down', 12, 15, 4.5)}`));
export const send = drawing('send', line('M20 4 3.75 10l6.75 3.5L14 20.25zM10.5 13.5l4-4'));

export const link = drawing('link', ...['M10.25 8H3.5v8h6.75', 'M13.75 8h6.75v8h-6.75', 'M8 12h8'].map((d) => turned(line(d), -45)));
export const link2 = drawing('link-2', line('M10.25 7.5H3.5v9h6.75M13.75 7.5h6.75v9h-6.75M8 12h8'));
export const unlink = drawing('unlink', ...['M8.5 8h-5v8h5M15.5 8h5v8h-5', 'M12 4.5v3M12 16.5v3'].map((d) => turned(line(d), -45)));

/* ---- Doing something to it ---- */

export const copy = drawing('copy', box(9, 9, 11, 11), line('M6.5 15H4V4h11v2.5'));
export const clipboardCopy = drawing('clipboard-copy', line('M8.5 5H8a3 3 0 0 0-3 3v9.75a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3h-.5'), box(8.5, 3.25, 7, 3.5, 1.5), line(`M12 10.25v6.25${head('down', 12, 16.5, 2.75)}`));
export const trash2 = drawing('trash-2', line('M3.5 6.5h17M9 6.5V4h6v2.5M5.75 6.5 6.75 20h10.5l1-13.5M10 10.25v6.25M14 10.25v6.25'));
export const search = drawing('search', hex(10.5, 10.5, 7.25), line('m15 15 5.75 5.75'));

const PENCIL = line('M15.75 4 20 8.25 8.25 20H4v-4.25z');
const COLLAR = line('M12.25 7.5 16.5 11.75');
export const pencil = drawing('pencil', PENCIL, COLLAR);
export const pencilLine = drawing('pencil-line', PENCIL, COLLAR, line('M13 20h7.5'));
export const penLine = drawing('pen-line', PENCIL, line('M13 20h7.5'));
export const squarePen = drawing('square-pen', line('M11 5H4v15h15v-7'), line('M17.75 3 21 6.25 12.75 14.5H9.5v-3.25z'));
export const scissors = drawing('scissors', circle(6.25, 6.75, 2.75), circle(6.25, 17.25, 2.75), line('M8.6 8.25 20 17.25M8.6 15.75 20 6.75'));
export const mousePointerClick = drawing('mouse-pointer-click', line('m9.5 9.5 11 4-5 2-2 5z'), line('M9 3.5v2.5M3.5 9H6M4.75 4.75 6.5 6.5'));
export const merge = drawing('merge', line(`M5.5 19.75c0-5.25 6.5-4.75 6.5-10M18.5 19.75c0-5.25-6.5-4.75-6.5-10V4.25${head('up', 12, 4.25, 4.25)}`));

/* ---- On and off: what is filled when it is on is a closed shape ---- */

const SLASH = line('m4.25 4.25 15.5 15.5');
export const pin = drawing('pin', line('M8 4h8M9 4v6l-3 3.5V15h12v-1.5L15 10V4M12 15v5.75'));
export const pinOff = drawing('pin-off', line('M8 4h8M15 4v6l2.25 2.6M9 9v1l-3 3.5V15h9M12 15v5.75'), SLASH);
export const star = drawing('star', line('M12 4.25l2.35 5.1 5.6.7-4.15 3.8 1.1 5.5L12 16.6l-4.9 2.75 1.1-5.5-4.15-3.8 5.6-.7z'));
export const starOff = drawing('star-off', line('m10.6 7.3 1.4-3.05 2.35 5.1 5.6.7-3.4 3.1M8 9.55l-3.95.5 4.15 3.8-1.1 5.5L12 16.6l4.9 2.75'), SLASH);
export const eye = drawing('eye', line('M2.75 12 7.75 6h8.5l5 6-5 6h-8.5z'), circle(12, 12, 2.25));
export const eyeOff = drawing('eye-off', line('M10.25 6h6l5 6-3 3.6M6.5 7.5 2.75 12l5 6h7.5'), SLASH);
export const play = drawing('play', line('M6.5 4.5v15L19.5 12z'));
export const pause = drawing('pause', line('M8.25 4.5v15M15.75 4.5v15'));
export const square = drawing('square', box(5, 5, 14, 14));
export const circleStop = drawing('circle-stop', circle(12, 12, 8.75), box(9, 9, 6, 6, 1.5));

/* ---- Settings, filters ---- */

export const settings = drawing('settings', hex(12, 12, 9), hex(12, 12, 3.25));
export const settings2 = drawing('settings-2', box(4.5, 4.75, 5, 5), box(14.5, 14.25, 5, 5), line('M9.5 7.25h11M3.5 16.75h11'));
export const slidersHorizontal = drawing('sliders-horizontal', box(12.5, 4.75, 5, 5), box(6.5, 14.25, 5, 5), line('M3.5 7.25h9M17.5 7.25h3M3.5 16.75h3M11.5 16.75h9'));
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

const FRAME = box(3.5, 4.5, 17, 15);
export const panelLeft = drawing('panel-left', FRAME, line('M9.5 4.5v15'));
export const panelLeftOpen = drawing('panel-left-open', FRAME, line(`M9.5 4.5v15${head('right', 16.25, 12, 2.5)}`));
export const panelRight = drawing('panel-right', FRAME, line('M14.5 4.5v15'));
export const panelRightOpen = drawing('panel-right-open', FRAME, line(`M14.5 4.5v15${head('left', 7.75, 12, 2.5)}`));
export const panelRightClose = drawing('panel-right-close', FRAME, line(`M14.5 4.5v15${head('right', 10.25, 12, 2.5)}`));
export const columns2 = drawing('columns-2', FRAME, line('M12 4.5v15'));
export const columns3 = drawing('columns-3', FRAME, line('M9 4.5v15M15 4.5v15'));
export const pictureInPicture2 = drawing('picture-in-picture-2', line('M20.75 9.5v-2a3 3 0 0 0-3-3H6.25a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3H9.5'), box(12.75, 12.75, 8, 6.75, 2));
export const rectangleVertical = drawing('rectangle-vertical', box(5.75, 3.25, 12.5, 17.5, 3));
export const layoutGrid = drawing('layout-grid', ...[4, 14].flatMap((y) => [4, 14].map((left) => box(left, y, 6, 6))));
export const table = drawing('table', FRAME, line('M3.5 9.5h17M3.5 14.5h17M12 9.5v10'));
export const table2 = drawing('table-2', FRAME, line('M3.5 9.5h17M9.5 9.5v10'));
export const squareKanban = drawing('square-kanban', box(3.75, 3.75, 16.5, 16.5, 3), line('M8 8v7.5M12 8v3.5M16 8v5.5'));
export const galleryThumbnails = drawing('gallery-thumbnails', box(3.25, 4, 17.5, 11.5, 3), line('M5.25 19.5h2.5M10.75 19.5h2.5M16.25 19.5h2.5'));
export const group = drawing('group', box(4, 4, 16, 6), box(4, 14, 16, 6));
