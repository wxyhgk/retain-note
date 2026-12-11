import { useEffect, useRef, useState } from 'react';
// TEMP (2026-12-11): the running backend's Vite pre-bundle scan predates lottie-web, so the bare
// specifier does not resolve until the backend restarts and rescans; import the player's file directly
// until then, then restore `from 'lottie-web'`.
import lottie from '../../../../node_modules/lottie-web/build/player/lottie.js';

import { t } from '@blog/i18n/index.mjs';
import laptopUrl from './assets/clawd-laptop.json?url';
import snoozeUrl from './assets/clawd-snooze.json?url';
import stretchingUrl from './assets/clawd-stretching.json?url';

/**
 * The welcome's little companion: Claude's Clawd animations (the author asked for the real ones, from
 * their local Claude Desktop asset collection: assets/clawd-*.json, typing at its laptop, asleep with
 * Zs, stretching) played with lottie-web at the chosen AI's logo's side. Left alone a minute it falls
 * asleep; pressed, it stretches for a moment, as Claude Code's start-card mascot does.
 */
type MascotState = 'typing' | 'sleep' | 'stretch';

const SOURCES: Record<MascotState, string> = { typing: laptopUrl, sleep: snoozeUrl, stretch: stretchingUrl };
const IDLE_MS = 60_000;

export function Mascot() {
	const [state, setState] = useState<MascotState>('typing');
	const stage = useRef<HTMLSpanElement>(null);
	const idleTimer = useRef(0);
	const stretchTimer = useRef(0);

	useEffect(() => {
		const host = stage.current;
		if (!host) return;
		// Under reduced motion the animation is left on its first frame, still.
		const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const animation = lottie.loadAnimation({
			container: host,
			renderer: 'svg',
			loop: state !== 'stretch',
			autoplay: !still,
			path: SOURCES[state],
		});
		// Clawd sits small in the middle of its 2750x1850 canvas: once the renderer has built its SVG
		// (it resets the viewBox when the data arrives), crop the view to Clawd's box across the three
		// animations so he fills the stage instead of floating tiny in empty canvas.
		const crop = () => host.querySelector('svg')?.setAttribute('viewBox', '596 701 1840 1149');
		animation.addEventListener('DOMLoaded', crop);
		crop();
		if (still) animation.goToAndStop(0, true);
		return () => {
			animation.removeEventListener('DOMLoaded', crop);
			animation.destroy();
		};
	}, [state]);

	useEffect(() => {
		const wake = () => {
			window.clearTimeout(idleTimer.current);
			setState((now) => (now === 'sleep' ? 'typing' : now));
			idleTimer.current = window.setTimeout(() => setState('sleep'), IDLE_MS);
		};
		wake();
		window.addEventListener('pointerdown', wake, { capture: true });
		window.addEventListener('keydown', wake, { capture: true });
		return () => {
			window.clearTimeout(idleTimer.current);
			window.removeEventListener('pointerdown', wake, { capture: true });
			window.removeEventListener('keydown', wake, { capture: true });
		};
	}, []);

	const stretch = () => {
		setState('stretch');
		window.clearTimeout(stretchTimer.current);
		window.clearTimeout(idleTimer.current);
		stretchTimer.current = window.setTimeout(() => {
			setState('typing');
			idleTimer.current = window.setTimeout(() => setState('sleep'), IDLE_MS);
		}, 1200);
	};

	return (
		<button type="button" className="ai-mascot" data-state={state} onPointerDown={stretch} onClick={stretch} aria-label={t('摸摸它')} title={t('摸摸它')}>
			<span ref={stage} className="ai-mascot-stage" aria-hidden="true" />
		</button>
	);
}
