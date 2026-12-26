import { drawing } from './draw.ts';
import { box, circle, dot, line } from './outline.ts';

// A database's: the kinds of its columns (heads, lists of columns, filters, a row's properties) and of its views (tabs,
// 布局). Their names are their own, not lucide's: none of lucide's is covered over by them elsewhere.

export const propertyTitle = drawing('property-title', line('M2.75 18 7.5 6l4.75 12M4.4 14h6.2'), circle(17.25, 14.5, 3.5), line('M20.75 11v7'));
export const propertyText = drawing('property-text', line('M4 6.75h16M4 12h16M4 17.25h9'));
export const propertyNumber = drawing('property-number', line('M10 4 8 20M16 4l-2 16M4.5 9h15.75M3.75 15H19.5'));
export const propertySelect = drawing('property-select', circle(12, 12, 8.75), line('m8.5 10.75 3.5 3.5 3.5-3.5'));
export const propertyMulti = drawing('property-multi', ...[6.25, 12, 17.75].map((y) => dot(4.75, y, 1.6)), line('M9.75 6.25H20.5M9.75 12H20.5M9.75 17.75H20.5'));
export const propertyDate = drawing('property-date', box(3.75, 5, 16.5, 15.5, 2.75), line('M3.75 10h16.5M8.25 3v3.75M15.75 3v3.75'));
export const propertyCheckbox = drawing('property-checkbox', box(3.75, 3.75, 16.5, 16.5, 3), line('m8 12.4 2.8 2.8L16 9.4'));
export const propertyUrl = drawing('property-url', line('m9.4 14.6 5.2-5.2M11.2 7.3l2.4-2.4a3.9 3.9 0 0 1 5.5 5.5l-2.4 2.4M12.8 16.7l-2.4 2.4a3.9 3.9 0 0 1-5.5-5.5l2.4-2.4'));
/** Words an AI writes: a spark over the lines of a text. */
export const propertyAi = drawing('property-ai', line('M8 3.5c.5 3 1.5 4 4.5 4.5-3 .5-4 1.5-4.5 4.5-.5-3-1.5-4-4.5-4.5 3-.5 4-1.5 4.5-4.5zM16 8h4M14 13h6M4 18h16'));

export const viewTable = drawing('view-table', box(3.25, 4.5, 17.5, 15, 2.75), line('M3.25 9.5h17.5M3.25 14.5h17.5M9.5 9.5v10'));
export const viewBoard = drawing('view-board', box(3.5, 4, 7, 16, 2.25), box(13.5, 4, 7, 10, 2.25));
export const viewGallery = drawing('view-gallery', ...[3.75, 13.5].flatMap((y) => [box(3.75, y, 6.75, 6.75, 2), box(13.5, y, 6.75, 6.75, 2)]));
