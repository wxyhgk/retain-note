import { WEIGHT, bar, block, drawing, mark, rect } from './draw.ts';

// A database's own. The other kinds of its columns and views are things drawn already (a date is the calendar, a link the
// link): index.ts names them (`PropertyDate`, `ViewTable`…).

/** Words an AI writes: a spark over the lines of a text. */
export const propertyAi = drawing('property-ai', block(mark.spark(7.75, 8, 7), bar(16, 6.5, 6, WEIGHT.line), bar(14, 12.5, 8, WEIGHT.line), bar(2, 18.75, 20, WEIGHT.line)));
/** A board: columns of unlike heights. */
export const viewTimeline = drawing('view-timeline', block(rect(2, 3, 11, 4.75), rect(7.5, 9.75, 14.5, 4.75), rect(4.5, 16.5, 9, 4.75)));
export const viewBoard = drawing('view-board', block(rect(2, 2.5, 5.5, 19), rect(9.25, 2.5, 5.5, 11.5), rect(16.5, 2.5, 5.5, 15.5)));
