// From Kettu: src/renderer/src/features/session/markdown/markdown-table.tsx (adapted).
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Maximize2 } from '../../icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../../ui/dialog';
import { cellText, tableRows } from '../ai-markdown';
import { matchesWords, queryWords } from './answer-filter';

/** Measure the rendered first column, including formulas. A wide first column would cover the rest. */
function watchWidth(table: HTMLTableElement, scroller: HTMLElement) {
	const first = table.rows[0]?.cells[0];
	if (!first || table.rows[0]!.cells.length < 3) return;
	const measure = () => {
		const width = scroller.clientWidth;
		scroller.toggleAttribute('data-pin', scroller.scrollWidth > width && first.offsetWidth > 0 && first.offsetWidth <= width * 0.36);
	};
	const observer = new ResizeObserver(measure);
	observer.observe(first);
	observer.observe(scroller);
	measure();
	return () => observer.disconnect();
}

/** Keep the transcript's DOM, scroll position and copy source untouched, including the math rendering. */
function Expanded({ source }: { source: HTMLTableElement }) {
	const box = useRef<HTMLDivElement>(null);
	const [query, setQuery] = useState('');
	const { table, rows } = useMemo(() => {
		const table = source.cloneNode(true) as HTMLTableElement;
		const rows = tableRows(table).slice(1).map((row) => ({
			row: row as HTMLTableRowElement,
			words: Array.from(row.children, cellText).join(' ').toLowerCase(),
		}));
		return { table, rows };
	}, [source]);
	const visible = useMemo(() => {
		const terms = queryWords(query);
		return rows.map(({ words }) => matchesWords(words, terms));
	}, [query, rows]);
	useLayoutEffect(() => {
		const node = box.current!;
		node.replaceChildren(table);
		return watchWidth(table, node);
	}, [table]);
	useLayoutEffect(() => {
		rows.forEach(({ row }, index) => { row.hidden = !visible[index]; });
		box.current!.scrollTop = 0;
	}, [rows, visible]);
	const count = visible.filter(Boolean).length;
	return <>
		<div className="ai-expanded-filters">
			<input type="search" aria-label={t('筛选表格行')} placeholder={t('筛选表格行，空格分词')} value={query} onChange={e => setQuery(e.target.value)} />
			<span role="status">{t('{shown} / {total} 行', { shown: count, total: rows.length })}</span>
		</div>
		<div className="ai-message" data-host="">
			<div className="ai-table">
				<div ref={box} className="ai-table-scroll" />
				{!count && <p>{t('没有匹配的行')}</p>}
			</div>
		</div>
	</>;
}

export function TableExpand({ table, children }: { table(): HTMLTableElement | null | undefined; children: ReactNode }) {
	const [source, setSource] = useState<HTMLTableElement | null>(null);
	return (
		<Dialog open={Boolean(source)} onOpenChange={open => setSource(open ? table() ?? null : null)}>
			<DialogTrigger asChild>
				<button type="button" className="ai-table-expand" aria-label={t('展开表格')} title={t('展开表格')}><Maximize2 aria-hidden /></button>
			</DialogTrigger>
			<DialogContent className="ai-expanded-table" aria-describedby={undefined} onCloseAutoFocus={event => event.preventDefault()}>
				<div className="ai-expanded-header">
					<DialogTitle>{t('回答中的表格')}</DialogTitle>
					{children}
				</div>
				{source && <Expanded source={source} />}
			</DialogContent>
		</Dialog>
	);
}
