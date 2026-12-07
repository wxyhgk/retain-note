// Adapted from OpenMuse (https://github.com/OpenMuseAgent/OpenMuse), openmuse/prompts.py, MIT License, Copyright (c) 2026 OpenMuse Contributors.

/**
 * Work done in the background (a scheduled task's run) that found nothing the author need hear: its answer begins
 * with `[quiet]`, kept where it was asked but not told to the author (no notice), and shown as one gray line. As
 * OpenMuse's background passes (`QUIET_MARKER`, `split_quiet`): the agent told how (the host's words), the marker read
 * from the start of its answer, in any case, the rest kept.
 */

/** The marker an answer with nothing worth telling begins with. */
export const QUIET_MARKER = '[quiet]';

/**
 * What the user item of a turn begun by work in the background (a scheduled task's run, an AI's own timer:
 * automation-dispatch.mjs) says it came by (`via`): not the author, so that the page does not call them for it as for
 * their own (progress.mjs `automated`); the task tells them of it when it found something.
 */
export const AUTOMATION_VIA = 'automation';

/**
 * Whether `text` begins with the marker, and the text without it: `[quiet] 都看过了` → `{ quiet: true, text: '都看过了' }`;
 * anything else as it is.
 * @param {string} text
 * @returns {{ quiet: boolean, text: string }}
 */
export function splitQuiet(text) {
	const said = String(text ?? '');
	const stripped = said.trimStart();
	if (stripped.slice(0, QUIET_MARKER.length).toLowerCase() === QUIET_MARKER) return { quiet: true, text: stripped.slice(QUIET_MARKER.length).replace(/^[\s:：,，\-—]+/u, '') };
	return { quiet: false, text: said };
}
