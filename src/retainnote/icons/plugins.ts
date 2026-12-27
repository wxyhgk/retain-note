import { block, body, disc, drawing, line, mark, rect, WEIGHT } from './draw.ts';

// The plugins' blocks (their entries in the / menu, their tabs). A plugin takes nothing from src/: each has its own copy,
// written into it by `node --experimental-strip-types tools/icon-copies.mjs` and held to this one by tests/design.test.ts.

export const widget = drawing('widget', block(body.bar, body.pane, mark.chevron(8.5, 15.25, 180, 2.9), mark.chevron(15.5, 15.25, 0, 2.9)));
export const embed = drawing('embed', block(body.bar, body.pane, mark.arrow(12, 15.25, -45, 4)));
/** The levels of a reaction, over their axes. */
export const energy = drawing('energy', line('M3.25 2.5v18.25H22M6.5 14.75h3.75L13 6.25h3l2.25 5H22'));
export const video = drawing('video', block(rect(1.5, 5, 14.5, 14), [[18, 10.25], [22.75, 6.5], [22.75, 17.5], [18, 13.75]]));
/** Two things laid over each other: what they share is the hole. */
export const compare = drawing('compare', block(disc(8.75, 9.25, 7), disc(15.25, 14.75, 7)));
export const appBlocks = drawing('app-blocks', block(body.tile(2.5, 2.5), body.tile(13.25, 2.5), body.tile(2.5, 13.25), mark.plus(17.4, 17.4, 4.5, WEIGHT.line)));
/** A calculation sent off: the flask, and up. */
export const job = drawing('job', block(body.flask, mark.arrow(12, 15.75, -90, 3.9)));
export const wordCount = drawing('word-count', block(rect(2.75, 13, 4.75, 8), rect(9.65, 3, 4.75, 18), rect(16.5, 8.5, 4.75, 12.5)));
