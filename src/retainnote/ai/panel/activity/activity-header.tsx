import { forwardRef, type MouseEvent } from 'react';
import { Layers } from '../../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { pictureUrl } from '../../ai-markdown';
import type { ActivitySummary } from './model';
import { RowChevron } from './activity-row';

/** How long, as the capsule says it: 1 分钟 4 秒, 2 小时 0 分钟 5 秒, 9 秒 (codeg's formatElapsedLabel). */
export function elapsedLabel(ms: number): string {
	const total = Math.max(0, ms);
	const hours = Math.floor(total / 3_600_000);
	const minutes = Math.floor((total % 3_600_000) / 60_000);
	const seconds = Math.floor((total % 60_000) / 1000);
	if (hours > 0) return t('{hours} 小时 {minutes} 分钟 {seconds} 秒', { hours, minutes, seconds });
	if (minutes > 0) return t('{minutes} 分钟 {seconds} 秒', { minutes, seconds });
	return t('{seconds} 秒', { seconds });
}

/** The separator of what the capsule says. */
export const SEPARATOR = ' · ';

// From OpenChamber: packages/ui/src/components/chat/engine/native/rows/turnFold.ts, foldLine.ts (adapted)
/**
 * The line a turn's work folds into, as OpenChamber's turn fold: a stack of layers for its icon (a chevron in its place
 * as it is pointed at, pointing down while open), 「执行过程 14 步 · 1 次失败 · 3 分钟 34 秒」 in the rows' colours
 * (while it goes on 「进行中 6 步」, the words shining). The steps counted, then how many failed (in red, a link to the
 * first; failures a later step redid: 「N 次失败，已恢复」, gray), how many were cut off, then how long the turn took. The
 * whole line folds and opens the turn; nothing in it can be selected (a second quick press selected a word in it).
 * Folded, the pictures its steps looked at, small, after it (RetainNote's).
 *
 * What it says, after codeg's src/components/message/activity/activity-header.tsx (Apache-2.0); THIRD_PARTY_NOTICES.md.
 */
export const ActivityHeader = forwardRef<HTMLDivElement, { summary: ActivitySummary; completed: boolean; hasSteps: boolean; elapsed: string | null; toggle?: { open: boolean; onToggle: () => void; controls?: string }; onJumpToFailure?: () => void; pictures?: string[]; turnId: string; 'data-ui-id'?: string }>(function ActivityHeader({ summary, completed, hasSteps, elapsed, toggle, onJumpToFailure, pictures = [], turnId, 'data-ui-id': uiId }, ref) {
	const label = !completed ? t('进行中') : hasSteps ? t('执行过程') : t('回复');
	const pieces = summary.steps > 0 ? [t('{count} 步', { count: summary.steps })] : [];
	const failure = summary.failed > 0 ? (summary.unrecovered > 0 ? { text: t('{count} 次失败', { count: summary.unrecovered }), danger: true } : { text: t('{count} 次失败，已恢复', { count: summary.failed }), danger: false }) : null;
	const interrupted = summary.interrupted > 0 ? t('{count} 次中断', { count: summary.interrupted }) : null;
	const hasSummary = pieces.length > 0 || Boolean(failure) || Boolean(interrupted);
	const onClick = toggle
		? (event: MouseEvent<HTMLDivElement>) => {
				if ((event.target as Element | null)?.closest('button')) return;
				toggle.onToggle();
			}
		: undefined;
	return (
		<div ref={ref} className={cn('activity-capsule', toggle && 'is-toggle')} data-turn={turnId} data-ui-id={uiId} data-open={toggle ? String(toggle.open) : undefined} onClick={onClick}>
			<span className={cn('activity-marker', toggle && 'is-toggle', toggle?.open && 'is-open')}>
				<span className="rail-icon" data-status={completed ? 'succeeded' : 'running'} aria-hidden="true">
					<Layers aria-hidden="true" className="rail-glyph" />
				</span>
				{toggle ? <RowChevron open={toggle.open} className="activity-capsule-chevron" /> : null}
			</span>
			<span className="activity-capsule-words">
				<span className="activity-capsule-lead">
					{toggle ? (
						<button type="button" className={cn('activity-capsule-label', !completed && 'activity-shimmer')} aria-expanded={toggle.open} aria-controls={toggle.controls} title={toggle.open ? t('收起这一轮的过程') : t('展开这一轮的过程')} onClick={toggle.onToggle}>
							{label}
						</button>
					) : (
						<span className={cn('activity-capsule-label', !completed && 'activity-shimmer')}>{label}</span>
					)}
					{hasSummary ? (
						<span className="activity-capsule-summary">
							{pieces.join(SEPARATOR)}
							{failure ? (
								<>
									{pieces.length > 0 ? SEPARATOR : null}
									{failure.danger && onJumpToFailure ? (
										<button type="button" className="activity-capsule-failed" title={t('查看失败的步骤')} onClick={onJumpToFailure}>
											{failure.text}
										</button>
									) : (
										<span className={failure.danger ? 'activity-capsule-failed' : undefined}>{failure.text}</span>
									)}
								</>
							) : null}
							{interrupted ? (
								<>
									{pieces.length > 0 || failure ? SEPARATOR : null}
									{interrupted}
								</>
							) : null}
						</span>
					) : null}
				</span>
				{elapsed ? (
					<span className={cn('activity-capsule-time', !hasSummary && 'is-alone')}>
						{hasSummary ? SEPARATOR : null}
						{elapsed}
					</span>
				) : null}
			</span>
			{toggle && !toggle.open ? pictures.map((path) => <img key={path} className="activity-capsule-picture" src={pictureUrl(path)} alt="" />) : null}
		</div>
	);
});
