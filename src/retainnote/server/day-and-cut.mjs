/** Two small helpers of the cheap model's runs (notify/scheduled-run.mjs) and of the welcome's suggestions (ai/welcome-suggestions.mjs). */

/** A day as the files are named (2026-11-22), in this machine's time. */
export const dayOf = (ms) => {
	const date = new Date(ms);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** `text` at most `most` characters, … where it was cut. */
export const cut = (text, most) => {
	const value = String(text ?? '').trim();
	return value.length > most ? `${value.slice(0, most - 1).trimEnd()}…` : value;
};
