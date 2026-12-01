import { useLayoutEffect, useMemo, useRef } from 'react';

import { AlignJustify, AlignLeft, Check, List, ListCollapse, Minus, Sparkles, TextQuote, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cutAnswer, FOLD_LEVELS, render, ruleLadder, worthFolding, type FoldLevel } from '../answer-fold';
import { hashText, modelLadder } from '../answer-fold-model';
import { drawsLanguage } from '../../plugins';
import { askModelFold, levelHint, levelName, setFoldLevel, setOpened, useFoldLevel, useModelFold, useNoModel, useOpened } from './answer-fold-state';
import { Markdown, useItems } from './item-base';
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '../../ui/dropdown-menu';

/**
 * 回答折叠 (after TextFold, Apache-2.0: THIRD_PARTY_NOTICES.md; its Claude Code mod's line under each reply, its Pi
 * extension's row of levels): an answer of the AI panel read at the level picked for all (answer-fold-state.ts), folded
 * by the rules on its own sentences (answer-fold.ts); asked (AI 折得更准, under it), or asked before (kept with the
 * conversation), by the cheap model (answer-fold-model.ts). Drawn as any answer is (Streamdown: formulas, code, tables as
 * ever). Under it a line: the level, how many of its words are shown, AI 概括 when the model wrote them (else AI 折得更准),
 * and 展开全文 (this answer only; again, back to the level). An answer still being written is not folded (it would jump
 * about), nor a short one, nor one the fold would barely shorten (worthFolding). What is copied of it (its copy button),
 * put in the page, and what a block's handle drags or copies, is as written, never the fold's.
 */
export function FoldedAnswer({ id, text, shown, live }: { id: string; text: string; shown: string; live: boolean }) {
	const { conversation } = useItems();
	const level = useFoldLevel();
	const opened = useOpened(id);
	const noModel = useNoModel();
	const folds = level > 1 && !live;
	const cut = useMemo(() => (folds ? cutAnswer(text, { picture: drawsLanguage }) : null), [folds, text]);
	const byRule = useMemo(() => (cut ? render(cut, ruleLadder(cut), level) : null), [cut, level]);
	const worth = Boolean(byRule && worthFolding(text, byRule.text));
	const model = useModelFold(conversation?.id, id, worth);
	const hash = useMemo(() => (model.fold ? hashText(text) : ''), [model.fold, text]);
	const byModel = Boolean(cut && model.fold && model.fold.hash === hash);
	const folded = useMemo(() => (cut && byModel ? render(cut, modelLadder(cut, model.fold!), level) : byRule), [cut, byModel, model.fold, level, byRule]);
	const showFolded = worth && !opened && folded !== null;
	const drawn = showFolded ? folded.text : shown;
	// A new level or opened whole: what is shown fades in (TextFold's words move; here at least no flash of a block).
	const holder = useRef<HTMLDivElement>(null);
	const before = useRef(drawn);
	useLayoutEffect(() => {
		if (before.current === drawn || live) {
			before.current = drawn;
			return;
		}
		before.current = drawn;
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		holder.current?.animate?.([{ opacity: 0.25, transform: 'translateY(2px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
	}, [drawn, live]);
	const written = showFolded && byModel && level >= 3;
	const better = noModel === 'no-model' ? t('设好便宜的模型，就能让 AI 折这条回答') : t('让便宜的模型折这条回答（只问一次，存在对话里）');
	return (
		<>
			<div ref={holder} className="ai-fold-body" data-fold={showFolded ? level : undefined}>
				<Markdown className="ai-message" text={drawn} blocks streaming={live} originals={showFolded ? folded.originals : undefined} />
			</div>
			{worth && folded && (
				<div className="ai-fold-line" data-fold-line={showFolded ? 'folded' : 'opened'}>
					{showFolded ? (
						<>
							<span className="ai-fold-level">{levelName(level)}</span>
							<span>{t('{shown} / {total} 字', { shown: folded.shown, total: folded.total })}</span>
							{written && (
								<span className="ai-fold-tag" title={t('由 {model} 概括，不是 AI 的原话', { model: folded.model ?? '' })}>
									{t('AI 概括')}
								</span>
							)}
							{model.asking && <span className="ai-fold-wait">{t('正在折…')}</span>}
							{!byModel && !model.asking && noModel !== 'off' && conversation && (
								<button type="button" className="ai-unfold ai-fold-better" title={model.why === 'failed' ? t('上次没折成：{error}', { error: model.error ?? '' }) : better} onClick={() => askModelFold(conversation.id, id)}>
									<Sparkles aria-hidden />
									{model.why === 'failed' ? t('再让 AI 折') : t('AI 折得更准')}
								</button>
							)}
							<button type="button" className="ai-unfold" onClick={() => setOpened(id, true)}>
								{t('展开全文')}
							</button>
						</>
					) : (
						<>
							<span className="ai-fold-level">{t('全文')}</span>
							<span>{t('{total} 字', { total: folded.total })}</span>
							<button type="button" className="ai-unfold" onClick={() => setOpened(id, false)}>
								{t('收回到{level}', { level: levelName(level) })}
							</button>
						</>
					)}
				</div>
			)}
		</>
	);
}

const ICONS: Record<FoldLevel, LucideIcon> = { 1: AlignJustify, 2: TextQuote, 3: AlignLeft, 4: List, 5: Minus };

/**
 * 回答折叠 in the panel's ⋯ menu: the level all answers are read at, the five (the one read at ticked), each with what it
 * shows and its key (⌥1–⌥5, in the panel).
 */
export function FoldMenu() {
	const level = useFoldLevel();
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger className="ai-fold-menu" title={t('回答折叠：{level}（⌥1–⌥5）', { level: levelName(level) })}>
				<ListCollapse aria-hidden />
				{t('回答折叠')}
				<span className={`ai-fold-menu-now${level > 1 ? ' is-folded' : ''}`}>{levelName(level)}</span>
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="ai-menu ai-fold-levels">
				{FOLD_LEVELS.map((n) => {
					const Icon = ICONS[n];
					return (
						<DropdownMenuItem key={n} className="ai-menu-item" data-level={n} onSelect={() => setFoldLevel(n)}>
							<Icon aria-hidden />
							<span className="ai-fold-choice">
								<span className="ai-fold-choice-name">{levelName(n)}</span>
								<span className="ai-fold-choice-hint">{levelHint(n)}</span>
							</span>
							{n === level ? <Check aria-hidden className="ai-fold-current" /> : <span className="ai-menu-hint">{`⌥${n}`}</span>}
						</DropdownMenuItem>
					);
				})}
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}
