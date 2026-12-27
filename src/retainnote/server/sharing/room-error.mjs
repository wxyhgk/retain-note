import { t } from '@blog/i18n/index.mjs';

export class RoomError extends Error {}
export function check(ok, message = t('操作无效，请重新打开共享页面')) {
	if (!ok) throw new RoomError(message);
}
