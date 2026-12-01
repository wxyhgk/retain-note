import { ChevronUp } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { RailIcon, TurningRing } from './rail-icon';

/** The foot a list of steps ends on, as its host hands it over (a reply, a group). */
export type ActivityFoot = { working: boolean; what: string; onFold: (control: HTMLButtonElement) => void };

/**
 * The foot of an open list of steps, the last thing on its rail: while the steps go on, the turning ring of an agent at
 * work; once they are done, a row like the steps', a ring with the fold's chevron in it and 「收起 14 步 · 3 分钟 34 秒」
 * beside it, which folds the list away. The two take the same height: nothing under the list moves as the steps end.
 *
 * After codeg's src/components/message/activity/timeline-foot.tsx (Apache-2.0; THIRD_PARTY_NOTICES.md).
 */
export function TimelineFoot({ variant = 'main', after = 'ring', working, what, onFold }: { variant?: 'main' | 'child'; after?: 'ring' | 'dot' } & ActivityFoot) {
	const main = variant === 'main';
	const row = main ? 'activity-item' : 'activity-child';
	const afterDot = !main && after === 'dot' ? 'dot' : undefined;
	if (working) {
		return (
			<li aria-hidden="true" className={cn(row, 'is-working')} data-marker="working" data-after={afterDot}>
				<TurningRing className={main ? 'is-main' : 'is-child'} />
			</li>
		);
	}
	return (
		<li className={row} data-marker="foot" data-after={afterDot}>
			<button type="button" className={cn('activity-foot', main ? 'is-main' : 'is-child')} onClick={(event) => onFold(event.currentTarget)}>
				<span className={cn('activity-marker', main ? 'is-main-ring' : 'is-child-ring')}>
					<RailIcon icon={ChevronUp} status="succeeded" size={main ? 'md' : 'sm'} />
				</span>
				<span className="activity-foot-verb">{t('收起')}</span> <span className="activity-foot-what">{what}</span>
			</button>
		</li>
	);
}
