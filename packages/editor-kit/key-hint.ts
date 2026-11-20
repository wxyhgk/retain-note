const KEY_GLYPHS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', Backspace: '⌫' };

/** A keymap's name for keys (`Mod-Shift-ArrowUp`) as a menu shows it: `⇧⌘↑` on a Mac (its order, as the toolbar has it), `Ctrl+Shift+↑` elsewhere. */
export function keyHint(shortcut: string, mac = /Mac/u.test(globalThis.navigator?.platform ?? '')): string {
	const parts = shortcut.split('-');
	const key = parts.pop() ?? '';
	const shown = KEY_GLYPHS[key] ?? key.toUpperCase();
	const names: Record<string, [string, string]> = { Mod: ['⌘', 'Ctrl'], Shift: ['⇧', 'Shift'], Alt: ['⌥', 'Alt'] };
	const macOrder = ['Alt', 'Shift', 'Mod'];
	if (mac) return [...parts].sort((left, right) => macOrder.indexOf(left) - macOrder.indexOf(right)).map((part) => names[part]?.[0] ?? part).join('') + shown;
	return [...parts.map((part) => names[part]?.[1] ?? part), shown].join('+');
}
