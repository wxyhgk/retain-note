import { cn } from '@retainnote/lib/utils';

/**
 * Words of something going on, a light passing over them (not the whole of them fading in and out): the words as they
 * are, to be selected and read out; over them, `active`, a copy of them a shade darker seen through a window that
 * crosses them. The window and the copy move by the same amount the opposite ways (transforms only), so the copy stays
 * on the words. Under reduced motion, no light (ai-panel.css).
 *
 * After DeepSeek Harness's TextShimmer (MIT, Copyright (c) 2026 DeepSeek): packages/client/ui-primitives/src/TextShimmer.tsx
 * and TextShimmer.module.css (a string only here; the copy drawn by CSS from data-text, so it is never selected).
 * See THIRD_PARTY_NOTICES.md.
 */
export function Shimmer({ text, active, className }: { text: string; active: boolean; className?: string }) {
	return (
		<span className={cn('ai-shimmer', className)} data-shimmer={active || undefined}>
			<span className="ai-shimmer-words">{text}</span>
			{active && (
				<span className="ai-shimmer-light" aria-hidden="true" inert>
					<span className="ai-shimmer-window">
						<span className="ai-shimmer-copy" data-text={text} />
					</span>
				</span>
			)}
		</span>
	);
}
