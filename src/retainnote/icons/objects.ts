import { box, circle, dot, drawing, hex, line, solid, type Shape } from './draw.ts';

// What a thing is: pages, folders, files, AI, services, states (done, failed, waiting).
//
// Each family has one body (a page, a folder, a bubble, a circle, a shield, a window…), and what tells its members apart
// is a small mark within it, from the same few marks. A body is cut from straight lines, spans 3–21 with its line (the window as actions.ts has it) and leaves its mark 6–7 units: at 14px that is 4.

const n = (value: number) => Math.round(value * 100) / 100;

// The marks, by their middle.
const plus = (x: number, y: number, r = 2.75) => line(`M${x} ${n(y - r)}v${2 * r}M${n(x - r)} ${y}h${2 * r}`);
const minus = (x: number, y: number, r = 2.75) => line(`M${n(x - r)} ${y}h${2 * r}`);
const cross = (x: number, y: number, r = 2.25) => line(`m${n(x - r)} ${n(y - r)} ${2 * r} ${2 * r}M${n(x + r)} ${n(y - r)}l${-2 * r} ${2 * r}`);
const check = (x: number, y: number, r = 3.25) => line(`m${n(x - r)} ${n(y + r * 0.1)} ${n(r * 0.7)} ${n(r * 0.7)}L${n(x + r)} ${n(y - r * 0.75)}`);
const right = (x: number, y: number, r = 3) => line(`M${n(x - r)} ${y}h${2 * r}M${n(x + r - 2.5)} ${n(y - 2.5)}l2.5 2.5-2.5 2.5`);
const up = (x: number, y: number, r = 3) => line(`M${x} ${n(y + r)}v${-2 * r}M${n(x - 2.5)} ${n(y - r + 2.5)}l2.5-2.5 2.5 2.5`);
const down = (x: number, y: number, r = 3) => line(`M${x} ${n(y - r)}v${2 * r}M${n(x - 2.5)} ${n(y + r - 2.5)}l2.5 2.5 2.5-2.5`);
const lens = (x: number, y: number, r = 2.5): Shape[] => [circle(n(x - 0.6), n(y - 0.6), r), line(`m${n(x - 0.6 + r * 0.71)} ${n(y - 0.6 + r * 0.71)} ${n(r * 0.75)} ${n(r * 0.75)}`)];
const ask = (x: number, y: number): Shape[] => [line(`M${n(x - 2.4)} ${n(y - 2.4)}a2.45 2.45 0 1 1 3.65 2.15c-.8.45-1.25.85-1.25 1.75`), dot(x, n(y + 4.5), 1.1)];
const alert = (x: number, y: number): Shape[] => [line(`M${x} ${n(y - 4)}v4.75`), dot(x, n(y + 4.25), 1.1)];
const point = (x: number, y: number, r: number, degrees: number) => `${n(x + r * Math.cos((degrees * Math.PI) / 180))} ${n(y + r * Math.sin((degrees * Math.PI) / 180))}`;
/** Part of a circle, clockwise from one angle to another (0 is to the right, -90 up). */
const arc = (x: number, y: number, r: number, from: number, to: number) => line(`M${point(x, y, r, from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(x, y, r, to)}`);
/** A star of four points, straight-sided. */
const starPath = (x: number, y: number, r: number, waist: number) => `M${[0, 1, 2, 3].flatMap((at) => [point(x, y, r, at * 90 - 90), point(x, y, waist, at * 90 - 45)]).join('L')}z`;
const star = (x: number, y: number, r: number) => line(starPath(x, y, r, r * 0.4));
/** A small one beside something: filled, as its outline would close up at 14px. */
const spark = (x: number, y: number, r: number): Shape => solid(starPath(x, y, r, r * 0.42));
/** Through what is off or gone. */
const slash = line('m4 4 16 16');

// Pages and files.
// (Its corner cut clean off at the logo's angle, no fold drawn: at 14px a fold is only a smudge.)
const page = [line('M5 4h8.5l5.5 6.25V20H5z')];
export const file = drawing('file', ...page);
export const fileText = drawing('file-text', ...page, line('M8.25 12.25h7.5M8.25 16h4.5'));
export const fileSearch = drawing('file-search', ...page, ...lens(12, 14.75));
export const filePlus = drawing('file-plus', ...page, plus(12, 14.5));
export const filePlus2 = drawing('file-plus-corner', ...page, plus(12, 14.5));
export const fileX = drawing('file-x', ...page, cross(12, 14.5));
export const fileX2 = drawing('file-x-corner', ...page, cross(12, 14.5));
export const fileCheck = drawing('file-check', ...page, check(12, 14.75));
export const fileQuestion = drawing('file-question-mark', ...page, line('M10.25 12.6a1.8 1.8 0 1 1 2.65 1.6c-.6.33-.9.6-.9 1.2'), dot(12, 17.75, 1));
export const fileCode = drawing('file-code', ...page, line('m10.25 12.25-2.25 2.25 2.25 2.25M13.75 12.25 16 14.5l-2.25 2.25'));
export const fileCode2 = drawing('file-code-corner', ...page, line('m10.25 12.25-2.25 2.25 2.25 2.25M13.75 12.25 16 14.5l-2.25 2.25'));
export const fileSpreadsheet = drawing('file-spreadsheet', ...page, line('M8.5 13h2.25M13.25 13h2.25M8.5 16.75h2.25M13.25 16.75h2.25'));
export const fileImage = drawing('file-image', ...page, dot(9.4, 11.75, 1.2), line('m8.25 17.5 2.9-2.75a1.25 1.25 0 0 1 1.7 0l2.9 2.75'));
export const fileArchive = drawing('file-archive', ...page, line('M9.25 6.5v1M9.25 10v1'), box(8, 13.5, 2.5, 4, 1.25));
export const fileInput = drawing('file-input', ...page, right(12, 14.5));
export const fileSymlink = drawing('file-symlink', ...page, line('M8.75 17.25v-.5a2.75 2.75 0 0 1 2.75-2.75h3.75M13 11.75 15.25 14 13 16.25'));
export const fileStack = drawing('file-stack', line('M14.5 3h-4A2.5 2.5 0 0 0 8 5.5v9a2.5 2.5 0 0 0 2.5 2.5H17a2.5 2.5 0 0 0 2.5-2.5V8zM14.25 3.25V6.5c0 .97.78 1.75 1.75 1.75h3.25M4.5 8v9.5A3.5 3.5 0 0 0 8 21h7.5'));

// Folders.
const folderBody = line('M3.5 5h6L12 8h8.5v11.5h-17z');
export const folder = drawing('folder', folderBody);
export const folderOpen = drawing('folder-open', line('M18.5 10.5V8H12L9.5 5h-6v14.5'), line('M3.5 19.5h14l3.25-9H7z'));
export const folderPlus = drawing('folder-plus', folderBody, plus(12, 13.25));
export const folderMinus = drawing('folder-minus', folderBody, minus(12, 13.25));
export const folderInput = drawing('folder-input', folderBody, right(12, 13.25));
export const folderUp = drawing('folder-up', folderBody, up(12, 13.25, 2.75));
export const folderSearch = drawing('folder-search', folderBody, ...lens(12, 13.4));
export const folders = drawing('folders', line('M7.5 4h4.25l2 2.5h6.75V15h-13z'), line('M3.5 8v11.5H17'));

// Books and papers.
export const notebook = drawing('notebook', box(5, 3, 14, 18, 2.75), line('M3 8h3.75M3 12h3.75M3 16h3.75M11 8h4.25'));
export const notebookPen = drawing('notebook-pen', line('M12 4H5.5v16h13v-7.5M3 8h4.5M3 12h4.5M3 16h4.5'), line('M18.25 3 21 5.75 14.25 12.5H11.5V9.75z'));
const book = line('M12 7 9.5 5h-6v13h6l2.5 2 2.5-2h6V5h-6zM12 7v13');
export const bookOpen = drawing('book-open', book);
export const bookOpenText = drawing('book-open-text', book, line('M6.25 9c1 .05 1.85.2 2.6.45M6.25 13c1 .05 1.85.2 2.6.45M17.75 9c-1 .05-1.85.2-2.6.45M17.75 13c-1 .05-1.85.2-2.6.45'));
export const library = drawing('library', line('M4.5 4v16M9.5 4v16M14.5 4.5 20 19.75'));
export const newspaper = drawing('newspaper', line('M6.75 8.25H5a2 2 0 0 0-2 2v7.4A2.35 2.35 0 0 0 5.35 20h12.9A2.75 2.75 0 0 0 21 17.25V6.75A2.75 2.75 0 0 0 18.25 4H9.5a2.75 2.75 0 0 0-2.75 2.75v11.5c0 .97-.63 1.75-1.4 1.75'), line('M10.75 8.5H17M10.75 12.25H17M10.75 16h3'));
export const clipboardList = drawing('clipboard-list', line('M8.5 4.75h-1A2.5 2.5 0 0 0 5 7.25V18.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V7.25a2.5 2.5 0 0 0-2.5-2.5h-1'), box(8.5, 3, 7, 3.75, 1.4), line('M8.75 12h6.5M8.75 16h4'));
export const quote = drawing('quote', ...[3.75, 14].map((x) => line(`M${x + 6.25} 12.5H${x + 2}A2 2 0 0 1 ${x} 10.5V8a2 2 0 0 1 2-2h2.25a2 2 0 0 1 2 2v5c0 2.6-1.4 4.3-4 5`)));
export const textQuote = drawing('text-quote', line('M4.25 5v14M9 6.5h11M9 12h11M9 17.5h6.5'));
export const tags = drawing('tags', line('M3 6.25v4.3c0 .66.26 1.3.73 1.77l6.45 6.45a2.4 2.4 0 0 0 3.4 0l4.19-4.19a2.4 2.4 0 0 0 0-3.4L11.32 4.73A2.5 2.5 0 0 0 9.55 4h-4.3A2.25 2.25 0 0 0 3 6.25z'), dot(7.4, 8.4, 1.3), line('m15.5 4.5 5 5a3.7 3.7 0 0 1 0 5.2l-3.75 3.8'));
const ribbon = line('M6 4h12v16l-6-4-6 4z');
export const bookmark = drawing('bookmark', ribbon);
export const bookmarkPlus = drawing('bookmark-plus', ribbon, plus(12, 9.75));
export const paperclip = drawing('paperclip', ['path', { ...line('M17.5 8v13h-11V3H12v13')[1], transform: 'rotate(45 12 12)' }]);

// Where things are kept.
export const archive = drawing('archive', box(3.5, 4.5, 17, 4.75), line('M5.25 9.25v10.25h13.5V9.25M9.5 13.25h5'));
export const archiveRestore = drawing('archive-restore', box(3.5, 4.5, 17, 4.75), line('M5.25 9.25v10.25H8M18.75 9.25v10.25H16'), up(12, 16.5, 3.75));
export const inbox = drawing('inbox', line('M3.5 13 6.5 5h11l3 8v6.5h-17z'), line('M3.5 13h5l1.5 2.75h4L15.5 13h5'));
// (Its door goes in from the outline, so it is still there with the house filled: the chosen one above the list.)
export const house = drawing('house', line('M4 9 12 4.35 20 9v11h-5v-5.5H9V20H4z'));
export const hardDrive = drawing('hard-drive', box(3, 5, 18, 14, 3), line('M3 13h18'), dot(7, 16, 1.1), dot(10.5, 16, 1.1));
const hexagonBody = hex(12, 12, 9);
export const hexagon = drawing('hexagon', hexagonBody);
export const packageBox = drawing('package', hexagonBody, line('M4.25 7.5 12 12l7.75-4.5M12 12v9M8.1 5.25l7.75 4.5'));
export const cube = drawing('box', hexagonBody, line('M4.25 7.5 12 12l7.75-4.5M12 12v9'));
export const packageX = drawing('package-x', line('M19.8 11.5v-4L12 3 4.2 7.5v9L12 21M4.25 7.5 12 12l7.75-4.5M12 12v9'), cross(18, 17.5));
export const layers = drawing('layers', line('M12 3.5 20.5 8.4 12 13.3 3.5 8.4z'), line('M3 12.4l9 5.2 9-5.2M3 16.4l9 5.2 9-5.2'));
export const blocks = drawing('blocks', box(3.5, 3.75, 6.75, 6.75, 2), box(3.5, 13.75, 6.75, 6.75, 2), box(13.5, 13.75, 6.75, 6.75, 2), line('M17.95 2.95l3.1 3.1a1.5 1.5 0 0 1 0 2.1l-3.1 3.1a1.5 1.5 0 0 1-2.1 0l-3.1-3.1a1.5 1.5 0 0 1 0-2.1l3.1-3.1a1.5 1.5 0 0 1 2.1 0z'));
export const shapes = drawing('shapes', line('M10.9 3.9a1.27 1.27 0 0 1 2.2 0l2.9 4.95a1.25 1.25 0 0 1-1.1 1.9H9.1a1.25 1.25 0 0 1-1.1-1.9z'), circle(7.1, 17, 3.6), box(13.5, 13.6, 6.9, 6.9, 2));
export const puzzle = drawing('puzzle', line('M4 8h5V4h5v4h5v4.5h-3v4h3V20H4z'));

// Pictures and screens: one window.
const screen = box(3.5, 4.5, 17, 15);
export const image = drawing('image', screen, dot(8.25, 9.25, 1.5), line('m4 18.5 5.5-5.5 3 3 3-3 4.5 4.5'));
export const imageDown = drawing('image-down', line('M20.75 10.5v-3a3 3 0 0 0-3-3H6.25a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h5.25'), dot(8.4, 9.4, 1.6), line('m4 17.7 4.05-3.8a1.8 1.8 0 0 1 2.47 0l1.48 1.4'), down(17.75, 17, 3.5));
export const squareTerminal = drawing('square-terminal', screen, line('m7 8.75 3.25 3.25L7 15.25M12.25 15.25h4.5'));
export const appWindow = drawing('app-window', screen, line('M3.25 9.5h17.5'), dot(6.75, 7.05, 0.95), dot(9.75, 7.05, 0.95));
export const layoutTemplate = drawing('layout-template', box(3.5, 3.5, 17, 6.5, 2), box(3.5, 13.5, 8.5, 7, 2), box(15.5, 13.5, 5, 7, 2));
export const presentation = drawing('presentation', line('M3 4h18M4.5 4v9.25A2.75 2.75 0 0 0 7.25 16h9.5a2.75 2.75 0 0 0 2.75-2.75V4M8.25 20.75 12 17l3.75 3.75M12 16v1'));
export const monitor = drawing('monitor', box(3.5, 4.5, 17, 11.5), line('M12 16v4M7.5 20h9'));
export const monitorSmartphone = drawing('monitor-smartphone', line('M20 7.5v-.75A2.75 2.75 0 0 0 17.25 4H5.75A2.75 2.75 0 0 0 3 6.75v7a2.75 2.75 0 0 0 2.75 2.75h6M9 20.25h2.75M10.75 16.5v3.75'), box(15, 10.75, 6.5, 10, 2));
export const laptop = drawing('laptop', box(4.5, 5, 15, 10.5, 2.5), line('M2.75 19h18.5'));
export const tablet = drawing('tablet', box(5, 3, 14, 18, 2.75), line('M10.75 17.5h2.5'));
export const cpu = drawing('cpu', box(6, 6, 12, 12, 2.75), box(10, 10, 4, 4, 1), line('M9.25 3.25V6M14.75 3.25V6M9.25 18v2.75M14.75 18v2.75M3.25 9.25H6M3.25 14.75H6M18 9.25h2.75M18 14.75h2.75'));
export const qrCode = drawing('qr-code', box(3.5, 3.5, 6.75, 6.75, 2), box(13.75, 3.5, 6.75, 6.75, 2), box(3.5, 13.75, 6.75, 6.75, 2), ...[[14.75, 14.75], [19.5, 14.75], [17.1, 17.1], [14.75, 19.5], [19.5, 19.5]].map(([x, y]) => dot(x!, y!, 1.25)));
export const keyboard = drawing('keyboard', box(2.75, 5.5, 18.5, 13, 3), dot(7, 10, 1.05), dot(10.35, 10, 1.05), dot(13.65, 10, 1.05), dot(17, 10, 1.05), line('M8.5 14.5h7'));

// Talk and people.
const bubble = line('M3.5 4.5h17v12.75H12L7.5 21v-3.75h-4z');
export const messageSquare = drawing('message-square', bubble);
export const messageSquarePlus = drawing('message-square-plus', bubble, plus(12, 10.9));
export const messageSquareText = drawing('message-square-text', bubble, line('M7.5 9h9M7.5 12.75h5.5'));
const roundBubble = line('M8 4h8l4.5 5v4.5L16 18.5h-3.5L7.5 21.5v-3.25l-4-4.75V9z');
export const messageCircle = drawing('message-circle', roundBubble);
export const messageCircleQuestion = drawing('message-circle-question-mark', roundBubble, ...ask(12, 11.75));
export const messagesSquare = drawing('messages-square', line('M3.5 4h12v8.5H9l-3 2.75V12.5H3.5z'), line('M18.5 8.5h2v8.75H18v2.75L15 17.25H9.5'));
export const userRound = drawing('user-round', hex(12, 8, 4.5), line('M4.5 20.5l2-5h11l2 5'));
const people = [hex(9, 8, 4.25), line('M2.5 20l1.75-4.75h9.5L15.5 20M15 4.25l3 1.75v4l-3 1.75M17.75 15.25 21 20')];
export const users = drawing('users', ...people);
export const usersRound = drawing('users-round', ...people);
export const thumbsUp = drawing('thumbs-up', line('M7.25 10.5 10.6 4.1A2 2 0 0 1 12.4 3a2.2 2.2 0 0 1 2.2 2.5l-.5 3.75h3.8a2.6 2.6 0 0 1 2.55 3.1l-1.15 5.8a2.6 2.6 0 0 1-2.55 2.1h-11a2.25 2.25 0 0 1-2.25-2.25v-5.25a2.25 2.25 0 0 1 2.25-2.25zv9.75'));
export const smile = drawing('face-slightly-smiling', circle(12, 12, 8.75), dot(9, 9.75, 1.2), dot(15, 9.75, 1.2), line('M8 14.25a4.75 4.75 0 0 0 8 0'));

// AI.
export const sparkles = drawing('sparkles', star(10.25, 13.25, 7), spark(19, 5, 4));
export const wandSparkles = drawing('wand-sparkles', line('M3.75 17.5 15 6.25l2.75 2.75L6.5 20.25zM12 9.25 14.75 12'), spark(7.5, 5.5, 3.5), spark(19, 17, 3.5));
export const bot = drawing('bot', box(4, 8, 16, 12), line('M12 8V4H8.5M9 12.25v3.5M15 12.25v3.5'));
export const brain = drawing('brain', line('M10.75 4H7.5L4 7.5v9L7.5 20h3.25zM13.25 4h3.25L20 7.5v9L16.5 20h-3.25zM4 12h3.5M16.5 12H20'));
export const telescope = drawing('telescope', line('m9.1 9.4 8.5-4.65a1.4 1.4 0 0 1 1.9.55l1.8 3.3a1.4 1.4 0 0 1-.55 1.9l-8.5 4.65zM9.1 9.4l-5.2 3a1.2 1.2 0 0 0-.45 1.65l1 1.75a1.2 1.2 0 0 0 1.65.45l6.15-1.1M11.5 15.4 8 21M13 15l3 6'));
const corners = line('M3.5 8V6.25A2.75 2.75 0 0 1 6.25 3.5H8M16 3.5h1.75a2.75 2.75 0 0 1 2.75 2.75V8M20.5 16v1.75a2.75 2.75 0 0 1-2.75 2.75H16M8 20.5H6.25a2.75 2.75 0 0 1-2.75-2.75V16');
export const scanText = drawing('scan-text', corners, line('M8 9.75h8M8 14.25h5'));
export const scanSearch = drawing('scan-search', corners, ...lens(12, 12, 3.5));

// Code and making.
export const codeXml = drawing('code-xml', line('M7.5 7 2.5 12l5 5M16.5 7l5 5-5 5M14 4.5l-4 15'));
export const brackets = drawing('brackets', line('M8.5 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h1.5M15.5 4H17a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-1.5'));
export const gitBranch = drawing('git-branch', circle(6.5, 18, 2.75), circle(17.5, 6, 2.75), line('M6.5 3.25v12M17.5 8.75c0 4.6-3.2 8.3-8.25 9.1'));
export const gitCommitHorizontal = drawing('git-commit-horizontal', circle(12, 12, 3.75), line('M2.75 12h5.5M15.75 12h5.5'));
export const bug = drawing('bug', box(7, 8.25, 10, 12.5, 5), line('M8.75 8.75v-1.5a3.25 3.25 0 0 1 6.5 0v1.5M12 13v7.5M7 14.25H3.25M17 14.25h3.75M7.4 10.75 4.5 8.5M16.6 10.75l2.9-2.25M7.6 17.75 4.75 20M16.4 17.75 19.25 20'));
export const wrench = drawing('wrench', line('m20.25 8-2.75 5.5h-4L7 20 4 17l6.5-6.5v-4L16 3.75v4.5h4.25z'));
export const hammer = drawing('hammer', line('M12.25 8.75 4 17a2.12 2.12 0 0 0 3 3l8.25-8.25'), line('M9 5.5c2.6-1.9 6-1.8 8.1.3l3.3 3.3a1.25 1.25 0 0 1 0 1.77l-2.13 2.13a1.25 1.25 0 0 1-1.77 0L12.25 8.75C11.4 7.4 10.4 6.3 9 5.5z'));
export const flaskConical = drawing('flask-conical', line('M9.5 3.25v5.4L4.35 17.2a2.5 2.5 0 0 0 2.15 3.8h11a2.5 2.5 0 0 0 2.15-3.8L14.5 8.65v-5.4M8 3.25h8M6.25 14.75h11.5'));
export const stethoscope = drawing('stethoscope', line('M6.5 4h-3v6l3.25 4h3.5L13.5 10V4h-3M8.5 14v6h10v-6.5'), box(16.25, 8.5, 4.5, 4.5));
export const plug = drawing('plug', line('M8.75 3v5M15.25 3v5M5.5 8h13v5L15 17H9l-3.5-4zM12 17v4.5'));
export const palette = drawing('palette', line('M7.5 4h9L21 9v5.5h-5.5l-2 2.5v3.5H7.5L3 15.5V9z'), dot(8, 12.75, 1.3), dot(10, 8.25, 1.3), dot(15, 8.25, 1.3));
export const feather = drawing('feather', line('M6.5 17.5v-5.25c0-.66.26-1.3.73-1.77l5.2-5.2a4.45 4.45 0 0 1 6.3 6.3l-5.2 5.2c-.48.46-1.1.72-1.78.72zM3.5 20.5 14.25 9.75M10.5 13.5h5.75'));
export const network = drawing('network', box(8.75, 3, 6.5, 5.25, 1.6), box(3, 15.75, 6.5, 5.25, 1.6), box(14.5, 15.75, 6.5, 5.25, 1.6), line('M12 8.25V12M6.25 15.75V14a2 2 0 0 1 2-2h7.5a2 2 0 0 1 2 2v1.75'));
export const route = drawing('route', circle(5.75, 18.5, 2.5), circle(18.25, 5.5, 2.5), line('M8.25 18.5h8a3.25 3.25 0 0 0 0-6.5h-8.5a3.25 3.25 0 0 1 0-6.5h8'));

// States and time, in the circle.
const ring = circle(12, 12, 8.5);
export const plainCircle = drawing('circle', ring);
export const circleAlert = drawing('circle-alert', ring, ...alert(12, 12));
export const info = drawing('info', ring, line('M12 11.25v5'), dot(12, 7.75, 1.1));
export const circleHelp = drawing('circle-question-mark', ring, ...ask(12, 12));
export const circleCheck = drawing('circle-check', ring, check(12, 12.25, 3.75));
export const circleX = drawing('circle-x', ring, cross(12, 12, 3));
export const circleDot = drawing('circle-dot', ring, dot(12, 12, 3));
export const circleSlash = drawing('circle-slash', ring, line('m9 15 6-6'));
export const circleDashed = drawing('circle-dashed', ...[0, 45, 90, 135, 180, 225, 270, 315].map((at) => arc(12, 12, 8.75, at - 11, at + 11)));
export const ban = drawing('ban', ring, line('m5.8 5.8 12.4 12.4'));
export const loaderCircle = drawing('loader-circle', arc(12, 12, 8.75, 0, 280));
export const target = drawing('target', ring, circle(12, 12, 4.75), dot(12, 12, 1.4));
export const goal = drawing('goal', line('M5.5 21V4.5c2.2-1.1 4.35-1.1 6.5 0s4.3 1.1 6.5 0v9c-2.2 1.1-4.35 1.1-6.5 0s-4.3-1.1-6.5 0'));
export const crosshair = drawing('crosshair', circle(12, 12, 7), line('M12 2.75V8M12 16v5.25M2.75 12H8M16 12h5.25'));
export const globe = drawing('globe', ring, line('M12 4.5 8.5 12l3.5 7.5 3.5-7.5zM3.5 12h17'));
export const clock = drawing('clock', ring, line('M12 6.75V12.5h4.25'));
export const history = drawing('rotate-ccw-clock', arc(12, 12, 8.5, 200, 510), line('M4 3.75v5.5h5.5M12 7.25v5.25h3.75'));
export const timer = drawing('timer', circle(12, 13.25, 7.75), line('M9.75 2.75h4.5M12 9.25v4'));
export const alarmClock = drawing('alarm-clock', circle(12, 13, 7.75), line('M12 9v4.25l2.5 1.5M2.75 6.5 6 3.5M21.25 6.5 18 3.5'));
export const hourglass = drawing('hourglass', line('M5.75 3h12.5M5.75 21h12.5M7.25 3v3.35c0 .77.33 1.5.9 2.02L12 12l3.85-3.63c.57-.52.9-1.25.9-2.02V3M7.25 21v-3.35c0-.77.33-1.5.9-2.02L12 12l3.85 3.63c.57.52.9 1.25.9 2.02V21'));
export const gauge = drawing('gauge', arc(12, 13.5, 9, 150, 390), line('m12 13.5 3.75-3.75'), dot(12, 13.5, 1.6));

const sheet = [box(4, 5, 16, 15), line('M8 2.75v4.5M16 2.75v4.5M4 10.5h16')];
export const calendar = drawing('calendar', ...sheet);
export const calendarDays = drawing('calendar-days', ...sheet, ...[13.5, 17.25].flatMap((y) => [dot(8, y, 1.1), dot(12, y, 1.1), dot(16, y, 1.1)]));
export const calendarClock = drawing('calendar-clock', line('M20.5 9V7.5a2.75 2.75 0 0 0-2.75-2.75H6.25A2.75 2.75 0 0 0 3.5 7.5V18a2.75 2.75 0 0 0 2.75 2.75h3.5M8 2.75v4M16 2.75v4M3.5 10h7'), circle(16.75, 16.5, 4.75), line('M16.75 14.25v2.4l1.5.85'));

// Notices and safety.
const bellBody = 'M6 17V9.25L9 4.5h6l3 4.75V17M3.5 17h17';
const clapper = line('M9.75 20.75h4.5');
export const bell = drawing('bell', line(bellBody), clapper);
export const bellDot = drawing('bell-dot', line('M13 4.5H9L6 9.25V17M18 11.5V17M3.5 17h17'), clapper, dot(18, 6, 2.75));
export const bellRing = drawing('bell-ring', line(bellBody), clapper, line('M2.75 8.5 5 4M21.25 8.5 19 4'));
export const triangleAlert = drawing('triangle-alert', line('M12 4.5 21 20H3z'), line('M12 10v4'), dot(12, 16.75, 1.1));
const shield = line('M12 3.75 19.5 6.5v7.25L12 20.5l-7.5-6.75V6.5z');
export const shieldAlert = drawing('shield-alert', shield, line('M12 7.75v4.5'), dot(12, 15.9, 1.1));
export const shieldCheck = drawing('shield-check', shield, check(12, 12, 3.4));
export const shieldQuestion = drawing('shield-question-mark', shield, ...ask(12, 11.5));
export const shieldX = drawing('shield-x', shield, cross(12, 11.75, 2.6));
export const keyRound = drawing('key-round', circle(8, 16, 4.75), line('M11.4 12.6 20.25 3.75M16.25 7.75l3 3'));
export const lockKeyhole = drawing('lock-keyhole', box(4.5, 10.5, 15, 10), line('M8 10.5V4h8v6.5'), dot(12, 15.5, 1.5));
export const powerOff = drawing('power-off', line('M12 3v5'), arc(12, 13, 7.75, -45, 22), arc(12, 13, 7.75, 58, 205), slash);

// Services and connections.
export const wifi = drawing('wifi', arc(12, 18.75, 13.5, -134, -46), arc(12, 18.75, 8.25, -134, -46), dot(12, 18, 1.75));
export const wifiOff = drawing('wifi-off', arc(12, 18.75, 13.5, -94, -46), arc(12, 18.75, 8.25, -68, -46), arc(12, 18.75, 8.25, -134, -108), dot(12, 18, 1.75), slash);
export const server = drawing('server', box(3.5, 4, 17, 6), box(3.5, 14, 17, 6), dot(7, 7, 1.15), dot(7, 17, 1.15));
export const serverOff = drawing('server-off', line('M9 4h9.5A2.5 2.5 0 0 1 21 6.5v2a2.5 2.5 0 0 1-2.5 2.5H16M3.4 5.2C3.15 5.6 3 6.03 3 6.5v2A2.5 2.5 0 0 0 5.5 11H8M10 13H5.5A2.5 2.5 0 0 0 3 15.5v2A2.5 2.5 0 0 0 5.5 20h10.25M20.6 16.75c.25-.38.4-.8.4-1.25a2.5 2.5 0 0 0-2.5-2.5H18'), dot(7, 16.5, 1.15), slash);
export const cloudOff = drawing('cloud-off', line('M9.4 5.75a6.25 6.25 0 0 1 8.55 5.05 4.2 4.2 0 0 1 2.35 6.4M6.25 8.9a5.1 5.1 0 0 0 .85 10.1h9.4'), slash);

// Money, numbers, weather and letters.
export const wallet = drawing('wallet', box(3, 5, 18, 14.5, 3), line('M21 10h-3.75a2.25 2.25 0 0 0 0 4.5H21'));
export const coins = drawing('coins', circle(9.25, 9.25, 6.25), line('M18.2 9.6a6.25 6.25 0 1 1-8.6 8.6'));
export const chartColumnBig = drawing('chart-column-big', line('M4 3.5V20h16.5M9.5 16.5V11M14 16.5V7M18.5 16.5v-3'));
export const gift = drawing('gift', box(3, 7.75, 18, 4.5, 1.6), line('M4.75 12.25v6A2.75 2.75 0 0 0 7.5 21h9a2.75 2.75 0 0 0 2.75-2.75v-6M12 7.75V21M12 7.75C11.25 4.75 9.8 3 8 3a2.37 2.37 0 0 0 0 4.75M12 7.75C12.75 4.75 14.2 3 16 3a2.37 2.37 0 0 1 0 4.75'));
export const sun = drawing('sun', circle(12, 12, 4), line([0, 45, 90, 135, 180, 225, 270, 315].map((at) => `M${point(12, 12, 7.5, at)}L${point(12, 12, 9.25, at)}`).join('')));
const crescent = line('M20.3 14.35A8.75 8.75 0 1 1 9.65 3.7a.65.65 0 0 1 .72.95 7.1 7.1 0 0 0 8.98 8.98.65.65 0 0 1 .95.72z');
export const moon = drawing('moon', crescent);
export const moonStar = drawing('moon-star', crescent, spark(17.75, 6, 3.6));
export const snowflake = drawing('snowflake', line([30, 90, 150, 210, 270, 330].map((at) => `M12 12L${point(12, 12, 9.5, at)}M${point(12, 12, 9.25, at - 22)}L${point(12, 12, 5.75, at)}L${point(12, 12, 9.25, at + 22)}`).join('')));
export const shirt = drawing('shirt', line('M8.5 4 3.25 6.5l1.5 5H7V20h10v-8.5h2.25l1.5-5L15.5 4 12 7z'));
export const languages = drawing('languages', line('M3 5.75h9.5M7.75 3.25v2.5M10.75 5.75c-.75 3.9-3.4 6.9-7.25 8.5M5.25 9c1.05 2.2 2.6 3.9 4.75 5'), line('m12 20.75 4.25-10 4.25 10M13.5 17.25h5.5'));
export const caseSensitive = drawing('case-sensitive', line('m2.75 18 4.6-12 4.6 12M4.25 14.25h6.2M21 11v7'), circle(17.6, 14.5, 3.4));
export const aLargeSmall = drawing('a-large-small', line('m2.75 18.5 4.9-13 4.9 13M4.3 14.4H11M14.5 18.5l3.4-8.75 3.4 8.75M15.65 15.6h4.5'));
export const heading = drawing('heading', line('M6 4.75v14.5M18 4.75v14.5M6 12h12'));
export const hash = drawing('hash', line('M4.5 9h15.75M3.75 15H19.5M10 3.75 8 20.25M16 3.75l-2 16.5'));
export const sigma = drawing('sigma', line('M18 8V4.5H6.5L13 12l-6.5 7.5H18V16'));
export const atSign = drawing('at-sign', circle(12, 12, 3.75), line('M15.75 8.25v5a2.62 2.62 0 0 0 5.25 0V12a9 9 0 1 0-3.6 7.2'));
export const command = drawing('command', line('M9 9H4.5V4.5H9v15H4.5V15h15v4.5H15v-15h4.5V9z'));
export const option = drawing('option', line('M3.25 6.25h4.2c.75 0 1.43.42 1.77 1.08l4.56 9.34c.34.66 1.02 1.08 1.77 1.08h5.2M14.5 6.25h6.25'));
