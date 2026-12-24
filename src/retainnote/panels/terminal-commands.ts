// Passive OSC 133 integration, inspired by Kettu's terminal/shell-integration.ts.
// No startup script, shell configuration or command text is required.
import type { IMarker, Terminal } from '@xterm/xterm';

type Command = { marker: IMarker; exit?: 'success' | 'failure'; element?: HTMLElement };

export function bindTerminalCommands(pane: HTMLElement, term: Terminal): () => void {
	const controls = pane.querySelector<HTMLElement>('#terminal-commands')!;
	const prev = controls.querySelector<HTMLButtonElement>('[data-command="prev"]')!;
	const next = controls.querySelector<HTMLButtonElement>('[data-command="next"]')!;
	const commands: Command[] = [];
	let selected: Command | undefined;
	let selectedTop = -1;
	const normal = () => term.buffer.active.type === 'normal';

	function paint(command: Command) {
		const el = command.element;
		if (!el) return;
		el.classList.add('terminal-command-mark');
		el.dataset.exit = command.exit ?? 'unknown';
		el.toggleAttribute('data-current', command === selected);
	}
	function select(command?: Command) {
		const before = selected;
		selected = command;
		if (before) paint(before);
		if (command) paint(command);
	}
	function target(direction: number) {
		if (!normal() || !commands.length) return;
		if (selected) return commands[commands.indexOf(selected) + direction];
		const { viewportY, baseY } = term.buffer.active;
		if (direction > 0) return commands.find(c => c.marker.line > viewportY);
		// At the bottom several prompts can share the same clamped scroll
		// position. Keep a selected marker so consecutive jumps still work.
		if (viewportY === baseY) return commands.at(-1);
		for (let i = commands.length - 1; i >= 0; i--) {
			if (commands[i].marker.line < viewportY) return commands[i];
		}
	}
	function refresh() {
		if (!normal() || selected?.marker.isDisposed || term.buffer.active.viewportY !== selectedTop) select();
		controls.hidden = !normal() || !commands.length;
		prev.disabled = !target(-1);
		next.disabled = !target(1);
	}
	function jump(direction: number) {
		const command = target(direction);
		if (!command) return false;
		term.scrollToLine(command.marker.line);
		selectedTop = term.buffer.active.viewportY;
		select(command);
		refresh();
		term.focus();
		return true;
	}
	prev.onclick = () => jump(-1);
	next.onclick = () => jump(1);
	pane.addEventListener('keydown', (e) => {
		if (e.target !== term.textarea || e.isComposing || e.altKey || e.defaultPrevented) return;
		if (!(e.ctrlKey && e.shiftKey && !e.metaKey || e.metaKey && !e.ctrlKey && !e.shiftKey)) return;
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		if (!jump(e.key === 'ArrowUp' ? -1 : 1)) return;
		e.preventDefault();
		e.stopPropagation();
	}, true);
	term.parser.registerOscHandler(133, data => {
		if (!normal()) return false;
		const [action, code] = data.split(';', 2);
		const last = commands.at(-1);
		if (action === 'A') {
			const marker = term.registerMarker(0);
			if (!marker) return false;
			if (last?.marker.line === marker.line) last.marker.dispose();
			const command: Command = { marker };
			commands.push(command);
			marker.onDispose(() => {
				const index = commands.indexOf(command);
				if (index >= 0) commands.splice(index, 1);
				if (selected === command) select();
				refresh();
			});
			term.registerDecoration({ marker, layer: 'top' })?.onRender(element => {
				command.element = element;
				paint(command);
			});
			if (commands.length > 200) commands[0].marker.dispose();
			refresh();
		} else if (action === 'D' && last && /^-?\d+$/u.test(code)) {
			last.exit = Number(code) === 0 ? 'success' : 'failure';
			paint(last);
		}
		return false;
	});
	term.buffer.onBufferChange(refresh);
	term.onScroll(refresh);
	return () => {
		for (const command of [...commands]) command.marker.dispose();
		refresh();
	};
}
