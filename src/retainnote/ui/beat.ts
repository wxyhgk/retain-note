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

function align(event: AnimationEvent): void {
	if (!BEATS.has(event.animationName) || !(event.target instanceof Element)) return;
	for (const animation of event.target.getAnimations({ subtree: true })) {
		if (typeof CSSAnimation !== 'undefined' && animation instanceof CSSAnimation && BEATS.has(animation.animationName) && animation.startTime !== 0) animation.startTime = 0;
	}
}

if (typeof document !== 'undefined' && typeof Element !== 'undefined' && 'getAnimations' in Element.prototype) {
	document.addEventListener('animationstart', align, true);
}
