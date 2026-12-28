import { WEIGHT, arcBand, bar, block, drawing, line, mark, pip, rect } from './draw.ts';

// A database's own. The other kinds of its columns and views are things drawn already (a date is the calendar, a link the
// link): index.ts names them (`PropertyDate`, `ViewTable`…).

/** Words an AI writes: a spark over the lines of a text. */
export const propertyAi = drawing('property-ai', block(mark.spark(7.75, 8, 7), bar(16, 6.5, 6, WEIGHT.line), bar(14, 12.5, 8, WEIGHT.line), bar(2, 18.75, 20, WEIGHT.line)));
/** A board: columns of unlike heights. */
export const viewTimeline = drawing('view-timeline', block(rect(2, 3, 11, 4.75), rect(7.5, 9.75, 14.5, 4.75), rect(4.5, 16.5, 9, 4.75)));
export const viewBoard = drawing('view-board', block(rect(2, 2.5, 5.5, 19), rect(9.25, 2.5, 5.5, 11.5), rect(16.5, 2.5, 5.5, 15.5)));
/** A chart's kinds, besides upright bars (chart-column-big): their two axes, and what is drawn on them; a ring of three parts. */
const AXES = line('M3.25 2v18.75H22');
export const chartBars = drawing('chart-bars', AXES, block(rect(6.75, 3.5, 13.5, 5), rect(6.75, 11, 8, 5)));
export const chartLine = drawing('chart-line', AXES, line('M6.5 15.5l4.5-5.5 4 3.5 6.5-8.5'));
export const chartDonut = drawing('chart-donut', block(arcBand(12, 12, 7.5, -80, 65, 5.5), arcBand(12, 12, 7.5, 85, 170, 5.5), arcBand(12, 12, 7.5, 190, 260, 5.5)));
export const chartScatter = drawing('chart-scatter', AXES, block(pip(9, 14.5, 3.25), pip(13, 8.5, 3.25), pip(17.5, 13.5, 3.25), pip(19.5, 5, 3.25)));
