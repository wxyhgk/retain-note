// The desktop app quitting with words just typed (they are saved a moment after the typing stops): it is told while there
// are some, and has them saved before it goes (tools/retainnote-electron/src/quit-save.ts); the installer too.
import { desktopBridge } from '../common/desktop-bridge.ts';

/** What is written on the page: the article open, a row's text in its peek. */
export type Written = {
	flush(): Promise<boolean>;
	hasUnsavedEdits(): boolean;
	/** Told of each change of it, one not typed too (a plugin's, an AI's). */
	subscribe(listener: (now: { dirty: boolean }) => void): unknown;
};

/** How long after the last key or click it is looked at again: a little after the page has saved by itself. */
const LOOK_AFTER = 1000;

/** All of it saved, and nothing typed meanwhile. */
export async function saveAll(written: readonly Written[]): Promise<boolean> {
	let saved = true;
	for (const each of written) if (each.hasUnsavedEdits() && !(await each.flush())) saved = false;
	return saved && !written.some((each) => each.hasUnsavedEdits());
}

/**
 * Says at once that there may be edits, at any key or click (what the editor holds is not read then: a long page's would
 * be written out at each key), and that there are none once it is quiet and they are saved.
 */
export function followUnsaved(target: EventTarget, written: readonly Written[], say: (unsaved: boolean) => void): void {
	let told: boolean | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tell = (unsaved: boolean) => {
		if (told === unsaved) return;
		told = unsaved;
		say(unsaved);
	};
	const look = () => {
		const unsaved = written.some((each) => each.hasUnsavedEdits());
		tell(unsaved);
		if (unsaved) timer = setTimeout(look, LOOK_AFTER);
	};
	const touched = () => {
		tell(true);
		clearTimeout(timer);
		timer = setTimeout(look, LOOK_AFTER);
	};
	for (const kind of ['keydown', 'input', 'compositionend', 'pointerup', 'drop', 'paste', 'cut']) target.addEventListener(kind, touched, { capture: true });
	for (const each of written) each.subscribe(({ dirty }) => { if (dirty) touched(); });
	tell(false);
}

export function saveForDesktop(written: readonly Written[]): void {
	const bridge = desktopBridge();
	if (bridge?.platform !== 'electron') return;
	const { onPrepareUpgrade, tellUnsaved } = bridge.electron.window;
	onPrepareUpgrade?.(() => saveAll(written));
	if (tellUnsaved) followUnsaved(window, written, tellUnsaved);
}
