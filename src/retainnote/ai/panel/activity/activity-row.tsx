import { useId, type ReactNode } from 'react';
import { ChevronRight } from '../../../icons/index.ts';

import { cn } from '@retainnote/lib/utils';
import type { Approval, StepStatus } from './model';
import { ApprovalChip, showsApproval } from './step-visuals';
import { useActivityRender } from './activity-context';
import { TimelineFoot } from './timeline-foot';
import { holdInPlace } from './hold-in-place';

// From OpenChamber: packages/ui/src/components/chat/message/parts/toolRow/ToolPartContent.tsx, BlockLine.tsx (adapted)
/**
 * One row of a turn's work, as OpenChamber draws a tool call: a line of its kind's icon (a chevron in its place as the
 * row is pointed at, pointing down while it is open), its title, what it is about, its figure after them; opened, its
 * panel under it, set in from the icon with a thin line down its left that folds it again (BlockBody). The header never
 * moves as the row opens or closes (the panel only grows below it). `variant="child"`: a row of an opened group, the
 * same line a size smaller.
 *
 * What a row says and when it opens by itself is RetainNote's (after codeg's activity-row.tsx, Apache-2.0:
 * `useGroupPlace`, the foot an open group ends on); THIRD_PARTY_NOTICES.md. RetainNote's conversation list draws only
 * the replies near the screen already, so no window of the rows here.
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
			{/* Its kind's icon; a chevron in its place as the row is pointed at (or open), not beside its words: nothing moves. */}
			<span className={cn('activity-marker', variant === 'child' && 'is-child', expandable && 'is-toggle', open && 'is-open')}>
				{marker}
				{expandable ? <RowChevron open={open} /> : null}
			</span>
			<span className="activity-head-words">
				<span className="activity-head-label">{children}</span>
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
	/** Folded from the line down its panel: it stays where it is on the screen (hold-in-place.ts). */
	const foldFromLine = (line: HTMLElement) => {
		const head = line.closest('li')?.querySelector<HTMLElement>(':scope > .activity-head');
		if (head) holdInPlace(head);
		onExpandedChange?.(false);
	};
	return (
		<li className={cn(variant === 'main' ? 'activity-item' : 'activity-child', className)} data-marker={markerKind} data-status={status} data-step-key={stepKey} data-body={open && detail ? '' : undefined} data-open={open || undefined} {...attributes}>
			{expandable ? (
				<button
					type="button"
					className={cn(headClass, 'activity-row-toggle')}
					aria-expanded={open}
					aria-controls={open ? detailId : undefined}
					title={title}
					onClick={(event) => {
						// Folded, it stays where it is on the screen (hold-in-place.ts).
						if (open) holdInPlace(event.currentTarget);
						onExpandedChange?.(!open);
					}}
				>
					{header}
				</button>
			) : (
				<div className={headClass} title={title}>
					{header}
				</div>
			)}
			{addon}
			{open && detail ? (
				<BlockBody id={detailId} onFold={foldFromLine}>
					{detail()}
				</BlockBody>
			) : null}
		</li>
	);
}

// From OpenChamber: packages/ui/src/components/chat/message/parts/BlockLine.tsx (adapted)
/**
 * What a row opened shows, set in under its icon with a thin line down its left; the line (a 12px strip round it) folds
 * the row, as OpenChamber's BlockLine does.
 */
export function BlockBody({ id, onFold, className, children }: { id?: string; onFold?: (line: HTMLElement) => void; className?: string; children: ReactNode }) {
	return (
		<div id={id} className={cn('activity-detail', className)}>
			<span
				aria-hidden="true"
				className={cn('activity-detail-line', onFold && 'is-folding')}
				onClick={(event) => {
					if (!onFold) return;
					event.stopPropagation();
					onFold(event.currentTarget);
				}}
			/>
			{children}
		</div>
	);
}

/** The chevron in a row's icon's place: shown as the row is pointed at or focused, pointing down while it is open. */
export function RowChevron({ open, always = false, className }: { open: boolean; always?: boolean; className?: string }) {
	return <ChevronRight aria-hidden="true" className={cn('activity-chevron', always && 'is-always', open && 'is-open', className)} />;
}

/** A row's figure, after its words (as OpenChamber's duration, +N −M, a failure's reason): how it went, its time. */
export function RowFigure({ children }: { children: ReactNode }) {
	return <span className="activity-figure">{children}</span>;
}

/**
 * Where a group stands in its reply: `current`, the reply is still written with the group its last row (a step may join
 * it); `going`, its foot shows it at work.
 */
export function useGroupPlace(followed: boolean): { current: boolean; going: boolean } {
	const { live } = useActivityRender();
	const current = live && !followed;
	return { current, going: current };
}

/** The foot an open group's members end on. */
export type MembersFoot = { working: boolean; after: 'ring' | 'dot'; what: string; onFold: () => void };

/** An opened group's members, a row each, ending on a foot (busy dots while more may come, then a row that folds it). */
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
						// Folded from its foot: the group's row where the foot was (or under the turn's line), not far above.
						const head = control.closest('.activity-item')?.querySelector<HTMLElement>(':scope > .activity-row-toggle');
						if (head) holdInPlace(head, control);
						foot.onFold();
					}}
				/>
			) : null}
		</ul>
	);
}
