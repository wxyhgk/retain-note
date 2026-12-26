import { BOARD, PEN_OVER, penSheet } from './actions.ts';
import { arcBand, block, circle, clip, disc, drawing, hex, line, mark, mirror, plug, rect, strip, struck, turn, type Outline, type Shape } from './draw.ts';

// What a thing is: pages, folders, files, AI, services, states (done, failed, waiting).
//
// Each family has one solid body (a page, a folder, a bubble, a hexagon, a shield, a window…), and what tells its members
// apart is a mark cut out of it, from the same few marks (draw.ts). A body spans 2–22; a cut or the gap between two solids
// is 2 units or more: at 14px that is over a pixel.

const point = (x: number, y: number, r: number, degrees: number) => `${Math.round((x + r * Math.cos((degrees * Math.PI) / 180)) * 100) / 100} ${Math.round((y + r * Math.sin((degrees * Math.PI) / 180)) * 100) / 100}`;
/** Part of a circle, as a line: clockwise from one angle to another (0 is to the right, -90 up). */
const arc = (x: number, y: number, r: number, from: number, to: number) => line(`M${point(x, y, r, from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(x, y, r, to)}`);

// Pages and files: a sheet with the logo's shoulder.
const PAGE: Outline = [[4, 1.75], [12.5, 1.75], [20, 6], [20, 22.25], [4, 22.25]];
const page = (name: string, ...marks: Outline[]) => drawing(name, block(PAGE, ...marks));
const CODE = (x: number, y: number) => [mark.chevron(x - 3, y, 180, 2.9), mark.chevron(x + 3, y, 0, 2.9)];
const PICTURE: Outline = [[7, 18.75], [10.4, 13.25], [12.5, 16], [13.9, 14.2], [17, 18.75]];
export const file = drawing('file', block([[4, 1.75], [11.25, 1.75], [11.25, 9.25], [20, 9.25], [20, 22.25], [4, 22.25]], [[13.5, 1.75], [20, 7], [13.5, 7]]));
export const fileText = page('file-text', rect(7.5, 10.25, 9, 2.25), rect(7.5, 15.25, 5.5, 2.25));
/** The page open in the tree: the logo itself, nearly. Its foot is the lime. */
const foot = (outline: Outline): Shape => ['path', { ...block(outline)[1], fill: 'var(--retainnote-lime)' }];
export const fileCurrent = drawing('file-text', block([[3.5, 1.75], [12.25, 1.75], [19.75, 6], [19.75, 13], [10, 13], [17.6, 22.25], [3.5, 22.25]], rect(7, 7.6, 8.75, 2.3)), foot([[10, 13], [16.4, 13], [24, 22.25], [17.6, 22.25]]));
export const tableCurrent = drawing('table-2', block(rect(2, 3.75, 20, 5), rect(2, 10.75, 6.25, 9.5)), foot([[10.25, 10.75], [16.5, 10.75], [24.25, 20.25], [18, 20.25]]));
export const fileSearch = page('file-search', ...mark.lens(12, 13.75));
export const filePlus = page('file-plus', mark.plus(12, 13.5, 4));
export const filePlus2 = page('file-plus-corner', mark.plus(12, 13.5, 4));
export const fileX = page('file-x', mark.cross(12, 13.5));
export const fileX2 = page('file-x-corner', mark.cross(12, 13.5));
export const fileCheck = page('file-check', mark.check(12, 13.5));
export const fileQuestion = page('file-question-mark', ...mark.ask(12, 13));
export const fileCode = page('file-code', ...CODE(12, 13.5));
export const fileCode2 = page('file-code-corner', ...CODE(12, 13.5));
export const fileSpreadsheet = page('file-spreadsheet', ...[10.25, 15.25].flatMap((y) => [rect(7, y, 4, 3), rect(13, y, 4, 3)]));
export const fileImage = page('file-image', PICTURE, rect(7.5, 8.25, 2.75, 2.75));
export const fileArchive = page('file-archive', rect(8, 4.5, 2.25, 2.25), rect(8, 8.75, 2.25, 2.25), rect(7, 13, 4.25, 5.5));
export const fileInput = page('file-input', mark.arrow(12, 13.5, 0, 4.5));
export const fileSymlink = page('file-symlink', mark.arrow(12, 13.5, -45, 4.5));
export const fileStack = drawing('file-stack', block([[8, 1.75], [15, 1.75], [21, 5.25], [21, 17], [8, 17]], [[3, 6.5], [6, 6.5], [6, 19], [16.5, 19], [16.5, 22.25], [3, 22.25]]));

// Folders.
const FOLDER: Outline = [[2, 3.5], [9, 3.5], [11.5, 6.75], [22, 6.75], [22, 20.75], [2, 20.75]];
const folderWith = (name: string, ...marks: Outline[]) => drawing(name, block(FOLDER, ...marks));
export const folder = folderWith('folder');
export const folderOpen = drawing('folder-open', block([[1.5, 3.5], [8.5, 3.5], [11, 6.75], [19.5, 6.75], [19.5, 9.25], [5.25, 9.25], [1.5, 17.5]], [[6.6, 11.25], [23.25, 11.25], [19, 20.75], [2.35, 20.75]]));
export const folderPlus = folderWith('folder-plus', mark.plus(12, 13.75, 4));
export const folderMinus = folderWith('folder-minus', mark.minus(12, 13.75, 4));
export const folderInput = folderWith('folder-input', mark.arrow(12, 13.75, 0, 4.5));
export const folderUp = folderWith('folder-up', mark.arrow(12, 13.75, -90, 4.25));
export const folderSearch = folderWith('folder-search', ...mark.lens(12, 13.5));
export const folders = drawing('folders', block([[6.75, 2.5], [12, 2.5], [14.25, 5.25], [22.5, 5.25], [22.5, 16.25], [6.75, 16.25]], [[1.5, 7.5], [4.75, 7.5], [4.75, 18.25], [18.5, 18.25], [18.5, 21.5], [1.5, 21.5]]));

// Books and papers.
const RINGS = [6, 11, 16].map((y) => rect(4, y, 3, 2.1));
export const notebook = drawing('notebook', block(rect(4, 2, 16, 20), ...RINGS, rect(10, 6, 6.75, 2.25)));
export const notebookPen = drawing('notebook-pen', block(penSheet(3.75, 3), ...[6, 11, 16].map((y) => rect(1, y, 2.75, 2.2))), block(PEN_OVER));
const LEAF: Outline = [[1.5, 3.5], [11, 6.25], [11, 21.25], [1.5, 18.5]];
const leafText = [8, 12.5].map((y) => strip([[4, y], [8.6, y + 1.33]], 2));
export const bookOpen = drawing('book-open', block(LEAF, mirror(LEAF)));
export const bookOpenText = drawing('book-open-text', block(LEAF, mirror(LEAF), ...leafText, ...leafText.map(mirror)));
export const library = drawing('library', block(rect(2, 3, 5, 18.25), rect(2, 15.25, 5, 2), rect(9, 3, 5, 18.25), rect(9, 15.25, 5, 2), [[15.4, 4.6], [19.4, 3.5], [23, 20], [19, 21.1]]));
export const newspaper = drawing('newspaper', block(rect(7, 3.5, 15.5, 17.25), rect(1.5, 8, 3.5, 12.75), rect(10, 6.75, 9.5, 3), rect(10, 12, 9.5, 2.1), rect(10, 16, 5.5, 2.1)));
export const clipboardList = drawing('clipboard-list', block(...BOARD, rect(7.25, 11, 9.5, 2.1), rect(7.25, 15.75, 6, 2.1)));
const MARKS = [1.75, 13.25].map((x): Outline => [[x, 5], [x + 9, 5], [x + 9, 13], [x + 5.5, 19.5], [x + 1.75, 19.5], [x + 4.25, 13.75], [x, 13.75]]);
export const quote = drawing('quote', block(...MARKS));
export const textQuote = drawing('text-quote', line('M4 4v16M9 6h12.5M9 12h12.5M9 18h7.5'));
export const tags = drawing('tags', block([[1.25, 3.25], [9.5, 3.25], [18.25, 12], [9.75, 20.5], [1.25, 12]], hex(6.1, 8, 2.1)), block(strip([[14, 3.4], [22.1, 11.5], [14.7, 18.9]], 2.4)));
const RIBBON: Outline = [[4.5, 1.75], [19.5, 1.75], [19.5, 22.25], [12, 17.25], [4.5, 22.25]];
export const bookmark = drawing('bookmark', block(RIBBON, [[7.1, 4.35], [16.9, 4.35], [16.9, 17.4], [12, 14.15], [7.1, 17.4]]), plug(RIBBON));
export const bookmarkPlus = drawing('bookmark-plus', block(RIBBON, mark.plus(12, 9.5, 4)));
export const paperclip = drawing('paperclip', block(turn(strip([[16.75, 8], [16.75, 17.5], [14, 21.5], [10, 21.5], [7.25, 17.5], [7.25, 5], [8.75, 2.5], [10.75, 2.5], [12.25, 5], [12.25, 16.5]], 2.4), 30)));

// Where things are kept.
const LID = rect(1.75, 3.25, 20.5, 5);
const CHEST = rect(3.5, 10.25, 17, 10.75);
export const archive = drawing('archive', block(LID, CHEST, rect(8.75, 13, 6.5, 2.4)));
export const archiveRestore = drawing('archive-restore', block(LID, CHEST, mark.arrow(12, 15.6, -90, 3.9)));
export const inbox = drawing('inbox', block([[5, 3], [19, 3], [22.25, 13], [22.25, 21], [1.75, 21], [1.75, 13]], [[7, 5.5], [17, 5.5], [19.4, 13], [15.25, 13], [13.9, 16], [10.1, 16], [8.75, 13], [4.6, 13]]));
// (Its door goes in from the outline, so it is still there with the house filled: the chosen one above the list.)
export const house = drawing('house', block([[12, 1.75], [21.75, 9], [21.75, 21.75], [14.75, 21.75], [14.75, 14], [9.25, 14], [9.25, 21.75], [2.25, 21.75], [2.25, 9]]));
export const hardDrive = drawing('hard-drive', block([[5, 4], [19, 4], [22, 11], [2, 11]], rect(2, 13, 20, 7), rect(15, 15.4, 4, 2.2)));
const HEX = hex(12, 12, 10.75);
const EYE_OF_LOGO = hex(12, 12, 4.75);
export const hexagon = drawing('hexagon', block(HEX, EYE_OF_LOGO));
const SIDE: Outline = [[21.3, 8.1], [21.3, 17.4], [13.05, 22.15], [13.05, 12.85]];
const CUBE: Outline[] = [[[12, 1.25], [20.3, 6.05], [12, 10.85], [3.7, 6.05]], SIDE, mirror(SIDE)];
export const packageBox = drawing('package', block(...CUBE));
export const cube = drawing('box', block(...CUBE));
export const packageX = drawing('package-x', block(HEX, mark.cross(12, 12, 4.75)));
export const layers = drawing('layers', block([[12, 1.75], [22.5, 7.75], [12, 13.75], [1.5, 7.75]], [[1.5, 11], [12, 17], [22.5, 11], [22.5, 15.75], [12, 21.75], [1.5, 15.75]]));
export const blocks = drawing('blocks', block(rect(2.5, 2.75, 8, 8), rect(2.5, 13.25, 8, 8), rect(13, 13.25, 8, 8), [[17.25, 0.75], [22.75, 6.25], [17.25, 11.75], [11.75, 6.25]]));
export const shapes = drawing('shapes', block([[12, 1.25], [17.6, 10.75], [6.4, 10.75]], disc(6.5, 17.25, 4.5), rect(13.25, 13, 8.5, 8.5)));
export const puzzle = drawing('puzzle', block([[2, 7], [7, 7], [6.25, 5], [8, 1.75], [11.5, 1.75], [13.25, 5], [12.5, 7], [17.25, 7], [17.25, 11.5], [19.25, 10.75], [22.5, 12.5], [22.5, 16], [19.25, 17.75], [17.25, 17], [17.25, 22], [2, 22], [2, 17], [4, 17.75], [6.75, 16.25], [6.75, 12.75], [4, 11.25], [2, 12]]));

// Pictures and screens: one window.
const SCREEN = rect(2, 3.75, 20, 16.5);
export const image = drawing('image', block(SCREEN, rect(5.5, 7, 3.25, 3.25), [[5, 17.5], [9.25, 12.25], [11.6, 14.9], [15, 9.5], [19.25, 17.5]]));
export const imageDown = drawing('image-down', block([[2, 3.75], [22, 3.75], [22, 9.5], [12, 9.5], [12, 20.25], [2, 20.25]], rect(5.25, 7, 3.25, 3.25)), block(mark.arrow(18, 16.5, 90, 5, 2.5)));
export const squareTerminal = drawing('square-terminal', block(SCREEN, mark.chevron(7.6, 11.5, 0, 3.4, 2.3), rect(12.25, 14, 6, 2.3)));
export const appWindow = drawing('app-window', block(SCREEN, rect(4.75, 6, 2.25, 2.25), rect(8.5, 6, 2.25, 2.25), rect(4.75, 10.75, 14.5, 6.75)));
export const layoutTemplate = drawing('layout-template', block(rect(2.5, 3, 19, 7.5), rect(2.5, 12.75, 10.5, 8.25), rect(15.25, 12.75, 6.25, 8.25)));
export const presentation = drawing('presentation', block(rect(1.75, 2, 20.5, 2.75), rect(3.5, 6.5, 17, 9.25), strip([[7, 21.75], [12, 17.25], [17, 21.75]], 2.5)));
export const monitor = drawing('monitor', block(rect(1.75, 3, 20.5, 13.5), [[9.25, 18.5], [14.75, 18.5], [17, 21.5], [7, 21.5]]));
export const monitorSmartphone = drawing('monitor-smartphone', block([[1.5, 3], [21, 3], [21, 7], [12.5, 7], [12.5, 15.75], [1.5, 15.75]], rect(5.5, 17.75, 7, 3), rect(14.5, 9, 8, 13), rect(17.25, 17.5, 2.5, 2.1)));
export const laptop = drawing('laptop', block(rect(3.75, 4, 16.5, 11.5), [[1.25, 17.5], [22.75, 17.5], [21, 20.75], [3, 20.75]]));
export const tablet = drawing('tablet', block(rect(4, 1.75, 16, 20.5), rect(9.25, 17.5, 5.5, 2.1)));
const PINS = [rect(8, 1.5, 2.5, 3), rect(13.5, 1.5, 2.5, 3)];
export const cpu = drawing('cpu', block(rect(5, 5, 14, 14), rect(9, 9, 6, 6), ...[0, 90, 180, 270].flatMap((at) => PINS.map((each) => turn(each, at)))));
export const qrCode = drawing('qr-code', block(...[[2.5, 2.5], [13.25, 2.5], [2.5, 13.25]].flatMap(([x, y]) => [rect(x!, y!, 8.25, 8.25), rect(x! + 2.75, y! + 2.75, 2.75, 2.75)]), ...[[13.25, 13.25], [18.75, 13.25], [16, 16], [13.25, 18.75], [18.75, 18.75]].map(([x, y]) => rect(x!, y!, 2.75, 2.75))));
export const keyboard = drawing('keyboard', block(rect(1.25, 5, 21.5, 14), ...[4.25, 8.65, 13.05, 17.45].map((x) => rect(x, 8, 2.3, 2.3)), rect(7, 13.25, 10, 2.3)));

// Talk and people.
const BUBBLE: Outline = [[2, 3], [22, 3], [22, 17.25], [13, 17.25], [6.5, 22.5], [6.5, 17.25], [2, 17.25]];
export const messageSquare = drawing('message-square', block(BUBBLE));
export const messageSquarePlus = drawing('message-square-plus', block(BUBBLE, mark.plus(12, 10.1, 4)));
export const messageSquareText = drawing('message-square-text', block(BUBBLE, rect(5.5, 6.75, 13, 2.2), rect(5.5, 11.25, 8, 2.2)));
/** A round bubble: its corners the logo's shoulders. */
const TALK: Outline = [[7.5, 2], [16.5, 2], [22.25, 5.3], [22.25, 13.9], [16.5, 17.25], [11.5, 17.25], [5, 22.75], [5, 15.75], [1.75, 13.9], [1.75, 5.3]];
export const messageCircle = drawing('message-circle', block(TALK));
export const messageCircleQuestion = drawing('message-circle-question-mark', block(TALK, ...mark.ask(12, 9.5)));
export const messagesSquare = drawing('messages-square', block([[1.25, 2], [15.25, 2], [15.25, 12.25], [8.5, 12.25], [4.25, 16], [4.25, 12.25], [1.25, 12.25]], [[17.25, 7.25], [22.75, 7.25], [22.75, 17.75], [20, 17.75], [20, 21.75], [15.5, 17.75], [8.25, 17.75], [8.25, 15], [9.2, 14.25], [17.25, 14.25]]));
export const userRound = drawing('user-round', block(disc(12, 6.75, 5), [[7.75, 13.75], [16.25, 13.75], [21, 18], [21, 22.25], [3, 22.25], [3, 18]]));
const PEOPLE: Outline[] = [disc(8.75, 7.25, 4.5), [[5, 13.75], [12.5, 13.75], [16.5, 17.5], [16.5, 21.75], [1, 21.75], [1, 17.5]], clip(disc(14.25, 7.25, 4.5), -1, 0, -15.1), [[15.25, 13.75], [18.75, 13.75], [23, 17.5], [23, 21.75], [18.5, 21.75], [18.5, 16.7]]];
export const users = drawing('users', block(...PEOPLE));
export const usersRound = drawing('users-round', block(...PEOPLE));
export const thumbsUp = drawing('thumbs-up', block(rect(1.75, 10.5, 4.25, 11.25), [[8, 10.75], [11.75, 1.75], [15.75, 3.75], [14.75, 8.75], [22.5, 8.75], [22.5, 13], [19.75, 21.75], [8, 21.75]]));
export const smile = drawing('face-slightly-smiling', block(disc(12, 12, 10.25), rect(7.4, 7.25, 2.4, 3.5), rect(14.2, 7.25, 2.4, 3.5), strip([[6.75, 13.75], [9.5, 16.75], [14.5, 16.75], [17.25, 13.75]], 2.25)));

// AI.
export const sparkles = drawing('sparkles', block(mark.spark(10, 13.5, 9.5), mark.spark(19.5, 4.75, 4.25)));
const WAND = strip([[3, 21], [13, 11]], 4.25);
export const wandSparkles = drawing('wand-sparkles', block(WAND, strip([[14.5, 9.5], [17.75, 6.25]], 4.25), mark.spark(6.75, 6, 4.25), mark.spark(19.25, 17, 4.25)));
export const bot = drawing('bot', block([[10.75, 1.5], [13.25, 1.5], [13.25, 6.5], [21, 6.5], [21, 21], [3, 21], [3, 6.5], [10.75, 6.5]], rect(7.25, 11.25, 2.75, 4.75), rect(14, 11.25, 2.75, 4.75)));
const LOBE = (notch: number): Outline => [[11, 2], [7.25, 2], [4.5, 4.75], [4.5, 7.25], [1.75, 10], [1.75, 14.5], [4.5, 17.25], [4.5, 19.25], [7.25, 22], [11, 22], [11, notch + 2.2], [6.5, notch + 2.2], [6.5, notch], [11, notch]];
export const brain = drawing('brain', block(LOBE(8), mirror(LOBE(13.75))));
export const telescope = drawing('telescope', block([[8.5, 7.5], [18.25, 2], [22.25, 9], [12.5, 14.5]], [[6.75, 8.75], [10.5, 15.25], [4.25, 18], [1.5, 13.25]], [[11.5, 16.75], [14, 16.75], [17, 22.25], [14, 22.25], [12.4, 19.3], [9.5, 22.25], [6.25, 22.25]]));
const corners = line('M3.25 8.5V3.25H8.5M15.5 3.25h5.25V8.5M20.75 15.5v5.25H15.5M8.5 20.75H3.25V15.5');
export const scanText = drawing('scan-text', corners, block(rect(7, 8.5, 10, 2.4), rect(7, 13.1, 6.5, 2.4)));
export const scanSearch = drawing('scan-search', corners, block(...mark.lens(12, 12, 4.25)));

// Code and making.
export const codeXml = drawing('code-xml', line('M7.5 6.5 2.25 12l5.25 5.5M16.5 6.5l5.25 5.5-5.25 5.5M13.75 4l-3.5 16'));
export const brackets = drawing('brackets', line('M9 3.75H4.75v16.5H9M15 3.75h4.25v16.5H15'));
export const gitBranch = drawing('git-branch', block(hex(6, 18.25, 4), hex(18, 5.75, 4)), line('M6 2v14M18 8v3.5L13.5 18H9'));
export const gitCommitHorizontal = drawing('git-commit-horizontal', block(hex(12, 12, 5.25), rect(1, 10.75, 5, 2.5), rect(18, 10.75, 5, 2.5)));
export const bug = drawing('bug', block([[8, 6], [8, 4], [10, 2], [14, 2], [16, 4], [16, 6]], [[6.5, 8], [17.5, 8], [17.5, 17.5], [12, 22], [6.5, 17.5]], rect(10.95, 11, 2.1, 7)), line('M5 14H1.5M19 14h3.5M5 9.75 2.5 7.5M19 9.75l2.5-2.25M5 18.25 2.5 20.5M19 18.25l2.5 2.25'));
export const wrench = drawing('wrench', block(turn([[6.25, 1.5], [9.75, 0.75], [9.75, 6.25], [14.25, 6.25], [14.25, 0.75], [17.75, 1.5], [19, 7], [14.75, 12], [14.75, 23.5], [9.25, 23.5], [9.25, 12], [5, 7]], 45)));
export const hammer = drawing('hammer', block(turn([[3.5, 1.75], [16.5, 1.75], [21, 6], [21, 8.25], [3.5, 8.25]], 45), turn(rect(9.5, 10.25, 5, 13), 45)));
export const flaskConical = drawing('flask-conical', block([[7, 1.75], [17, 1.75], [17, 4.25], [15.5, 4.25], [15.5, 8.75], [21.75, 19], [20, 22.25], [4, 22.25], [2.25, 19], [8.5, 8.75], [8.5, 4.25], [7, 4.25]], [[11, 4.25], [13, 4.25], [13, 9.5], [15.4, 13.5], [8.6, 13.5], [11, 9.5]]));
export const stethoscope = drawing('stethoscope', line('M6.5 3.25H3.75V9.5L6.5 13h4l2.75-3.5V3.25H10.5M8.5 13v4l2.75 3.75h4L18.5 17v-3'), block(hex(18.5, 10.5, 3.9)));
export const plugIn = drawing('plug', block([[4, 7], [7, 7], [7, 1.75], [9.75, 1.75], [9.75, 7], [14.25, 7], [14.25, 1.75], [17, 1.75], [17, 7], [20, 7], [20, 12.25], [15.75, 17.75], [13.35, 17.75], [13.35, 22.5], [10.65, 22.5], [10.65, 17.75], [8.25, 17.75], [4, 12.25]]));
export const palette = drawing('palette', block([[12, 1.25], [21.5, 6.75], [21.5, 14], [15.5, 14], [14, 16.75], [15, 20], [13, 22.75], [12, 22.75], [2.5, 17.25], [2.5, 6.75]], ...[[7.3, 13.2], [9.3, 7.7], [15.2, 7.9]].map(([x, y]) => rect(x! - 1.5, y! - 1.5, 3, 3))));
export const feather = drawing('feather', block([[4.75, 16.9], [4.75, 11.5], [13, 3], [21, 3], [21, 11], [12.5, 19.25], [7.1, 19.25], [16.6, 9.75], [14.9, 8.05], [5.4, 17.55]]), block(strip([[2, 22], [6.6, 17.4]], 2.4)));
export const network = drawing('network', block(rect(8, 2, 8, 6.5), rect(1.5, 15.5, 8, 6.5), rect(14.5, 15.5, 8, 6.5)), line('M12 8v4M5.5 16v-4h13v4'));
export const route = drawing('route', block(hex(5.75, 18.5, 4), hex(18.25, 5.5, 4)), line('M9 18.5h8.5l3-3.25-3-3.25h-11l-3-3.25 3-3.25H15'));

// States, in the logo's hexagon; time and what is chosen, in a circle.
export const plainCircle = drawing('circle', block(disc(12, 12, 10), disc(12, 12, 7.4)), plug(disc(12, 12, 10)));
export const circleAlert = drawing('circle-alert', block(HEX, ...mark.alert(12, 12)));
export const info = drawing('info', block(HEX, rect(10.8, 6.7, 2.4, 2.4), rect(10.8, 11, 2.4, 6.5)));
export const circleHelp = drawing('circle-question-mark', block(HEX, ...mark.ask(12, 11.25)));
export const circleCheck = drawing('circle-check', block(HEX, mark.check(12, 12, 4.75, 2.5)));
export const circleX = drawing('circle-x', block(HEX, mark.cross(12, 12, 4.9, 2.4)));
export const circleDot = drawing('circle-dot', block(disc(12, 12, 10), disc(12, 12, 7.4), disc(12, 12, 4)));
export const circleSlash = drawing('circle-slash', block(disc(12, 12, 10), strip([[8, 16], [16, 8]], 2.5)));
export const circleDashed = drawing('circle-dashed', block(...[0, 60, 120, 180, 240, 300].map((at) => arcBand(12, 12, 8.75, at - 18, at + 18))));
export const ban = drawing('ban', block(disc(12, 12, 10.25), ...[[1, -1], [-1, 1]].map(([a, b]) => clip(disc(12, 12, 7.6), a!, b!, -1.8))));
export const loaderCircle = drawing('loader-circle', arc(12, 12, 8.75, 0, 280));
export const target = drawing('target', block(disc(12, 12, 10.5), disc(12, 12, 8), disc(12, 12, 5)));
export const goal = drawing('goal', block([[4, 1.75], [21.5, 1.75], [17.5, 8.25], [21.5, 14.75], [6.75, 14.75], [6.75, 22.5], [4, 22.5]]));
export const crosshair = drawing('crosshair', circle(12, 12, 6.5), line('M12 1.5v7M12 15.5v7M1.5 12h7M15.5 12h7'));
const WORLD = [disc(12, 12, 10.5), disc(12, 12, 6.1, 10.5), disc(12, 12, 4, 10.5)];
export const globe = drawing('globe', block(...WORLD.map((each) => clip(each, 0, 1, 10.95)), ...WORLD.map((each) => clip(each, 0, -1, -13.05))));
const hands = (x: number, y: number, up = 5.75) => strip([[x, y - up], [x, y + 0.6], [x + 4.25, y + 3.05]], 2.3);
export const clock = drawing('clock', block(disc(12, 12, 10.25), hands(12, 12)));
export const history = drawing('rotate-ccw-clock', line('M4.6 7.5A8.75 8.75 0 1 1 3.25 12'), block([[1.5, 2], [9.5, 8.75], [1.5, 10]], strip([[12, 7], [12, 12.7], [15.9, 14.95]], 2.3)));
export const timer = drawing('timer', block(rect(8.75, 1, 6.5, 2.6), disc(12, 13.9, 8.6), rect(10.85, 9, 2.3, 6)));
export const alarmClock = drawing('alarm-clock', block(disc(12, 13.5, 8.75), hands(12, 13.2, 4.75)), line('M1.75 7 6.5 2.75M22.25 7 17.5 2.75'));
export const hourglass = drawing('hourglass', block(rect(4, 1.75, 16, 3), rect(4, 19.25, 16, 3), [[6.25, 6.5], [17.75, 6.5], [13.25, 12], [17.75, 17.5], [6.25, 17.5], [10.75, 12]]));
export const gauge = drawing('gauge', block(clip(disc(12, 14, 11), 0, 1, 19.5), strip([[11.2, 15.3], [16.6, 8.6]], 2.5)));

const HEAD: Outline = [[2.5, 4], [6, 4], [6, 1.5], [8.75, 1.5], [8.75, 4], [15.25, 4], [15.25, 1.5], [18, 1.5], [18, 4], [21.5, 4], [21.5, 8.5], [2.5, 8.5]];
const DAYS = rect(2.5, 10.5, 19, 11.25);
export const calendar = drawing('calendar', block(HEAD, DAYS, rect(13.5, 14.5, 4.25, 4)));
export const calendarDays = drawing('calendar-days', block(HEAD, DAYS, ...[12.75, 17].flatMap((y) => [5.5, 10.75, 16].map((x) => rect(x, y, 2.5, 2.2)))));
export const calendarClock = drawing('calendar-clock', block(HEAD, [[2.5, 10.5], [11.5, 10.5], [9.25, 13.25], [8.75, 16.5], [9.75, 20], [11, 21.75], [2.5, 21.75]], disc(17, 16.75, 6), strip([[17, 13.25], [17, 17], [19.6, 18.5]], 1.9)));

// Notices and safety.
const BELL: Outline = [[10.75, 1.25], [13.25, 1.25], [18.75, 4.75], [18.75, 12], [21.75, 17.5], [2.25, 17.5], [5.25, 12], [5.25, 4.75]];
const CLAPPER: Outline = [[8.5, 19.25], [15.5, 19.25], [13.5, 22.5], [10.5, 22.5]];
export const bell = drawing('bell', block(BELL, CLAPPER));
export const bellDot = drawing('bell-dot', block([[10.75, 1.25], [12.5, 1.25], [12, 5], [13, 8.5], [15.5, 10.75], [18.75, 11.25], [18.75, 12], [21.75, 17.5], [2.25, 17.5], [5.25, 12], [5.25, 4.75]], CLAPPER, disc(18.25, 5.25, 4.25)));
export const bellRing = drawing('bell-ring', block(...[BELL, CLAPPER].map((each) => each.map(([x, y]) => [12 + (x - 12) * 0.86, y] as const))), line('M2 9V6l2.5-4M22 9V6l-2.5-4'));
export const triangleAlert = drawing('triangle-alert', block([[12, 1.75], [23.25, 21.75], [0.75, 21.75]], rect(10.8, 8.5, 2.4, 6), rect(10.8, 16.25, 2.4, 2.4)));
const SHIELD: Outline = [[12, 1.25], [21, 4.5], [21, 12.5], [18, 18], [12, 22.75], [6, 18], [3, 12.5], [3, 4.5]];
const shieldWith = (name: string, ...marks: Outline[]) => drawing(name, block(SHIELD, ...marks));
export const shieldAlert = shieldWith('shield-alert', ...mark.alert(12, 11.5));
export const shieldCheck = shieldWith('shield-check', mark.check(12, 11.25, 4.75, 2.5));
export const shieldQuestion = shieldWith('shield-question-mark', ...mark.ask(12, 11));
export const shieldX = shieldWith('shield-x', mark.cross(12, 11.25, 4.75, 2.4));
export const keyRound = drawing('key-round', block(hex(7.5, 16.5, 6.25), hex(7.5, 16.5, 2.5)), line('M11 13 21.5 2.5M15.5 8.5l3.75 3.75'));
export const lockKeyhole = drawing('lock-keyhole', block(rect(3.5, 10, 17, 12), rect(10.8, 13.5, 2.4, 5), strip([[7.5, 10], [7.5, 6], [10, 2.75], [14, 2.75], [16.5, 6], [16.5, 10]], 2.75)));
export const powerOff = drawing('power-off', struck(rect(10.75, 1.5, 2.5, 8), arcBand(12, 13, 8, -45, 225)));

// Services and connections.
const WAVES = [arcBand(12, 20, 14.5, -132, -48, 2.75), arcBand(12, 20, 8.75, -132, -48, 2.75), hex(12, 19.25, 2.75)];
export const wifi = drawing('wifi', block(...WAVES));
export const wifiOff = drawing('wifi-off', struck(...WAVES));
const RACK = [rect(2, 3, 20, 8), rect(5, 5.85, 3, 2.3), rect(2, 13, 20, 8), rect(5, 15.85, 3, 2.3)];
export const server = drawing('server', block(...RACK));
export const serverOff = drawing('server-off', struck(...RACK));
export const cloudOff = drawing('cloud-off', struck([[1.25, 12], [5.25, 9.25], [7.25, 5.25], [11.5, 3.5], [16, 5], [18.25, 9.25], [22.75, 12], [22.75, 16.75], [19.75, 20], [4.25, 20], [1.25, 16.75]]));

// Money, numbers, weather and letters.
export const wallet = drawing('wallet', block([[2, 4], [19, 4], [19, 6.5], [22, 6.5], [22, 20.5], [2, 20.5]], rect(13.5, 10.75, 8.5, 5.25), rect(15.75, 12.75, 6.25, 1.25)));
export const coins = drawing('coins', block(hex(8.75, 8.75, 7.5), hex(8.75, 8.75, 3)), line('M19 7.75l2 2.5v7.5l-6.5 3.75-6-3.5'));
export const chartColumnBig = drawing('chart-column-big', line('M3.25 2.5v18.25H22'), block(rect(7.5, 10.5, 5, 7.5), rect(15, 4.5, 5, 13.5)));
export const gift = drawing('gift', block(rect(1.75, 6.75, 9.15, 5), rect(13.1, 6.75, 9.15, 5), rect(3.25, 13.75, 7.65, 8.25), rect(13.1, 13.75, 7.65, 8.25), [[11, 5], [5, 5], [6.5, 1], [9.5, 1]], [[13, 5], [19, 5], [17.5, 1], [14.5, 1]]));
export const sun = drawing('sun', block(disc(12, 12, 5.25), ...[0, 45, 90, 135, 180, 225, 270, 315].map((at) => turn(rect(10.75, 0.75, 2.5, 4), at))));
const CRESCENT = 'M21.75 14.6A10.25 10.25 0 1 1 9.4 2.25 8.25 8.25 0 0 0 21.75 14.6z';
export const moon = drawing('moon', block(CRESCENT));
export const moonStar = drawing('moon-star', block(CRESCENT, mark.spark(18.25, 5.75, 4.75)));
export const snowflake = drawing('snowflake', line([30, 90, 150, 210, 270, 330].map((at) => `M12 12L${point(12, 12, 10.75, at)}M${point(12, 12, 10.25, at - 23)}L${point(12, 12, 5.5, at)}L${point(12, 12, 10.25, at + 23)}`).join('')));
export const shirt = drawing('shirt', block([[7.75, 2.5], [9.75, 5.5], [14.25, 5.5], [16.25, 2.5], [23, 6.75], [20.5, 12], [17.75, 10.75], [17.75, 21.75], [6.25, 21.75], [6.25, 10.75], [3.5, 12], [1, 6.75]]));
export const languages = drawing('languages', line('M1.75 5h11.5M7.5 2v3M11 5c-.75 4.25-3.5 7.5-8.25 9M4.75 7.5c1 3 3 5 5.75 6.25'), line('m11.25 22 5-12 5 12M13 18.25h6.5'));
export const caseSensitive = drawing('case-sensitive', line('m1.75 18.5 5.25-13 5.25 13M3.75 14.5h6.5M21.25 10.5v8'), circle(17.5, 14.5, 3.1));
export const aLargeSmall = drawing('a-large-small', line('m1.5 19 5.75-14.5L13 19M3.5 14.75h7.5M14.25 19l3.75-9.25L21.75 19M15.5 16.25h5'));
export const heading = drawing('heading', line('M5.5 4v16M18.5 4v16M5.5 12h13'));
export const hash = drawing('hash', line('M3.5 8.5h18M2.5 15.5h18M10 2.75 7.5 21.25M16.5 2.75 14 21.25'));
export const sigma = drawing('sigma', line('M18.75 8V4.25H6L13 12l-7 7.75h12.75V16'));
export const atSign = drawing('at-sign', circle(12, 12, 3.75), line('M15.75 7.25V13l1.75 2.25h2L21 13v-1.5a9 9 0 1 0-3.75 7.4'));
export const command = drawing('command', line('M8.75 8.75h6.5v6.5h-6.5zM8.75 8.75H3.5V3.5h5.25zM15.25 8.75h5.25V3.5h-5.25zM8.75 15.25H3.5v5.25h5.25zM15.25 15.25h5.25v5.25h-5.25z'));
export const option = drawing('option', line('M2.75 5.75h5.5l7 12.5h6M14 5.75h7.25'));
