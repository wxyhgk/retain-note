import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronUp, ChevronsRight, Expand, FileText, PanelRight, RectangleVertical, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { drawAiMarkdownNear } from '../../ai/ai-markdown';
import { TYPE_ICONS } from './database-parts';
import { Cell } from './DatabaseTable';
import type { Row } from '@blog/database/config.ts';
import type { Database } from './DatabaseView';
import { motion } from 'motion/react';
import { SPRING } from '../../ui/motion';

/**
 * A row opened beside the table (as Notion's side peek), the table still there: its title, typed in place; each of
 * the database's columns and its value, changed as in the table; its text as the page shows it. ↑↓ the rows before and
 * after it, ⤢ its whole page (where its text is written), × or Esc closed.
 */
export function DatabasePeek({ database, rows, slug }: { database: Database; rows: Row[]; slug: string }) {
	const { config, host } = database;
	const row = rows.find((each) => each.slug === slug) ?? database.rows?.find((each) => each.slug === slug) ?? null;
	const at = rows.findIndex((each) => each.slug === slug);
	const columns = config.columns.filter((column) => !column.hidden);
	const [body, setBody] = useState<string | null>(null);
	const [title, setTitle] = useState(row?.title ?? '');
	const [mode, setMode] = useState<'side' | 'center'>('side');
	const [viewMenuOpen, setViewMenuOpen] = useState(false);
	const text = useRef<HTMLDivElement>(null);

	useEffect(() => setTitle(row?.title ?? ''), [slug, row?.title]);
	// Its text written here (an editor of its page, host.writeRow): put in, and saved and taken out as it closes or goes
	// to another row. Without one, read as the page shows it.
	const writing = useRef<HTMLDivElement>(null);
	const writes = Boolean(host.writeRow);
	useEffect(() => {
		const into = writing.current;
		if (!into || !host.writeRow) return;
		host.writeRow.show(into, slug).catch((error: unknown) => host.toast(error instanceof Error ? error.message : String(error), true));
		return () => void host.writeRow?.leave();
	}, [slug, writes]);
	useEffect(() => {
		if (writes) return;
		let current = true;
		setBody(null);
		host.rowBody(slug).then(
			(markdown) => current && setBody(markdown),
			() => current && setBody(''),
		);
		return () => {
			current = false;
		};
	}, [slug]);
	// Its text drawn as the page shows it, its formulas as they come near (a paper's worth laid out at once held WebKit
	// for seconds), its pictures from its own folder; a very long one, its beginning (the rest in its page).
	const cut = useMemo(() => (body === null ? null : beginning(body)), [body]);
	useEffect(() => {
		const into = text.current;
		if (!into || cut === null) return;
		into.replaceChildren();
		drawAiMarkdownNear(cut.text, into, { picture: (src) => (/^(?:[a-z][\w+.-]*:|\/)/iu.test(src) ? src : host.fileUrl(slug, src)) });
	}, [cut?.text, slug]);
	// Esc (not taken by what is typed in it, a picker): closed.
	useEffect(() => {
		const away = (event: KeyboardEvent) => event.key === 'Escape' && !event.defaultPrevented && database.closePeek();
		document.addEventListener('keydown', away);
		return () => document.removeEventListener('keydown', away);
	}, []);

	if (!row) return null;
	const go = (step: number) => {
		const next = rows[at + step];
		if (next) database.openRow(next.slug);
	};
	const commitTitle = () => title.trim() !== row.title && void database.setTitle(row, title.trim());
	const openPage = async () => {
		await host.writeRow?.leave();
		database.closePeek();
		host.open(slug);
	};
	const openNewTab = () => {
		const tab = window.open('about:blank', '_blank');
		if (!tab) return;
		void (host.writeRow?.leave() ?? Promise.resolve()).then(() => {
			database.closePeek();
			tab.location.href = `/retainnote?article=${encodeURIComponent(slug)}`;
		}, (error: unknown) => {
			tab.close();
			host.toast(error instanceof Error ? error.message : String(error), true);
		});
	};
	// ⌥K/⌥J between the rows, ⌘↩ the whole page (as Notion's peek).
	useEffect(() => {
		const keys = (event: KeyboardEvent) => {
			if (event.altKey && !event.metaKey && !event.ctrlKey) {
				const key = event.key.toLowerCase();
				if (key === 'k') {
					event.preventDefault();
					go(-1);
				} else if (key === 'j') {
					event.preventDefault();
					go(1);
				}
				return;
			}
			if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
				event.preventDefault();
				void openPage();
			}
		};
		document.addEventListener('keydown', keys);
		return () => document.removeEventListener('keydown', keys);
	});
	return createPortal(
		<>
			{mode === 'center' && <button type="button" className="db-peek-backdrop" aria-label={t('关闭')} onClick={() => database.closePeek()} />}
			{/* Sliding in from the right as it opens (motion: ui/motion-tokens.ts). */}
			<motion.div className={cn('db db-peek', mode === 'center' && 'is-centered')} data-ui="" role="dialog" aria-label={row.title || t('无标题')} data-database-peek={slug} data-peek-mode={mode} initial={{ x: 24, opacity: 0 }} animate={{ x: 0, opacity: 1, transition: SPRING }}>
			<div className={cn('db-peek-bar', viewMenuOpen && 'is-menu-open')}>
				{/* As Notion's side peek: » closes the side peek, the diagonal opens the full page; the mode switch
				    and ^v are only seen while the pointer is in the bar (or the menu is open). */}
				<button type="button" className="db-icon-button" aria-label={t('关闭 (Esc)')} title={t('关闭 (Esc)')} onClick={() => database.closePeek()} data-database-peek-close>
					{mode === 'side' ? <ChevronsRight aria-hidden /> : <X aria-hidden />}
				</button>
				<button
					type="button"
					className="db-icon-button"
					aria-label={t('整页打开 (⌘↩)')}
					title={t('整页打开 (⌘↩)')}
					onClick={() => void openPage()}
					data-database-peek-page
				>
					<Expand aria-hidden />
				</button>
				<span className="peek-hover-group">
					<span className="db-peek-sep" aria-hidden />
					<button type="button" className="db-icon-button" aria-label={t('打开方式')} title={t('打开方式')} aria-expanded={viewMenuOpen} onClick={() => setViewMenuOpen((open) => !open)} data-database-peek-view-trigger>
						{mode === 'side' ? <PanelRight aria-hidden /> : <RectangleVertical aria-hidden />}
					</button>
				</span>
				<span className="db-grow" />
				<span className="peek-hover-group">
					<span className="db-peek-sep" aria-hidden />
					<button type="button" className="db-icon-button" aria-label={t('上一行 (⌥K)')} title={t('上一行 (⌥K)')} disabled={at <= 0} onClick={() => go(-1)} data-database-peek-prev>
						<ChevronUp aria-hidden />
					</button>
					<button type="button" className="db-icon-button" aria-label={t('下一行 (⌥J)')} title={t('下一行 (⌥J)')} disabled={at < 0 || at >= rows.length - 1} onClick={() => go(1)} data-database-peek-next>
						<ChevronDown aria-hidden />
					</button>
				</span>
			</div>
			{viewMenuOpen && (
				<div className="db-peek-view-menu" role="menu" aria-label={t('打开方式')}>
					<div className="db-peek-view-label">{t('打开方式')}</div>
					{(['side', 'center'] as const).map((choice) => (
						<button key={choice} type="button" role="menuitemradio" aria-checked={mode === choice} data-database-peek-mode={choice} onClick={() => { setMode(choice); setViewMenuOpen(false); }}>
							{choice === 'side' ? t('侧边预览') : t('居中预览')}
							{mode === choice && <Check aria-hidden />}
						</button>
					))}
					<button type="button" role="menuitem" data-database-peek-full-page onClick={() => void openPage()}>{t('整页')}</button>
					<button type="button" role="menuitem" data-database-peek-new-tab onClick={() => void openNewTab()}>{t('新标签')}</button>
					<div className="db-peek-view-separator" />
					<div className="db-peek-view-label">{t('编辑默认打开方式')}</div>
					{(['peek', 'page'] as const).map((choice) => (
						<button key={choice} type="button" role="menuitemradio" aria-checked={database.config.openAs === choice} data-database-peek-default={choice} onClick={() => { database.change({ ...database.config, openAs: choice }); setViewMenuOpen(false); }}>
							{choice === 'peek' ? t('侧边预览') : t('整页')}
							{database.config.openAs === choice && <Check aria-hidden />}
						</button>
					))}
				</div>
			)}
			<div className="db-peek-scroll">
				<div className="db-peek-icon" aria-hidden>
					{row.icon || <FileText />}
				</div>
				<input
					className="db-peek-title"
					value={title}
					placeholder={t('无标题')}
					data-database-peek-title
					onChange={(event) => setTitle(event.target.value)}
					onBlur={commitTitle}
					onKeyDown={(event) => {
						if (event.nativeEvent.isComposing) return;
						if (event.key === 'Enter') event.currentTarget.blur();
						else if (event.key === 'Escape') {
							event.preventDefault();
							setTitle(row.title);
							event.currentTarget.blur();
						}
					}}
				/>
				<div className="db-peek-props">
					{columns.map((column) => {
						const Icon = TYPE_ICONS[column.type];
						return (
							<div key={column.name} className="db-peek-prop" data-column={column.name}>
								<span className="db-peek-name">
									<Icon aria-hidden />
									{column.name}
								</span>
								<div className={cn('db-peek-value', isEmptyValue(row.props[column.name], column.type) && 'is-empty')}>
									<Cell row={row} column={column} database={database} />
								</div>
							</div>
						);
					})}
				</div>
				{writes ? (
					<div ref={writing} className="db-peek-writing" data-database-peek-editor />
				) : (
					<>
						<div className="db-peek-text-head">
							<span>{t('正文')}</span>
							<button
								type="button"
								className="db-peek-edit"
								onClick={() => {
									database.closePeek();
									host.open(slug);
								}}
							>
								{t('在整页里写')}
							</button>
						</div>
						{body === null ? <p className="db-note">{t('正在读…')}</p> : body.trim() ? <div ref={text} className="db-peek-text ai-markdown" data-database-peek-text /> : <p className="db-note">{t('还没有正文')}</p>}
						{cut?.more && (
							<button
								type="button"
								className="db-peek-edit db-peek-more"
								data-database-peek-more
								onClick={() => {
									database.closePeek();
									host.open(slug);
								}}
							>
								{t('后面还有，整页打开看全文')}
							</button>
						)}
					</>
				)}
			</div>
			</motion.div>
		</>,
		document.body,
	);
}

/** How much of a row's text is shown beside its table: a book's worth (an OCR'd one) is read in its page. */
const PEEK_TEXT = 60_000;

/** A very long text's beginning, cut where a paragraph ends (not inside a code block or a formula), and whether more follows. */
function beginning(body: string): { text: string; more: boolean } {
	if (body.length <= PEEK_TEXT) return { text: body, more: false };
	let end = body.lastIndexOf('\n\n', PEEK_TEXT);
	// Inside a fence (```, $$: an odd number of them before): cut before the one it is in.
	while (end > 0) {
		const before = body.slice(0, end);
		const fences = (before.match(/^\s{0,3}(?:```|~~~)/gmu) ?? []).length;
		const formulas = (before.match(/^\s*\$\$\s*$/gmu) ?? []).length;
		if (fences % 2 === 0 && formulas % 2 === 0) break;
		end = body.lastIndexOf('\n\n', end - 1);
	}
	return { text: end > 0 ? body.slice(0, end) : body.slice(0, PEEK_TEXT), more: true };
}

/** No value given (a box not ticked is one: 未勾选): 空 shown where to press to give one. */
function isEmptyValue(value: unknown, type: string): boolean {
	if (type === 'checkbox') return false;
	return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}
