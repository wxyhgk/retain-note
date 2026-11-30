/**
 * What is going on (a spinner, a dot breathing, words with light sweeping over them) on one beat, the whole window's:
 * each such animation, as it starts, set back to the page's own start (its startTime 0 on the document's timeline), so
 * that all of them of one length turn, breathe and sweep together however late each began (as codeg's spinners: its
 * delay "now mod period"; done here once for every one of them, those of the CSS of other parts too, not one by one).
 * The animations, by their keyframes' names: design.css's shared ones, Tailwind's (whose lengths design.css sets to
 * the same), and those of the parts not yet moved to them. A caret's blinking is not one: it starts again as one types.
 */
const BEATS = new Set([
	// design.css: the shared ones.
	'retainnote-spin',
	'retainnote-breathe',
	// Tailwind's animate-spin and animate-pulse (design.css gives them the shared keyframes; their own, in case).
	'spin',
	'pulse',
	// The parts' own (ai-panel.css, retainnote-page.css, the compute package's job-view.css).
	'ai-spin',
	'ai-welcome-turn',
	'task-pulse',
	'job-pulse',
	'job-progress',
	'ai-shimmer-window',
	'ai-shimmer-copy',
	'ai-shimmer-sweep',
]);

/** The one that started (the element's own, or its ::before's or ::after's: those only with `subtree`, which is the
 * element's and what is in it), set back. */
function align(event: AnimationEvent): void {
	if (!BEATS.has(event.animationName) || !(event.target instanceof Element)) return;
	const pseudo = event.pseudoElement || null;
	for (const animation of event.target.getAnimations(pseudo ? { subtree: true } : undefined)) {
		if (!(animation instanceof CSSAnimation) || animation.animationName !== event.animationName || animation.startTime === 0) continue;
		if (((animation.effect as KeyframeEffect | null)?.pseudoElement ?? null) !== pseudo) continue;
		if (pseudo && (animation.effect as KeyframeEffect | null)?.target !== event.target) continue;
		animation.startTime = 0;
	}
}

if (typeof document !== 'undefined' && typeof CSSAnimation !== 'undefined' && 'getAnimations' in Element.prototype) {
	document.addEventListener('animationstart', align, true);
}
