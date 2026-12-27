import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { uiLayer } from '@retainnote/lib/utils';
import { useCopied } from './copy-button';
import { copyAs, formulaCopy } from './selection-copy';

/** The formulas of the answers (a block's, or one in a line). */
const FORMULAS = '.ai-message .ai-math, .ai-message .ai-math-display';
/** How long the button stays once the pointer has left the formula (to be reached). */
const LINGER = 300;

type Shown = { tex: string; display: boolean; top: number; left: number };

/**
 * A formula of an answer pointed at: a copy button over it (a block's at its top right, one in a line's above its end).
 * Clicked, its TeX is copied: `$…$` or `$$…$$` as text, MathML as HTML (pasted into Word an equation it can edit,
 * pasted back into an article a formula: formula-copy.ts's HTML), and the RetainNote's own kind; the button a check and
 * 已复制 a moment, no toast (copy-button.tsx).
 */
export function FormulaCopy({ root }: { root: RefObject<HTMLElement | null> }) {
	const [shown, setShown] = useState<Shown | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const stay = () => {
		if (timer.current !== null) clearTimeout(timer.current);
		timer.current = null;
	};
	const leave = () => {
		stay();
		timer.current = setTimeout(() => setShown(null), LINGER);
	};
	useEffect(() => {
		const node = root.current;
		if (!node) return;
		const over = (event: PointerEvent) => {
			const formula = (event.target as Element | null)?.closest?.<HTMLElement>(FORMULAS);
			if (!formula || !node.contains(formula)) return;
			stay();
			const display = formula.classList.contains('ai-math-display');
			const rect = formula.getBoundingClientRect();
			setShown({ tex: formula.dataset.tex ?? '', display, top: display ? rect.top + 2 : rect.top - 26, left: display ? rect.right - 26 : rect.right - 12 });
		};
		const out = (event: PointerEvent) => {
			if ((event.target as Element | null)?.closest?.(FORMULAS)) leave();
		};
		// Scrolled, it is somewhere else: gone (it comes back on the formula pointed at).
		const scrolled = () => setShown(null);
		node.addEventListener('pointerover', over);
		node.addEventListener('pointerout', out);
		window.addEventListener('scroll', scrolled, true);
		return () => {
			node.removeEventListener('pointerover', over);
			node.removeEventListener('pointerout', out);
			window.removeEventListener('scroll', scrolled, true);
			stay();
		};
	}, [root]);
	if (!shown) return null;
	return createPortal(<FormulaButton key={`${shown.display}:${shown.tex}`} shown={shown} stay={stay} leave={leave} />, uiLayer() ?? document.body);
}

function FormulaButton({ shown, stay, leave }: { shown: Shown; stay(): void; leave(): void }) {
	const { copied, onCopy } = useCopied(async () => {
		const { text, html } = formulaCopy(shown.tex, shown.display);
		return copyAs(text, html);
	});
	const said = copied ? t('已复制') : shown.display ? t('复制公式') : t('复制行内公式');
	return (
		<button
			type="button"
			className={`ai-math-copy${copied ? ' is-copied' : ''}`}
			style={{ top: shown.top, left: shown.left }}
			aria-label={said}
			title={said}
			// The selection on the page kept as it is clicked.
			onMouseDown={(event) => event.preventDefault()}
			onPointerEnter={stay}
			onPointerLeave={leave}
			onClick={onCopy}
		>
			{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
		</button>
	);
}
