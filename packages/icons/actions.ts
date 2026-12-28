import { ANGLE, WEIGHT, bar, block, body, circle, disc, dot, drawing, head, hex, line, mark, mirror, plug, post, rect, strip, struck, turn, type Outline } from './draw.ts';

// What a button or a menu's item does, and where it goes: arrows, chevrons, ＋, ⋯, copy, delete, panels.
// What moves is a thick flat line; what is a thing (a bin, a pen, a panel) a solid with a hole. A family shares its shapes.

/* ---- ＋, ×, ✓ ---- */

export const plus = drawing('plus', line('M12 3.75v16.5M3.75 12h16.5'));
export const minus = drawing('minus', line('M3.75 12h16.5'));
export const x = drawing('x', line('m5.5 5.5 13 13M18.5 5.5l-13 13'));
export const check = drawing('check', line('m3.75 12.25 5.5 5.5L20.5 6.25'));
export const checkCheck = drawing('check-check', line('m1.5 12.5 4.75 4.75 9.5-9.75M12 17.25l.5.5L22.5 7.5'));
export const squareCheck = drawing('square-check', block(rect(3, 3, 18, 18), mark.check(12, 12, 4.75, WEIGHT.line)));
export const ellipsis = drawing('ellipsis', dot(4.75, 12, 1.75), dot(12, 12, 1.75), dot(19.25, 12, 1.75));
export const gripVertical = drawing('grip-vertical', ...[5.5, 12, 18.5].flatMap((y) => [dot(8.5, y), dot(15.5, y)]));

/* ---- Chevrons ---- */

export const chevronUp = drawing('chevron-up', line(head('up', 12, 9, 6)));
export const chevronDown = drawing('chevron-down', line(head('down', 12, 15, 6)));
export const chevronLeft = drawing('chevron-left', line(head('left', 9, 12, 6)));
export const chevronRight = drawing('chevron-right', line(head('right', 15, 12, 6)));
export const chevronsRight = drawing('chevrons-right', line(head('right', 11, 12, 5.75) + head('right', 18.5, 12, 5.75)));
export const chevronsUpDown = drawing('chevrons-up-down', line(head('up', 12, 4.5, 4.75) + head('down', 12, 19.5, 4.75)));
export const chevronsDownUp = drawing('chevrons-down-up', line(head('down', 12, 8.5, 4.75) + head('up', 12, 15.5, 4.75)));
export const circleChevronDown = drawing('circle-chevron-down', block(body.round, mark.chevron(12, 12.5, 90, 4, WEIGHT.line)));

/* ---- Arrows ---- */

export const arrowUp = drawing('arrow-up', line(`M12 20.5V5${head('up', 12, 5, 6.5)}`));
export const arrowDown = drawing('arrow-down', line(`M12 3.5V19${head('down', 12, 19, 6.5)}`));
export const arrowLeft = drawing('arrow-left', line(`M20.5 12H5${head('left', 5, 12, 6.5)}`));
export const arrowRight = drawing('arrow-right', line(`M3.5 12H19${head('right', 19, 12, 6.5)}`));
export const arrowUpRight = drawing('arrow-up-right', line('M6 18 17.5 6.5M7.5 6.5h10v10'));
export const arrowUpDown = drawing('arrow-up-down', line(`M7 20V4.5${head('up', 7, 4.5, 4)}M17 4v15.5${head('down', 17, 19.5, 4)}`));
export const arrowRightLeft = drawing('arrow-right-left', line(`M4 7h15.5${head('right', 19.5, 7, 4)}M20 17H4.5${head('left', 4.5, 17, 4)}`));
export const arrowUpToLine = drawing('arrow-up-to-line', line(`M4 3.75h16M12 21V9${head('up', 12, 9, 5.5)}`));
export const arrowDownToLine = drawing('arrow-down-to-line', line(`M4 20.25h16M12 3v12${head('down', 12, 15, 5.5)}`));
export const arrowLeftToLine = drawing('arrow-left-to-line', line(`M3.75 4v16M21 12H9${head('left', 9, 12, 5.5)}`));
export const arrowRightToLine = drawing('arrow-right-to-line', line(`M20.25 4v16M3 12h12${head('right', 15, 12, 5.5)}`));
export const arrowDownAZ = drawing('arrow-down-a-z', line(`M6.75 3.5V19${head('down', 6.75, 19, 4)}`), line('m13.5 10.75 3.25-7 3.25 7M14.5 8.5h4.5M13.75 14.25h5.5l-5 5.75h6'));
export const moveHorizontal = drawing('move-horizontal', line(`M4 12h16${head('left', 4, 12, 4.25)}${head('right', 20, 12, 4.25)}`));
export const cornerDownLeft = drawing('corner-down-left', line(`M19.75 4v10.5H5${head('left', 5, 14.5, 5)}`));
export const cornerUpLeft = drawing('corner-up-left', line(`M19.75 20V9.5H5${head('left', 5, 9.5, 5)}`));
export const undo2 = drawing('undo-2', line(`M5 8.75h11l3.75 5-3.75 5H9${head('left', 5, 8.75, 5)}`));
export const forward = drawing('forward', line(`M4.25 19.5v-9.75H19${head('right', 19, 9.75, 5)}`));
export const rotateCcw = drawing('rotate-ccw', line('M4.5 3v6.25h6.25M5 9.25a7.75 7.75 0 1 1-.5 4.75'));
export const rotateCw = drawing('rotate-cw', line('M19.5 3v6.25h-6.25M19 9.25a7.75 7.75 0 1 0 .5 4.75'));
export const refreshCw = drawing('refresh-cw', line('M19.5 3v6.25h-6.25M4.3 10.5A7.75 7.75 0 0 1 19 9.25M4.5 21v-6.25h6.25M19.7 13.5A7.75 7.75 0 0 1 5 14.75'));

/* ---- Bigger, smaller, elsewhere ---- */

const OUT = line('M10.5 5.25H4.25v14.5h14.5V13.5M13.5 4.25h6.25v6.25M19.75 4.25 11 13');
export const maximize2 = drawing('maximize-2', line('M13.5 4.75h5.75v5.75M19.25 4.75l-6 6M10.5 19.25H4.75V13.5M4.75 19.25l6-6'));
export const minimize2 = drawing('minimize-2', line('M13.75 4.5v5.75h5.75M13.75 10.25l6.5-6.5M10.25 19.5v-5.75H4.5M10.25 13.75l-6.5 6.5'));
export const expand = drawing('expand', line('M4.25 9.5V4.25H9.5M14.5 4.25h5.25V9.5M19.75 14.5v5.25H14.5M9.5 19.75H4.25V14.5'));
export const scaling = drawing('scaling', block(rect(3, 3, 18, 18), [[17, 7], [17, 13], [14.9, 10.9], [10.9, 14.9], [13, 17], [7, 17], [7, 11], [9.1, 13.1], [13.1, 9.1], [11, 7]]));
/** Two of a carpenter's squares, one over the other: what is between them stays. */
export const crop = drawing('crop', line('M6.75 1.75v15.5h15.5M1.75 6.75h15.5v15.5'));
export const externalLink = drawing('external-link', OUT);
export const logIn = drawing('log-in', line(`M13.5 4.25h6.25v15.5H13.5M3 12h10.5${head('right', 13.5, 12, 4.5)}`));
export const logOut = drawing('log-out', line(`M10.5 4.25H4.25v15.5h6.25M9 12h10.5${head('right', 19.5, 12, 4.5)}`));

const TRAY = 'M4.25 14v5.75h15.5V14';
export const upload = drawing('upload', line(`${TRAY}M12 15.5V4.5${head('up', 12, 4.5, 5)}`));
export const download = drawing('download', line(`${TRAY}M12 3v11${head('down', 12, 14, 5)}`));
export const send = drawing('send', block([[1.75, 10.25], [22.25, 1.75], [13.75, 22.25], [10.75, 13.25]], strip([[11.9, 12.1], [16.5, 7.5]], WEIGHT.fine)));

const LINKS = strip([[10.25, 7.25], [5, 7.25], [2.5, 12], [5, 16.75], [10.25, 16.75]], WEIGHT.line);
export const link = drawing('link', block(...[LINKS, mirror(LINKS), bar(7.5, 12, 9, WEIGHT.line)].map((each) => turn(each, -ANGLE.point))));
export const link2 = drawing('link-2', block(LINKS, mirror(LINKS), bar(7.5, 12, 9, WEIGHT.line)));
export const unlink = drawing('unlink', block(...[LINKS, mirror(LINKS)].map((each) => turn(each, -ANGLE.point)), ...[post(12, 1, 3.5, WEIGHT.line), post(12, 19.5, 3.5, WEIGHT.line)].map((each) => turn(each, -ANGLE.point))));

/* ---- Doing something to it ---- */

export const copy = drawing('copy', block(body.front, body.behind));
/** A clipboard: its clip apart from its board. */
const BOARD: Outline[] = [[[3.75, 3.5], [6, 3.5], [6, 8], [18, 8], [18, 3.5], [20.25, 3.5], [20.25, 22], [3.75, 22]], rect(8, 1.75, 8, 4.25)];
export const clipboardCopy = drawing('clipboard-copy', block(...BOARD, mark.arrow(12, 15, 90, 4)));
export const trash2 = drawing('trash-2', block([[8, 1.75], [16, 1.75], [16, 4], [21.5, 4], [21.5, 7], [2.5, 7], [2.5, 4], [8, 4]], [[4, 9], [20, 9], [18.5, 22.25], [5.5, 22.25]], post(9.45, 11.75, 7.25, WEIGHT.fine), post(14.55, 11.75, 7.25, WEIGHT.fine)));
export const search = drawing('search', circle(10.25, 10.25, 6.75), line('m15 15 6.5 6.5'));

/** A pencil, its rubber apart. */
const PENCIL: Outline[] = [[[2.5, 21.5], [3.75, 15.25], [14.25, 4.75], [19.25, 9.75], [8.75, 20.25]], [[15.75, 3.25], [17.5, 1.5], [22.5, 6.5], [20.75, 8.25]]];
const PEN_LINE = bar(13, 20.25, 9, WEIGHT.line);
export const pencil = drawing('pencil', block(...PENCIL));
export const pencilLine = drawing('pencil-line', block(...PENCIL, PEN_LINE));
/** A pen over a sheet, the sheet cut away round it. */
export const PEN_OVER: Outline = [[8, 16], [8.9, 11.6], [18.4, 2.1], [21.9, 5.6], [12.4, 15.1]];
export const penSheet = (left: number, top: number): Outline => [[left, top], [18 - top, top], [6.75, 11.25], [5.25, 18.75], [12.75, 17.25], [19.5, 10.5], [19.5, 22], [left, 22]];
export const squarePen = drawing('square-pen', block(penSheet(2, 4.5), PEN_OVER));
export const scissors = drawing('scissors', block(hex(6, 6, 4.25), hex(6, 6, 1.6), hex(6, 18, 4.25), hex(6, 18, 1.6)), line('M9 7.75 21 18.5M9 16.25 21 5.5'));
export const mousePointerClick = drawing('mouse-pointer-click', block([[8.25, 8.25], [22.5, 13], [16.25, 16.25], [13, 22.5]], post(8.62, 1.5, 4), bar(1.5, 8.62, 4, WEIGHT.mark), strip([[2.75, 2.75], [5.75, 5.75]])));
export const merge = drawing('merge', line(`M5 20.5l7-7.5 7 7.5M12 14V5${head('up', 12, 5, 5)}`));

/* ---- On and off: what is on has its hole closed ---- */

const starAt = (r: number, waist: number): Outline => Array.from({ length: 10 }, (_, at) => { const [reach, angle] = [at % 2 ? waist : r, ((at * 36 - 90) * Math.PI) / 180]; return [12 + reach * Math.cos(angle), 12.9 + reach * Math.sin(angle)] as const; });
const STAR = starAt(11.6, 5.4);
const PIN: Outline = [[7, 1.75], [17, 1.75], [17, 4.25], [15.5, 4.25], [15.5, 9.5], [19.5, 13], [19.5, 15.75], [13.25, 15.75], [13.25, 22.5], [10.75, 22.5], [10.75, 15.75], [4.5, 15.75], [4.5, 13], [8.5, 9.5], [8.5, 4.25], [7, 4.25]];
export const pin = drawing('pin', block(PIN));
export const pinOff = drawing('pin-off', struck(PIN));
export const star = drawing('star', block(STAR, starAt(5.9, 2.75)), plug(STAR));
export const starOff = drawing('star-off', struck(STAR));
const EYE: Outline[] = [[[1, 12], [6.75, 5], [17.25, 5], [23, 12], [17.25, 19], [6.75, 19]], disc(12, 12, 4.5), disc(12, 12, 2.1)];
export const eye = drawing('eye', block(...EYE));
export const eyeOff = drawing('eye-off', struck(...EYE));
export const play = drawing('play', block([[5.5, 2.5], [21.5, 12], [5.5, 21.5]]));
export const pause = drawing('pause', block(rect(5, 3.5, 5, 17), rect(14, 3.5, 5, 17)));
export const square = drawing('square', block(rect(4, 4, 16, 16), rect(6.5, 6.5, 11, 11)), plug(rect(4, 4, 16, 16)));
export const circleStop = drawing('circle-stop', block(body.round, rect(8.5, 8.5, 7, 7)));

/* ---- Settings, filters ---- */

const GEAR: Outline = [0, 60, 120, 180, 240, 300].flatMap((at) => ([[7.9, -20], [11, -14], [11, 14], [7.9, 20]] as const).map(([r, off]) => { const angle = ((at + off) * Math.PI) / 180; return [12 + r * Math.cos(angle), 12 + r * Math.sin(angle)] as const; }));
export const settings = drawing('settings', block(GEAR, hex(12, 12, 4)));
export const settings2 = drawing('settings-2', block(hex(7, 6.75, 4.5), bar(13, 6.75, 9, WEIGHT.line), hex(17, 17.25, 4.5), bar(2, 17.25, 9, WEIGHT.line)));
export const slidersHorizontal = drawing('sliders-horizontal', block(hex(16, 6.75, 4.5), bar(2, 6.75, 8, WEIGHT.line), hex(8, 17.25, 4.5), bar(14, 17.25, 8, WEIGHT.line)));
export const listFilter = drawing('list-filter', line('M3 6h18M6.5 12h11M10 18h4'));

/* ---- Lines of text, lists ---- */

export const alignLeft = drawing('align-left', line('M3 6h18M3 12h10.5M3 18h14'));
export const alignJustify = drawing('align-justify', line('M3 6h18M3 12h18M3 18h18'));
export const wrapText = drawing('wrap-text', line(`M3 5h18M3 18h5M3 11.5h17V18h-6${head('left', 14, 18, 3)}`));
export const space = drawing('space', line('M3.75 8.5v7h16.5v-7'));
export const textSearch = drawing('text-search', line('M3 6h18M3 12h5.5M3 18h5.5'), block(...mark.lens(16, 15.25, 4.75, WEIGHT.mark)));
export const textSelect = drawing('text-select', line('M2.5 9h9M2.5 15h6'), line('M13.5 4.25h3.25v15.5H13.5M20 4.25h-3.25M20 19.75h-3.25'));
export const list = drawing('list', ...[6, 12, 18].map((y) => dot(4.25, y)), line('M8.5 6H21M8.5 12H21M8.5 18H21'));
export const listOrdered = drawing('list-ordered', line('M10 6h11M10 18h11'), block(strip([[3, 4.25], [5.5, 4.25], [5.5, 9.75]], WEIGHT.fine), strip([[2.75, 14.75], [6, 14.75], [6, 17.5], [3.75, 17.5], [3.75, 20.25], [7, 20.25]], WEIGHT.fine)));
export const listTodo = drawing('list-todo', block(rect(2.5, 3.5, 7, 7)), line('m2.5 16.75 2.5 2.5 4.75-5M13 7h8.5M13 17h8.5'));
export const listChecks = drawing('list-checks', line('m2.5 6.75 2.5 2.5 4.75-5M2.5 16.75l2.5 2.5 4.75-5M13 7h8.5M13 17h8.5'));
export const listCollapse = drawing('list-collapse', line(`M11.5 6H21M11.5 12H21M11.5 18H21${head('right', 6.5, 12, 3.5)}`));
export const indentIncrease = drawing('list-indent-increase', line(`M3 5h18M12.5 12H21M3 19h18${head('right', 8, 12, 3.75)}`));
export const indentDecrease = drawing('list-indent-decrease', line(`M3 5h18M12.5 12H21M3 19h18${head('left', 3.75, 12, 3.75)}`));
export const listRestart = drawing('list-restart', line('M3 6h18M3 12h5M3 18h5M12.25 9.75v4.5h4.5M12.5 14.25a4.25 4.25 0 1 1 .25 3.25'));

/* ---- Panels, columns, layouts: the panel meant is the solid, the rest of the window the hole ---- */

const REST_RIGHT = rect(11, 6, 8.75, 12);
export const panelLeft = drawing('panel-left', block(body.window, REST_RIGHT));
export const panelLeftOpen = drawing('panel-left-open', block(body.window, REST_RIGHT, mark.chevron(15.4, 12, 0, 2.75, WEIGHT.fine)));
export const panelRight = drawing('panel-right', block(body.window, mirror(REST_RIGHT)));
export const panelRightOpen = drawing('panel-right-open', block(body.window, mirror(REST_RIGHT), mark.chevron(8.6, 12, 180, 2.75, WEIGHT.fine)));
export const panelRightClose = drawing('panel-right-close', block(body.window, mirror(REST_RIGHT), mark.chevron(8.6, 12, 0, 2.75, WEIGHT.fine)));
export const columns2 = drawing('columns-2', block(rect(2, 3.75, 9, 16.5), rect(13, 3.75, 9, 16.5)));
export const columns3 = drawing('columns-3', block(...[2, 9.25, 16.5].map((left) => rect(left, 3.75, 5.5, 16.5))));
export const columns4 = drawing('columns-4', block(...[2, 7.5, 13, 18.5].map((left) => rect(left, 3.75, 3.5, 16.5))));
export const columns5 = drawing('columns-5', block(...[2, 6.4, 10.8, 15.2, 19.6].map((left) => rect(left, 3.75, 2.4, 16.5))));
export const pictureInPicture2 = drawing('picture-in-picture-2', block([[2, 3.75], [22, 3.75], [22, 10.5], [10.5, 10.5], [10.5, 20.25], [2, 20.25]], rect(12.5, 12.5, 9.5, 7.75)));
export const rectangleVertical = drawing('rectangle-vertical', block(rect(5, 2, 14, 20), rect(7.5, 4.5, 9, 15)), plug(rect(5, 2, 14, 20)));
export const layoutGrid = drawing('layout-grid', block(...[2.5, 13.25].flatMap((y) => [2.5, 13.25].map((left) => body.tile(left, y)))));
export const table = drawing('table', block(rect(2, 3.75, 20, 4.75), ...[10.25, 16].flatMap((y) => [2, 12.9].map((left) => rect(left, y, 9.1, 4.25)))));
export const table2 = drawing('table-2', block(rect(2, 3.75, 20, 5), rect(2, 10.75, 6.25, 9.5), rect(10.25, 10.75, 11.75, 9.5)));
export const squareKanban = drawing('square-kanban', block(rect(3, 3, 18, 18), post(7.5, 6.25, 11.5, WEIGHT.line), post(12, 6.25, 5.5, WEIGHT.line), post(16.5, 6.25, 8.5, WEIGHT.line)));
export const galleryThumbnails = drawing('gallery-thumbnails', block(rect(2, 3.5, 20, 12), rect(2, 17.75, 5.25, 3), rect(9.4, 17.75, 5.25, 3), rect(16.75, 17.75, 5.25, 3)));
export const group = drawing('group', block(rect(2.5, 2.5, 19, 8.5), rect(2.5, 13, 19, 8.5)));

/** Shared with objects.ts. */
export { BOARD };
