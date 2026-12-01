import { useCallback, useEffect, useRef, useState } from 'react';

import { Check, Copy } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';

/**
 * A copy button that says it copied by itself: its icon a check a moment (1.5 s), its name 已复制, no toast; as
 * opencode's copy-machine.ts and DeepSeek Harness's use-clipboard-copy.ts do (both MIT; THIRD_PARTY_NOTICES.md).
 */

/** How long the check stays. */
export const COPIED_FOR = 1500;

/** `copy` (a write that says whether it went) with its check: shown while `copied`, gone with the component. */
export function useCopied(copy: () => Promise<boolean>): { copied: boolean; onCopy(): void } {
	const [copied, setCopied] = useState(false);
	const pending = useRef(false);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
			if (timer.current !== null) clearTimeout(timer.current);
		};
	}, []);
	const onCopy = useCallback(() => {
		if (pending.current) return;
		pending.current = true;
		void copy().then((done) => {
			pending.current = false;
			if (!done || !alive.current) return;
			setCopied(true);
			if (timer.current !== null) clearTimeout(timer.current);
			timer.current = setTimeout(() => {
				timer.current = null;
				setCopied(false);
			}, COPIED_FOR);
		});
	}, [copy]);
	return { copied, onCopy };
}

/** The quiet copy action under something said (as Act): a check once it has copied. */
export function CopyAct({ label = t('复制'), copy }: { label?: string; copy: () => Promise<boolean> }) {
	const { copied, onCopy } = useCopied(copy);
	const said = copied ? t('已复制') : label;
	return (
		<button type="button" className={copied ? 'is-copied' : undefined} aria-label={said} title={said} onClick={onCopy}>
			{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
		</button>
	);
}

/**
 * The copy button beside a block of what a tool printed (or the command it ran): beside the block, not in it, so
 * selecting the block's text never takes the button's too (opencode's ConsoleCopy).
 */
export function BlockCopy({ label, copy }: { label: string; copy: () => Promise<boolean> }) {
	const { copied, onCopy } = useCopied(copy);
	const said = copied ? t('已复制') : label;
	return (
		<button
			type="button"
			className={`ai-block-copy${copied ? ' is-copied' : ''}`}
			aria-label={said}
			title={said}
			// The selection in the block kept as it is clicked.
			onMouseDown={(event) => event.preventDefault()}
			onClick={onCopy}
		>
			{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
		</button>
	);
}

/**
 * A code block's copy button in drawn Markdown (ai-markdown.ts's `.ai-copy`, not React's): its icon a check and its
 * name 已复制 a moment once copied, as the others; its words beside the icon (an answer's code's bar), 已复制 too.
 */
export function showCopied(button: HTMLElement): void {
	const label = button.getAttribute('aria-label') ?? '';
	const icon = button.innerHTML;
	if (button.classList.contains('is-copied')) return;
	const worded = button.querySelector('.ai-copy-words') !== null;
	button.classList.add('is-copied');
	button.setAttribute('aria-label', t('已复制'));
	button.title = t('已复制');
	button.innerHTML = worded ? `${CHECK_ICON}<span class="ai-copy-words">${t('已复制')}</span>` : CHECK_ICON;
	setTimeout(() => {
		button.classList.remove('is-copied');
		button.setAttribute('aria-label', label);
		button.title = label;
		button.innerHTML = icon;
	}, COPIED_FOR);
}

const CHECK_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

/** A copy button with its name beside its icon (问问's card): 已复制 and a check a moment once copied. */
export function NamedCopy({ copy }: { copy: () => Promise<boolean> }) {
	const { copied, onCopy } = useCopied(copy);
	return (
		<button type="button" className={copied ? 'is-copied' : undefined} onClick={onCopy}>
			{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
			{copied ? t('已复制') : t('复制')}
		</button>
	);
}
