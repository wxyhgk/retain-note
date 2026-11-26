import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { AnchoredCard } from '../../ui/anchored-card';
import { renderAiMarkdown } from '../ai-markdown';
import { linesCited, type LinesFound } from '../cited-lines';
import { linesLabel } from '@blog/document/note-citations.ts';

/**
 * The citations of the notes' lines in what the AI says (`[data-cite]` chips, ai-markdown.ts), wherever they are drawn
 * (the panel, AI 问答, a 问问 beside it): with the pointer resting on one, a card of the lines (the article's title, the
 * heading they are under, the lines drawn); clicked, or Enter on it, the article opened at them.
 *
 * After ArcMD's (MIT, Copyright (c) 2026 ArcMD contributors) `internal/app/qacitations.go`: a chip a source, its card
 * opened after a moment and kept while the pointer goes to it; the chip's look after Kokonut UI's ai-citations (MIT).
 */

const SHOW_AFTER = 180;
const HIDE_AFTER = 150;

type Cited = { slug: string; from: number; to: number };
type Shown = { cited: Cited; chip: HTMLElement; found: LinesFound | null | 'reading' | 'failed' };

const citedOf = (chip: HTMLElement): Cited => ({ slug: chip.dataset.cite!, from: Number(chip.dataset.from), to: Number(chip.dataset.to) });

/** The lines drawn as the panel draws Markdown (formulas and all). */
function Lines({ markdown }: { markdown: string }) {
	const node = useRef<HTMLDivElement>(null);
	// Drawn before the card is placed (its height known).
	useLayoutEffect(() => {
		const lines = node.current!;
		lines.replaceChildren(renderAiMarkdown(markdown));
		// Longer than it shows: faded at its foot.
		lines.classList.toggle('is-cut', lines.scrollHeight > lines.clientHeight + 1);
	}, [markdown]);
	return <div ref={node} className="cite-peek-lines" data-host />;
}

export function CitePeek({ open }: { open(slug: string, from: number, to: number): void }) {
	const [shown, setShown] = useState<Shown | null>(null);
	const last = useRef<Shown | null>(null);
	const timer = useRef(0);
	const card = useRef<HTMLDivElement>(null);
	const pointed = useRef<HTMLElement | null>(null);
	const later = (then: () => void, wait: number) => {
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(then, wait);
	};

	useEffect(() => {
		const chipOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('a.ai-cite[data-cite]') : null);
		const go = (chip: HTMLElement) => {
			window.clearTimeout(timer.current);
			pointed.current = null;
			setShown(null);
			const { slug, from, to } = citedOf(chip);
			open(slug, from, to);
		};
		const click = (event: MouseEvent) => {
			const chip = chipOf(event.target);
			if (!chip) return;
			event.preventDefault();
			event.stopPropagation();
			go(chip);
		};
		const key = (event: KeyboardEvent) => {
			const chip = chipOf(event.target);
			if (event.key !== 'Enter' || !chip) return;
			event.preventDefault();
			go(chip);
		};
		const show = (chip: HTMLElement) => {
			const cited = citedOf(chip);
			pointed.current = chip;
			later(() => {
				if (pointed.current !== chip || !chip.isConnected) return;
				setShown({ cited, chip, found: 'reading' });
				linesCited(cited.slug, cited.from, cited.to).then(
					(found) => setShown((now) => (now?.cited === cited ? { ...now, found } : now)),
					() => setShown((now) => (now?.cited === cited ? { ...now, found: 'failed' } : now)),
				);
			}, SHOW_AFTER);
		};
		const over = (event: PointerEvent) => {
			const chip = chipOf(event.target);
			if (chip && chip !== pointed.current) show(chip);
		};
		const focus = (event: FocusEvent) => {
			const chip = chipOf(event.target);
			if (chip) show(chip);
		};
		const out = (event: Event & { relatedTarget: EventTarget | null }) => {
			const chip = chipOf(event.target);
			if (!chip || chip === chipOf(event.relatedTarget)) return;
			if (event.relatedTarget instanceof Node && card.current?.contains(event.relatedTarget)) return;
			pointed.current = null;
			later(() => setShown(null), HIDE_AFTER);
		};
		const gone = () => {
			window.clearTimeout(timer.current);
			pointed.current = null;
			setShown(null);
		};
		// Scrolled (the conversation scrolls itself as what is drawn settles): the card goes with its chip (AnchoredCard);
		// gone once the chip is out of sight, or gone from the page.
		const away = () => {
			const chip = pointed.current;
			if (!chip?.isConnected) return gone();
			const anchor = chip.getBoundingClientRect();
			if (anchor.bottom < 0 || anchor.top > window.innerHeight) return gone();
		};
		// Clicked in the capture phase: before what is around it (a block's click, the page links' own).
		document.addEventListener('click', click, true);
		document.addEventListener('keydown', key, true);
		document.addEventListener('pointerover', over);
		document.addEventListener('pointerout', out);
		document.addEventListener('focusin', focus);
		document.addEventListener('focusout', out);
		document.addEventListener('scroll', away, true);
		return () => {
			window.clearTimeout(timer.current);
			document.removeEventListener('click', click, true);
			document.removeEventListener('keydown', key, true);
			document.removeEventListener('pointerover', over);
			document.removeEventListener('pointerout', out);
			document.removeEventListener('focusin', focus);
			document.removeEventListener('focusout', out);
			document.removeEventListener('scroll', away, true);
		};
	}, []);

	// The last one shown kept, drawn as its card goes (AnchoredCard's motion).
	if (shown) last.current = shown;
	if (!last.current) return null;
	const { cited, found } = last.current;
	const lines = typeof found === 'object' ? found?.lines : null;
	const title = typeof found === 'object' && found ? found.title : cited.slug;
	// Under the chip, or over it when there is no room below; kept within the window (AnchoredCard).
	return (
		<AnchoredCard
			anchor={shown?.chip ?? null}
			onClose={() => setShown(null)}
			ref={card}
			className="cite-peek"
			role="link"
			tabIndex={-1}
			aria-label={t('打开《{title}》，到第 {lines} 行', { title, lines: linesLabel(cited.from, cited.to).slice(1) })}
			onPointerEnter={() => window.clearTimeout(timer.current)}
			onPointerLeave={() => later(() => setShown(null), HIDE_AFTER)}
			onClick={() => {
				setShown(null);
				open(cited.slug, cited.from, cited.to);
			}}
		>
			<div className="cite-peek-head">
				<span className="cite-peek-title">{title}</span>
				{lines?.section && <span className="cite-peek-section">§ {lines.section}</span>}
			</div>
			{found === 'reading' && <div className="cite-peek-note">{t('正在读…')}</div>}
			{found === 'failed' && <div className="cite-peek-note">{t('读不到这几行')}</div>}
			{typeof found === 'object' && !lines && <div className="cite-peek-note">{found ? t('这篇只有 {total} 行', { total: found.total }) : t('没有这篇笔记')}</div>}
			{lines && <Lines markdown={lines.shown} />}
			<div className="cite-peek-foot">
				{linesLabel(cited.from, lines?.to ?? cited.to)} · {t('点击跳到这里')}
			</div>
		</AnchoredCard>
	);
}
