import { useLayoutEffect, useMemo, useRef } from 'react';

import { AlignJustify, AlignLeft, Check, Coins, List, ListCollapse, Minus, TextQuote, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cutAnswer, FOLD_LEVELS, render, ruleLadder, worthFolding, type FoldLevel } from '../answer-fold';
import { hashText, modelLadder } from '../answer-fold-model';
import { drawsLanguage } from '../../plugins';
import { levelHint, levelName, setFoldLevel, setOpened, useFoldLevel, useModelFold, useNoModel, useOpened } from './answer-fold-state';
import { openSettings } from '../../shell/dialogs/ask';
import { Markdown, useItems } from './item-base';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../../ui/dropdown-menu';

/**
 * 回答折叠 (after TextFold, Apache-2.0: THIRD_PARTY_NOTICES.md; its Claude Code mod's line under each reply, its Pi
 * extension's row of levels): an answer of the AI panel read at the level picked for all (answer-fold-state.ts), folded
 * by the rules on its own sentences (answer-fold.ts) or, once the cheap model has said it (answer-fold-model.ts), by
 * that; drawn as any answer is (Streamdown: formulas, code, tables as ever). Under it a line: the level, how many of its
 * words are shown, AI 概括 when the model wrote them, and 展开全文 (this answer only; again, back to the level). An
 * answer still being written is not folded (it would jump about), nor a short one, nor one the fold would barely
 * shorten (worthFolding). What is copied of it (its copy button) and put in the page is all of it, as written.
 */
export function FoldedAnswer({ id, text, shown, live }: { id: string; text: string; shown: string; live: boolean }) {
	const { conversation } = useItems();
	const level = useFoldLevel();
	const opened = useOpened(id);
	const folds = level > 1 && !live;
	const cut = useMemo(() => (folds ? cutAnswer(text, { picture: drawsLanguage }) : null), [folds, text]);
	const byRule = useMemo(() => (cut ? render(cut, ruleLadder(cut), level) : null), [cut, level]);
	const worth = Boolean(byRule && worthFolding(text, byRule.text));
	const model = useModelFold(conversation?.id, id, worth);
	const hash = useMemo(() => (model.fold ? hashText(text) : ''), [model.fold, text]);
	const folded = useMemo(() => (cut && model.fold && model.fold.hash === hash ? render(cut, modelLadder(cut, model.fold), level) : byRule), [cut, model.fold, hash, level, byRule]);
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
	const written = showFolded && folded.source === 'model' && level >= 3;
	return (
		<>
			<div ref={holder} className="ai-fold-body" data-fold={showFolded ? level : undefined}>
				<Markdown className="ai-message" text={drawn} blocks streaming={live} />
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
							{model.asking && <span className="ai-fold-wait">{t('正在概括…')}</span>}
							{!model.asking && model.why === 'failed' && <span title={t('概括没成，按原句折')}>{t('按原句折')}</span>}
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
 * The level all answers are read at, by the input's first row (its right end, the room kept there): an icon, and the
 * level's name once folded; its menu the five, each with what it shows and its key (⌥1–⌥5, in the panel).
 */
export function FoldMenu() {
	const level = useFoldLevel();
	const noModel = useNoModel();
	const label = t('回答折叠：{level}（⌥1–⌥5）', { level: levelName(level) });
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" className={`ai-fold-menu${level > 1 ? ' is-folded' : ''}`} title={label} aria-label={label}>
					<ListCollapse aria-hidden />
					{level > 1 && <span>{levelName(level)}</span>}
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="end" className="ai-menu ai-fold-levels">
				<DropdownMenuLabel className="ai-menu-label">{t('回答折叠')}</DropdownMenuLabel>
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
				{/* No cheap model to fold by (folded by the rules, the AI's own sentences): where one is set up. */}
				{noModel === 'no-model' && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem className="ai-menu-item ai-fold-model-hint" onSelect={() => openSettings('auto', 'cheap-model')}>
							<Coins aria-hidden />
							<span className="ai-fold-choice">
								<span className="ai-fold-choice-name">{t('现在按原句折')}</span>
								<span className="ai-fold-choice-hint">{t('设好便宜的模型，简述以下由它概括')}</span>
							</span>
						</DropdownMenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
