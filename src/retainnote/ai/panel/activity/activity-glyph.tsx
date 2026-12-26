import type { ReactNode } from 'react';
import { Feather } from '../../../icons/index.ts';

import { cn } from '@retainnote/lib/utils';
import type { StepStatus } from './model';

/**
 * A running step's little animated glyph (ai-panel.css `.ai-glyph`): Claude Code's working marks redrawn as
 * CSS shapes in the rows' own ink colour — three dots for thinking (a wave), marching dots for reading and
 * searching, a 2×2 dot grid for a command, a wiggling feather quill for writing, and pulsing rings when the
 * step waits on the author. Shapes only (no copied assets): dots, rings and a generic feather.
 */
export type GlyphKind = 'think' | 'read' | 'search' | 'code' | 'quill' | 'blocked' | 'default';

/** A step kind's working glyph: the timeline's kinds (step-visuals.tsx) onto the marks above. */
export function glyphKindOf(kind: string): GlyphKind {
	switch (kind) {
		case 'think':
		case 'thought':
			return 'think';
		case 'command':
			return 'code';
		case 'edit':
			return 'quill';
		case 'read':
		case 'explore':
			return 'read';
		case 'search':
		case 'web-search':
		case 'fetch':
			return 'search';
		default:
			return 'default';
	}
}

export function ActivityGlyph({ kind, className }: { kind: GlyphKind; className?: string }) {
	if (kind === 'quill') {
		return (
			<span className={cn('ai-glyph', className)} data-glyph="quill" aria-hidden="true">
				<Feather className="ai-glyph-quill" aria-hidden="true" />
			</span>
		);
	}
	if (kind === 'blocked') {
		return (
			<span className={cn('ai-glyph', className)} data-glyph="blocked" aria-hidden="true">
				<span className="ai-glyph-target">
					<i />
					<i />
					<b />
				</span>
			</span>
		);
	}
	return (
		<span className={cn('ai-glyph', className)} data-glyph={kind} aria-hidden="true">
			<span className="ai-glyph-dots">
				{kind === 'code' ? <><i /><i /><i /><i /></> : <><i /><i /><i /></>}
			</span>
		</span>
	);
}

/**
 * The glyph a rail marker shows instead of its step's static icon: a running step by its kind, one waiting
 * on the author as the pulsing target, anything else nothing (the icon as it was).
 */
export function runningGlyph(kind: string, status: StepStatus): ReactNode | undefined {
	if (status === 'awaiting') return <ActivityGlyph kind="blocked" />;
	if (status !== 'running') return undefined;
	return <ActivityGlyph kind={glyphKindOf(kind)} />;
}
