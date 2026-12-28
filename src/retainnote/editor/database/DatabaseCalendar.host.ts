/** Dependencies shared with the built-in view. Dynamic imports use these same instances. */
export { cn } from '@retainnote/lib/utils';
export { locale } from '@blog/i18n/index.mjs';
export { freeColumnName, shownDate, TITLE, type Column, type Row } from '@blog/database/config.ts';
export { calendarColumn, dayIn, monthAfter, monthDays, rowsByDay, today, weekday, weekStart } from '@blog/database/calendar.ts';
export { typeName, weekdays } from './database-parts';
export { RowMore, useCards, useRowMenu } from './database-row-menu';
export { RowTitle } from './database-title';
export { CardValue } from './DatabaseBoard';
export { carriedRows, ROW_DRAG } from '../../common/row-drag';
