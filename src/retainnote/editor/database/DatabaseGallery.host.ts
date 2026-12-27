/** Dependencies shared with the built-in view. Dynamic imports use these same instances. */
export { cn } from '@retainnote/lib/utils';
export { shown, type DatabaseConfig, type Row } from '@blog/database/config.ts';
export { RowMore, useCards, useRowMenu } from './database-row-menu';
export { CardValue } from './DatabaseBoard';
export { carriedRows, ROW_DRAG } from '../../common/row-drag';
