import { ChevronUp, LoaderCircle } from '../../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { RailIcon } from './rail-icon';

/** The foot a list of steps ends on, as its host hands it over (a reply, a group). */
export type ActivityFoot = { working: boolean; what: string; onFold: (control: HTMLButtonElement) => void };

/**
 * The foot of an open list of steps, its last line: while the steps go on, OpenChamber's loader turning in the icons'
 * column (`loader-4 animate-spin`; nothing more is said there of what is at work); once they are done, a line like the
 * steps', a chevron up for its icon and 「收起 14 步 · 3 分钟 34 秒」, which folds the list away. The two take the same height: nothing under the list moves as the steps
 * end. (Which list ends on one, and what folding it does, after codeg's timeline-foot.tsx, Apache-2.0;
 * THIRD_PARTY_NOTICES.md.)
 */
export function TimelineFoot({ variant = 'main', after = 'ring', working, what, onFold }: { variant?: 'main' | 'child'; after?: 'ring' | 'dot' } & ActivityFoot) {
	const main = variant === 'main';
	const row = main ? 'activity-item' : 'activity-child';
	const afterDot = !main && after === 'dot' ? 'dot' : undefined;
	if (working) {
		return (
			<li aria-hidden="true" className={cn(row, 'is-working')} data-marker="working" data-after={afterDot}>
				<span className="activity-working">
					<LoaderCircle aria-hidden="true" />
				</span>
			</li>
		);
	}
	return (
		<li className={row} data-marker="foot" data-after={afterDot}>
			<button type="button" className={cn('activity-foot', main ? 'is-main' : 'is-child')} onClick={(event) => onFold(event.currentTarget)}>
				<span className={cn('activity-marker', !main && 'is-child')}>
					<RailIcon icon={ChevronUp} status="succeeded" size={main ? 'md' : 'sm'} />
				</span>
				<span className="activity-foot-verb">{t('收起')}</span> <span className="activity-foot-what">{what}</span>
			</button>
		</li>
	);
}
