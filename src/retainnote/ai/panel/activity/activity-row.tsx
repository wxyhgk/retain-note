import { useId, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { cn } from '@retainnote/lib/utils';
import type { Approval, StepStatus } from './model';
import { ApprovalChip, showsApproval } from './step-visuals';
import { useActivityRender } from './activity-context';
import { TimelineFoot } from './timeline-foot';
import { holdInPlace } from './hold-in-place';

/**
 * One row of a timeline: a marker on the rail (a ring, or a dot), a one-line header (its words at the start, a figure at
 * the end, a faint dashed line between), and a panel under it the header opens. The header never moves as the row
 * opens or closes (the panel only grows below it); the chevron after its words always keeps its room, shown as the row
 * is pointed at or open, so nothing shifts as it appears. `variant="child"`: a row inside an opened group, a smaller
 * marker on a dashed rail of its own.
 *
 * After codeg's src/components/message/activity/activity-row.tsx (`ActivityRow`, `RowChevron`, `RowFigure`,
 * `ActivityMembers`, `useGroupPlace`), Apache-2.0; THIRD_PARTY_NOTICES.md. No window of the rows drawn (codeg's
 * use-timeline-window): RetainNote's conversation list draws only the replies near the screen already.
 */
export function ActivityRow({
	stepKey,
	status,
	marker,
	markerKind = 'ring',
	variant = 'main',
	children,
	trailing,
	approval = null,
	expandable = false,
	expanded = false,
	onExpandedChange,
	detail,
	addon,
	title,
	className,
	attributes,
}: {
	stepKey: string;
	status?: StepStatus;
	marker: ReactNode;
	markerKind?: 'ring' | 'dot';
	variant?: 'main' | 'child';
	children: ReactNode;
	trailing?: ReactNode;
	approval?: Approval | null;
	expandable?: boolean;
	expanded?: boolean;
	onExpandedChange?: (open: boolean) => void;
	/** The panel under the header: only drawn while open. */
	detail?: () => ReactNode;
	/** Always under the header, open or not (a running command's last lines, a thought's window). */
	addon?: ReactNode;
	title?: string;
	className?: string;
	/** Of the row's element (RetainNote's own hooks: data-kind, a thought's id). */
	attributes?: Record<string, string | undefined>;
}) {
	const detailId = useId();
	const open = expandable && expanded;
	const chip = status && showsApproval(approval, status) ? <ApprovalChip approval={approval} /> : null;
	const header = (
		<>
			<span className="activity-head-words">
				<span className="activity-head-label">{children}</span>
				{expandable ? <RowChevron open={open} /> : null}
			</span>
			{trailing || chip ? (
				<RowFigure>
					{chip}
					{trailing}
				</RowFigure>
			) : null}
		</>
	);
	const headClass = cn('activity-head', variant === 'child' && 'is-child');
	return (
		<li className={cn(variant === 'main' ? 'activity-item' : 'activity-child', className)} data-marker={markerKind} data-status={status} data-step-key={stepKey} data-body={open && detail ? '' : undefined} data-open={open || undefined} {...attributes}>
			<span className={cn('activity-marker', `is-${variant}-${markerKind}`)}>{marker}</span>
			{expandable ? (
				<button type="button" className={cn(headClass, 'activity-row-toggle')} aria-expanded={open} aria-controls={open ? detailId : undefined} title={title} onClick={(event) => {
						// Folded, it stays where it is on the screen (hold-in-place.ts).
						if (open) holdInPlace(event.currentTarget);
						onExpandedChange?.(!open);
					}}>
					{header}
				</button>
			) : (
				<div className={headClass} title={title}>
					{header}
				</div>
			)}
			{addon}
			{open && detail ? (
				<div id={detailId} className="activity-detail">
					{detail()}
				</div>
			) : null}
		</li>
	);
}

/** The chevron after a row's words: its room always kept, shown as the row is pointed at or focused, or open. */
export function RowChevron({ open, always = false, className }: { open: boolean; always?: boolean; className?: string }) {
	return <ChevronRight aria-hidden="true" className={cn('activity-chevron', always && 'is-always', open && 'is-open', className)} />;
}

/**
 * A row's end column: its figure, its status word, its time; it takes the line's room past the words, a faint dashed
 * line across it up to the figure, so a figure at the far end of a wide row still reads as its words'.
 */
export function RowFigure({ children }: { children: ReactNode }) {
	return <span className="activity-figure">{children}</span>;
}

/**
 * Where a group stands in its reply: `current`, the reply is still written with the group its last row (a step may join
 * it); `going`, its foot turns.
 */
export function useGroupPlace(followed: boolean): { current: boolean; going: boolean } {
	const { live } = useActivityRender();
	const current = live && !followed;
	return { current, going: current };
}

/** The foot an open group's members end on. */
export type MembersFoot = { working: boolean; after: 'ring' | 'dot'; what: string; onFold: () => void };

/** An opened group's members, on a dashed rail of their own, ending on a foot (the turning ring, then a row that folds it). */
export function ActivityMembers({ foot, children }: { foot?: MembersFoot; children: ReactNode }) {
	return (
		<ul role="list" className="activity-children">
			{children}
			{foot ? (
				<TimelineFoot
					variant="child"
					after={foot.after}
					working={foot.working}
					what={foot.what}
					onFold={(control) => {
						// Folded from its foot: the group's row where the foot was (or under the capsule), not far above.
						const head = control.closest('.activity-item')?.querySelector<HTMLElement>(':scope > .activity-row-toggle');
						if (head) holdInPlace(head, control);
						foot.onFold();
					}}
				/>
			) : null}
		</ul>
	);
}
