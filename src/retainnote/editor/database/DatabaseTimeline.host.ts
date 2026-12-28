/** Dependencies shared with the built-in view. Dynamic imports use these same instances. */
export { cn } from '@retainnote/lib/utils';
export { locale } from '@blog/i18n/index.mjs';
export { askedFor, boardLists, freeColumnName, shown, shownDate, TIMELINE_SCALES, TITLE, type Column, type Row, type TimelineScale } from '@blog/database/config.ts';
export { calendarColumn, dayIn, endColumn, today, weekday, weekStart } from '@blog/database/calendar.ts';
export { dayAt, DAY_WIDTH, dayNumber, FIRST_DAY, LAST_DAY, movedDays, spanOf, stretches, type Span } from '@blog/database/timeline.ts';
export { MenuRow, Pop, weekdays } from './database-parts';
export { EndChoices, useDayWrites } from './database-dates';
export { RowMore, useCards, useRowMenu } from './database-row-menu';
export { RowTitle } from './database-title';
export { CardValue } from './DatabaseBoard';
export { GroupName } from './DatabaseTable';
export { carriedRows, ROW_DRAG } from '../../common/row-drag';
