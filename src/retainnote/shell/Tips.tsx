import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** How long the pointer rests on a button before it is named (as ui/tooltip.tsx's); at once right after another's. */
const REST = 150;
const JUST = 400;
/** Between a button and its words, and between them and the window's edge (px). */
const GAP = 6;
const EDGE = 8;

type Shown = { of: HTMLElement; text: string; keys: string; more: string };

/**
 * What a button that is only an icon does, and its key, said beside it: the same bubble as ui/tooltip.tsx's, one for
 * all of them. A button asks for it with `data-tip` (and `data-tip-keys`, `data-tip-more`: a line under it), so a list of a thousand rows has none of its
 * own. Under the button, over it where there is no room. Fingers get none; a press, a key or a scroll takes it away.
 */
export function Tips() {
	const [shown, setShown] = useState<Shown | null>(null);
	const bubble = useRef<HTMLDivElement>(null);

	useEffect(() => {
		let timer = 0;
		let on: HTMLElement | null = null;
		let left = 0;
		const away = () => {
			window.clearTimeout(timer);
			if (!on) return;
			on = null;
			setShown((was) => {
				if (was) left = performance.now();
				return null;
			});
		};
		const rest = (of: HTMLElement | null) => {
			if (of === on) return;
			away();
			if (!of) return;
			on = of;
			timer = window.setTimeout(() => {
				if (of.isConnected && of.dataset.tip) setShown({ of, text: of.dataset.tip, keys: of.dataset.tipKeys ?? '', more: of.dataset.tipMore ?? '' });
			}, performance.now() - left < JUST ? 0 : REST);
		};
		const tipped = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null);
		const over = (event: PointerEvent) => event.pointerType !== 'touch' && rest(tipped(event.target));
		const focused = (event: FocusEvent) => event.target instanceof Element && event.target.matches(':focus-visible') && rest(tipped(event.target));
		// Not back at once on the button pressed: once the pointer has left it.
		const gone = () => {
			window.clearTimeout(timer);
			setShown(null);
		};
		document.addEventListener('pointerover', over);
		document.documentElement.addEventListener('pointerleave', away);
		document.addEventListener('focusin', focused);
		document.addEventListener('focusout', away);
		const ending = ['pointerdown', 'keydown', 'scroll', 'dragstart'] as const;
		for (const name of ending) document.addEventListener(name, gone, true);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener('pointerover', over);
			document.documentElement.removeEventListener('pointerleave', away);
			document.removeEventListener('focusin', focused);
			document.removeEventListener('focusout', away);
			for (const name of ending) document.removeEventListener(name, gone, true);
		};
	}, []);

	useLayoutEffect(() => {
		const words = bubble.current;
		if (!shown || !words) return;
		const box = shown.of.getBoundingClientRect();
		const { offsetWidth: width, offsetHeight: height } = words;
		const under = box.bottom + GAP + height <= window.innerHeight - EDGE;
		words.style.left = `${Math.round(Math.max(EDGE, Math.min(window.innerWidth - EDGE - width, box.left + box.width / 2 - width / 2)))}px`;
		words.style.top = `${Math.round(under ? box.bottom + GAP : box.top - GAP - height)}px`;
	}, [shown]);

	if (!shown) return null;
	return (
		// Seen only: the button has its name already.
		<div
			ref={bubble}
			aria-hidden
			data-slot="tip"
			className="pointer-events-none fixed top-0 left-0 z-[70] w-fit max-w-[300px] rounded-sm bg-foreground px-2 py-1 text-(length:--retainnote-fs-caption) leading-[18px] font-medium whitespace-pre-line text-background dark:bg-popover dark:text-foreground dark:shadow-(--retainnote-shadow-pop)"
		>
			{shown.text}
			{shown.keys && <span className="ml-1.5 opacity-60">{shown.keys}</span>}
			{shown.more && <span className="block font-normal opacity-60">{shown.more}</span>}
		</div>
	);
}
