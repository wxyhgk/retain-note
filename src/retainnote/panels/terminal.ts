import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';

import { openTerminal } from '../api/client';
import { bindTerminalFind } from './terminal-find';
import { bindTerminalCommands } from './terminal-commands';
import { showToast } from '../common/toast';
import { extractTerminalLinks, pathAndPlace, placeOf, resolvedPath, terminalPaste, wrappedLine, type PathPlace } from './terminal-links';
import { keepText, keptText } from '../common/kept';
import type { SourceLines } from '@blog/document/source-lines.ts';
import { t } from '@blog/i18n/index.mjs';

type Cwd = 'root' | 'article' | 'drive';
type State = 'idle' | 'starting' | 'running' | 'ended';

const CWD_KEY = 'retainnote.terminal-cwd';
const FIRST_BUILD_HINT_MS = 2500;
const encoder = new TextEncoder();
/** How long after it starts a shell that has printed nothing is taken to read what is typed. */
const READY_AFTER_MS = 800;
/** How much of the lines a question quotes, to tell them by; the AI reads them from the file. */
const QUOTED_CHARACTERS = 24;

/**
 * Text that can be typed into whatever runs in the terminal without doing
 * anything until Enter: one line, no control characters, so no newline in
 * it can run a command, whether the shell takes pasted text or not.
 */
function typeable(text: string): string {
	return text.replace(/[\u0000-\u001f\u007f]+/gu, ' ').replace(/ {2,}/gu, ' ').trim();
}

/**
 * A question about lines of an article, to finish and send: where they
 * are, how they begin, and room for what is wanted. `path` is the file
 * as the shell finds it.
 */
export function questionAbout(path: string, lines: SourceLines): string {
	const where = lines.start === lines.end ? `第 ${lines.start} 行` : `第 ${lines.start}–${lines.end} 行`; // i18n-ignore: a question for an AI
	const opening = typeable(lines.text.split('\n').find((line) => line.trim()) ?? '');
	const quoted = opening.length > QUOTED_CHARACTERS ? `${opening.slice(0, QUOTED_CHARACTERS)}…` : opening;
	return typeable(`${path} ${where}${quoted ? `（从「${quoted}」开始）` : ''}。要求：`); // i18n-ignore: a question for an AI
}

/**
 * A question about a file of the drive, to finish and send: where it is (as
 * the shell finds it) and, for an Office file an AI cannot read itself, where
 * its words are (drive-text.mjs).
 */
export function questionAboutDriveFile(path: string, text: string | null): string {
	return typeable(`资料库里的 ${path}${text ? `（文字版：${text}）` : ''}。要求：`); // i18n-ignore: a question for an AI
}

function readCwd(): Cwd {
	const saved = keptText(CWD_KEY);
	return saved === 'article' || saved === 'drive' ? saved : 'root';
}

function writeCwd(cwd: Cwd): void {
	keepText(CWD_KEY, cwd);
}

/** What the terminal asks of the RetainNote around it: to open what a link in it names, to give the AI lines of it. */
export type TerminalHost = {
	/** A page's file (`path` in its folder; '' or index.md: the page), or the drive's. */
	open?(place: Exclude<PathPlace, null>): void;
	/** Lines of what it shows (terminalPaste), sent with what is said next to the AI. */
	askAI?(paste: string): void;
};

/**
 * The 终端 tab: a shell from `tools/retainnote-terminal`, in the repository or in
 * the open article's folder. It starts the first time the tab is shown; after
 * the shell exits, any key opens a new one. Closing the page hangs the shell up.
 * Paths and web addresses in what it prints are links (terminal-links.ts, after
 * t3code's); lines selected in it can be asked the AI about (问 AI).
 */
export function createTerminalPane(pane: HTMLElement, host: TerminalHost = {}) {
	const screen = pane.querySelector<HTMLElement>('#terminal-screen')!;
	const where = pane.querySelector<HTMLElement>('#terminal-cwd')!;
	const restartButton = pane.querySelector<HTMLButtonElement>('#restart-terminal')!;
	const cwdOptions = [...pane.querySelectorAll<HTMLButtonElement>('[data-cwd]')];

	let cwd = readCwd();
	let article: string | null = null;
	/** The drive's folder, for 资料库; null while none is chosen. */
	let driveRoot: string | null = null;
	let state: State = 'idle';
	const setState = (next: State) => {
		state = next;
		screen.dataset.state = next;
	};
	let socket: WebSocket | null = null;
	/** Where the running shell is: an article's folder (its slug), or the repository (null). */
	let shellArticle: string | null = null;
	/** Whether the running shell is in the drive. */
	let shellInDrive = false;
	/** The folder the running shell began in (absolute): what the paths it prints are from (a `cd` since, not known). */
	let shellFolder: string | null = null;
	/** The pages' folder (blog/), as the shells opened tell it. */
	let blogFolder: string | null = null;
	/** A question to put in once the shell is ready, and whether it is. */
	let pending: { slug: string; lines: SourceLines } | { drivePath: string; text: boolean } | { command: string } | null = null;
	let ready = false;

	// xterm's canvas needs resolved colors, not CSS var() expressions.
	const style = getComputedStyle(document.documentElement);
	const ink = (name: string) => style.getPropertyValue('--retainnote-terminal-' + name).trim();
	const terminal = new Terminal({
		allowProposedApi: true, // xterm 6 row markers and search decorations
		cursorBlink: true,
		fontFamily: style.getPropertyValue('--font-mono').trim(),
		fontSize: Number.parseFloat(style.getPropertyValue('--retainnote-fs-caption')),
		lineHeight: 1.2,
		scrollback: 5000,
		theme: { background: ink('bg'), foreground: ink('fg'), cursor: ink('success'), selectionBackground: ink('selection') },
	});
	const fit = new FitAddon();
	terminal.loadAddon(fit);
	bindTerminalFind(pane, terminal, ink('match'));
	const clearCommands = bindTerminalCommands(pane, terminal);
	let opened = false;

	// Paths (a/b.py:12) and web addresses in what it prints: underlined as the pointer is on them, clicked, opened.
	terminal.registerLinkProvider({
		provideLinks(row, give) {
			const buffer = terminal.buffer.active;
			const line = wrappedLine(row - 1, (at) => buffer.getLine(at));
			if (!line) return give(undefined);
			const links = extractTerminalLinks(line.text).flatMap((match) => {
				const first = line.places[match.start];
				const last = line.places[Math.min(match.end, line.text.length) - 1];
				// Only the links on this row (a wrapped line's are each given for its own rows).
				if (!first || !last || first.row > row - 1 || last.row < row - 1) return [];
				return [{
					range: { start: { x: first.column + 1, y: first.row + 1 }, end: { x: last.column + 1, y: last.row + 1 } },
					text: match.text,
					activate: () => (match.kind === 'url' ? window.open(match.text, '_blank', 'noopener') : openPath(match.text)),
				}];
			});
			give(links.length ? links : undefined);
		},
	});

	/** A path clicked: a page's file or the drive's opened; anything else, said it cannot be. */
	function openPath(text: string): void {
		const { path } = pathAndPlace(text);
		const absolute = shellFolder ? resolvedPath(path, shellFolder) : null;
		const place = absolute ? placeOf(absolute, { blog: blogFolder, drive: driveRoot }) : null;
		if (place && host.open) host.open(place);
		else showToast(t('只能打开笔记和资料库里的文件：{path}', { path }), true);
	}

	// Lines selected: 问 AI beside where the selection ends, which sends them with what is said next.
	const askButton = document.createElement('button');
	askButton.type = 'button';
	askButton.className = 'terminal-ask';
	askButton.textContent = t('问 AI');
	askButton.title = t('把选中的这几行带给 AI');
	askButton.hidden = true;
	screen.append(askButton);
	askButton.addEventListener('mousedown', (event) => event.preventDefault());
	askButton.addEventListener('click', () => {
		const range = terminal.getSelectionPosition();
		const text = terminal.getSelection();
		askButton.hidden = true;
		if (!range || !text.trim() || !host.askAI) return;
		host.askAI(terminalPaste(text, range.start.y, range.end.y));
		terminal.clearSelection();
	});
	terminal.onSelectionChange(() => {
		const range = terminal.hasSelection() ? terminal.getSelectionPosition() : undefined;
		const rows = screen.querySelector<HTMLElement>('.xterm-screen');
		if (!range || !rows || !host.askAI || !terminal.getSelection().trim()) {
			askButton.hidden = true;
			return;
		}
		// Under the selection's last row (above it, at the bottom), at the right.
		const box = rows.getBoundingClientRect();
		const holder = screen.getBoundingClientRect();
		const height = box.height / terminal.rows;
		const shownRow = Math.min(terminal.rows - 1, Math.max(0, range.end.y - 1 - terminal.buffer.active.viewportY));
		const below = box.top - holder.top + (shownRow + 1) * height + 4;
		askButton.hidden = false;
		askButton.style.top = `${below + 26 > holder.height ? below - height - 30 : below}px`;
	});

	const dim = (text: string) => terminal.writeln(`\x1b[2m${text}\x1b[0m`);

	function sendSize(): void {
		if (socket?.readyState === WebSocket.OPEN) {
			socket.send(JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }));
		}
	}

	function effectiveCwd(): Cwd {
		if (cwd === 'drive') return driveRoot ? 'drive' : 'root';
		return cwd === 'article' && article ? 'article' : 'root';
	}

	function renderCwd(): void {
		for (const option of cwdOptions) {
			option.setAttribute('aria-checked', String(option.dataset.cwd === cwd));
			option.disabled = (option.dataset.cwd === 'article' && !article) || (option.dataset.cwd === 'drive' && !driveRoot);
		}
	}

	async function start(): Promise<void> {
		const closing = socket;
		socket = null;
		closing?.close();
		setState('starting');
		const target = effectiveCwd();
		const slug = article;
		ready = false;
		shellArticle = target === 'article' ? slug : null;
		shellInDrive = target === 'drive';
		clearCommands();
		terminal.reset();
		dim(t('正在打开终端…'));
		const hint = window.setTimeout(() => dim(t('第一次使用要先编译终端程序（Rust），大约需要一分钟…')), FIRST_BUILD_HINT_MS);
		let url: string;
		let folder: string;
		try {
			({ url, cwd: folder } = await openTerminal(target === 'article' ? { cwd: 'article', slug: slug! } : { cwd: target }));
		} catch (error) {
			setState('ended');
			terminal.writeln(`\x1b[31m${error instanceof Error ? error.message : t('终端打不开')}\x1b[0m`);
			dim(t('按任意键重试'));
			return;
		} finally {
			window.clearTimeout(hint);
		}
		shellFolder = folder;
		if (target === 'root') blogFolder = `${folder.replace(/\/+$/u, '')}/blog`;
		else if (target === 'article') blogFolder = folder.replace(/\/+$/u, '').replace(/\/[^/]+$/u, '');
		const connection = new WebSocket(url);
		connection.binaryType = 'arraybuffer';
		socket = connection;
		// As in Kettu's xterm-registry, count parsed data, not WebSocket arrivals.
		// A timer flushes the last small chunk even if the shell goes quiet.
		let parsed = 0;
		let receipt: number | undefined;
		function acknowledge() {
			window.clearTimeout(receipt);
			receipt = undefined;
			if (socket !== connection || connection.readyState !== WebSocket.OPEN) return;
			connection.send(JSON.stringify({ type: 'ack', bytes: parsed }));
			parsed = 0;
		}
		connection.addEventListener('open', () => {
			if (socket !== connection) return;
			connection.send(JSON.stringify({ type: 'flow' }));
			setState('running');
			clearCommands();
			terminal.reset();
			fit.fit();
			sendSize();
			// Where this shell is, which stays put when another article is opened.
			where.textContent = target === 'article' ? `blog/${slug}/` : `${folder.split('/').filter(Boolean).pop()}/`;
			where.title = folder;
			terminal.focus();
			// A shell whose prompt says nothing is taken to be ready a moment after it starts.
			window.setTimeout(becomeReady, READY_AFTER_MS);
		});
		connection.addEventListener('message', (event) => {
			if (socket !== connection) return;
			if (typeof event.data !== 'string') {
				const bytes = new Uint8Array(event.data as ArrayBuffer);
				const size = bytes.byteLength;
				terminal.write(bytes, () => {
					if (socket !== connection || !size) return;
					parsed += size;
					if (parsed >= 16 * 1024) acknowledge();
					else receipt ??= window.setTimeout(acknowledge, 40);
				});
				// The shell has said something (its prompt): it reads what is typed now.
				if (!ready) window.setTimeout(becomeReady, 150);
				return;
			}
			const message = JSON.parse(event.data) as { type: string; code?: number };
			if (message.type === 'exit') {
				setState('ended');
				dim(message.code ? t('\r\n[终端已结束（退出码 {code}），按任意键重新打开]', { code: message.code }) : t('\r\n[终端已结束，按任意键重新打开]'));
			}
		});
		connection.addEventListener('close', () => {
			window.clearTimeout(receipt);
			if (socket !== connection) return;
			socket = null;
			if (state !== 'ended') {
				setState('ended');
				dim(t('\r\n[与终端的连接断开了，按任意键重新打开]'));
			}
		});
	}

	function becomeReady(): void {
		if (ready || state !== 'running') return;
		ready = true;
		putPending();
	}

	/** The article's file as the running shell finds it from where it is. */
	function pathFor(slug: string): string {
		if (shellArticle === slug) return 'index.md';
		return shellArticle ? `../${slug}/index.md` : `blog/${slug}/index.md`;
	}

	/** A question about a file of the drive, its path as the running shell finds it. */
	function driveQuestion(path: string, text: boolean): string {
		const shown = shellInDrive ? path : `${driveRoot}/${path}`;
		return questionAboutDriveFile(shown, text ? (shellInDrive ? `.retainnote-text/${path}.txt` : `${driveRoot}/.retainnote-text/${path}.txt`) : null);
	}

	/** Types the question waiting into the shell: nothing in it runs until Enter. */
	function putPending(): void {
		if (!pending || !ready || socket?.readyState !== WebSocket.OPEN) return;
		// A command to run (an account's login): run.
		if ('command' in pending) {
			socket.send(encoder.encode(`${pending.command}\r`));
			pending = null;
			terminal.focus();
			return;
		}
		const question = 'slug' in pending ? questionAbout(pathFor(pending.slug), pending.lines) : driveQuestion(pending.drivePath, pending.text);
		pending = null;
		// Typed as keys, one line without Enter: it waits for the author.
		socket.send(encoder.encode(question));
		terminal.focus();
	}

	/** Starts over in the chosen folder, asking first if a shell is running there now. */
	function restart(): void {
		if (state === 'running' && !confirm(t('重新打开终端会结束它里面正在运行的程序，继续吗？'))) return;
		void start();
	}

	terminal.onData((data) => {
		if (state === 'ended') {
			void start();
			return;
		}
		if (socket?.readyState === WebSocket.OPEN) socket.send(encoder.encode(data));
	});
	terminal.onResize(sendSize);

	// The tab starts hidden: open the terminal, and the shell, when it first has a size.
	new ResizeObserver(() => {
		if (!screen.offsetWidth || !screen.offsetHeight) return;
		if (!opened) {
			terminal.open(screen);
			opened = true;
		}
		fit.fit();
		if (state === 'idle') void start();
	}).observe(screen);

	for (const option of cwdOptions) {
		option.addEventListener('click', () => {
			const next = (option.dataset.cwd ?? 'root') as Cwd;
			if (next === cwd) return;
			const before = effectiveCwd();
			const previous = cwd;
			cwd = next;
			if (state !== 'idle' && effectiveCwd() !== before) {
				if (state === 'running' && !confirm(t('在另一个目录重新打开终端？正在运行的程序会被结束。'))) {
					cwd = previous;
					return;
				}
				void start();
			}
			writeCwd(cwd);
			renderCwd();
		});
	}
	restartButton.addEventListener('click', restart);
	renderCwd();

	return {
		/**
		 * The open article, for 当前文章. A running shell stays where it is;
		 * the next one opens in the new article's folder.
		 */
		showArticle(slug: string | null): void {
			article = slug;
			renderCwd();
		},
		/**
		 * Types a question about these lines of an article into the shell,
		 * for the author to finish and send (nothing is sent). A shell that
		 * has ended is opened again first; one not yet opened opens when its
		 * tab is shown.
		 */
		ask(slug: string, lines: SourceLines): void {
			pending = { slug, lines };
			if (state === 'ended') void start();
			else putPending();
		},
		/**
		 * Runs `command` in a new shell in the repository (an account's login, with the project's own programs): what
		 * runs in the terminal now ends, the author asked first.
		 */
		run(command: string): void {
			if (state === 'running' && !confirm(t('在终端里运行 {command}？终端里正在运行的程序会被结束。', { command }))) return;
			cwd = 'root';
			writeCwd(cwd);
			renderCwd();
			pending = { command };
			void start();
		},
		/** The drive's folder (null: none chosen), for 资料库. */
		showDrive(root: string | null): void {
			driveRoot = root;
			renderCwd();
		},
		/** Types a question about a file of the drive, as `ask` does; `text`: point at its words too. */
		askAboutDriveFile(path: string, text: boolean): void {
			pending = { drivePath: path, text };
			if (state === 'ended') void start();
			else putPending();
		},
	};
}
