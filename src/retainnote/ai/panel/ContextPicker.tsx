import { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, FileText, TextSelect, X, Check, CodeXml, Eye, Search } from '../../icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { getArticle } from '../../api/articles';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { Button } from '../../ui/button';
import { cellsOf } from '@blog/database/clipboard.ts';
import { clip, excerptSnapshot, SNAPSHOT_MARKERS } from './context-snapshot';
import type { PageInfo, PanelActions } from './panel-state';
import type { ArticleRef, CurrentEditorContext } from './panel-types';

type Props = {
	pages: PageInfo[];
	current: CurrentEditorContext;
	actions: PanelActions;
};

/** An explicit one-turn copy of the chosen text. The pinned pages beside it are
 * file references, not a promise to send their whole contents on every turn. */
export function ContextPicker({ current, pages, actions }: Props) {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button type="button" className="ai-chip ai-reference-toggle" aria-label={t('引用内容')} title={t('仅本次引用选区或笔记正文')}>
					<BookOpen aria-hidden /><span>{t('引用内容')}</span>
				</button>
			</PopoverTrigger>
			<PopoverContent className="ai-excerpt-list" side="top" align="start" collisionPadding={12} aria-label={t('选择本次引用')}>
				{open && <PickerBody current={current} pages={pages} actions={actions} add={text => {
					actions.paste(text);
					setOpen(false);
				}} />}
			</PopoverContent>
		</Popover>
	);
}

function PickerBody({ current, pages, actions, add }: Props & { add(text: string): void }) {
	const [query, setQuery] = useState('');
	const [chosen, setChosen] = useState<ArticleRef | null>(null);
	const [snapshot, setSnapshot] = useState('');
	const [error, setError] = useState('');
	const { article, selection, selectionLines } = current;
	useEffect(() => {
		if (!chosen) return;
		const page = chosen;
		let valid = true;
		void (async () => {
			try {
				if (actions.currentArticle()?.slug === page.slug && !(await actions.flushArticle())) throw new Error(t('请先保存页面的修改'));
				if (!valid) return;
				const loaded = await getArticle(page.slug);
				if (!valid) return;
				const body = parseRetainNoteDocument(loaded.source).body.raw;
				if (!body.trim()) throw new Error(t('这篇笔记还没有正文'));
				setSnapshot(excerptSnapshot(page, body));
			} catch (e) {
				if (valid) setError(e instanceof Error ? e.message : t('没能读取页面，请重试'));
			}
		})();
		return () => { valid = false; };
	}, [actions, chosen]);
	if (chosen || snapshot) return <>
		{snapshot ? <ExcerptPreview text={snapshot} /> : <p role="status">{error || t('正在读…')}</p>}
		<footer className="ai-excerpt-actions">
			<Button type="button" variant="ghost" size="sm" onClick={() => { setChosen(null); setSnapshot(''); setError(''); }}>
				<ChevronLeft aria-hidden />{t('重新选择')}
			</Button>
			<Button type="button" size="sm" disabled={!snapshot} onClick={() => add(snapshot)}><Check aria-hidden />{t('仅附在下一条提问')}</Button>
		</footer>
	</>;
	const needle = query.trim().toLocaleLowerCase();
	const matches = (page: ArticleRef) => (page.title + ' ' + page.slug).toLocaleLowerCase().includes(needle);
	const listed: ArticleRef[] = pages.filter(p => p.slug !== article?.slug && matches(p)).slice(0, 40);
	if (article && matches(article)) listed.unshift(article);
	return <>
		<label className="ai-excerpt-search"><Search aria-hidden size={15} /><input type="search" aria-label={t('查找要引用的页面')} placeholder={t('查找要引用的页面')} value={query} onChange={e => setQuery(e.target.value)} /></label>
		<div className="ai-excerpt-pages">
			{article && selection && !needle && <button type="button" onClick={() => setSnapshot(excerptSnapshot(article, selection, selectionLines))}>
				<TextSelect aria-hidden size={15} /><span>{t('仅引用选区')}<small>{clip(selection, 56)}</small></span>
			</button>}
			{listed.map(page => <button key={page.slug} type="button" onClick={() => setChosen(page)}>
				<FileText aria-hidden size={15} /><span>{page.title || page.slug}<small>{page.slug === article?.slug ? t('当前页 · {slug}', { slug: page.slug }) : page.slug}</small></span>
			</button>)}
			{!listed.length && <p>{t('没有匹配的页面')}</p>}
		</div>
		<small>{t('选好后可预览本次发送的内容。数据库请在视图工具栏点击「问 AI」。')}</small>
	</>;
}

/** Format just the lines needed for a quick read. Keep code and links inert. */
function ReadingLines({ body }: { body: string }) {
	let fence = '';
	return body.trim().split(/\r?\n/u).map((line, index) => {
		const delimiter = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
		if (delimiter || fence) {
			if (!fence) fence = delimiter ?? '';
			else if (delimiter?.startsWith(fence) && delimiter === line.trim()) fence = '';
			return <code key={index}>{line}{'\n'}</code>;
		}
		const heading = /^#{1,6}\s+(.+)$/u.exec(line);
		if (heading) return <b key={index}>{heading[1]}</b>;
		const task = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/u.exec(line);
		if (task) return <span key={index} className="ai-excerpt-task">
			<span className="ai-excerpt-check" role="img" aria-label={task[1] === ' ' ? t('未完成') : t('已完成')}>
				{task[1] !== ' ' && <Check aria-hidden size={12} strokeWidth={3} />}
			</span>
			{task[2]}
		</span>;
		if (line.startsWith('> ')) return <span key={index} className="ai-excerpt-quote">{line.slice(2)}</span>;
		return line.trim() ? <span key={index}>{line}</span> : <span className="ai-excerpt-gap" key={index} />;
	});
}

function ReadingTable({ body }: { body: string }) {
	const [head, ...rows] = cellsOf(body);
	return <div className="ai-excerpt-table"><table>
		<thead><tr>{head?.map((label, i) => <th scope="col" key={i}>{label}</th>)}</tr></thead>
		<tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
	</table></div>;
}

/** Keep the wire text intact. The reading view never renders untrusted HTML or remote resources. */
function ExcerptPreview({ text }: { text: string }) {
	const [raw, setRaw] = useState(false);
	const boundary = text.indexOf('\n\n');
	const first = text.split('\n', 1)[0];
	if (boundary < 0 || !first?.startsWith('【') || !first.includes('】')) return <pre>{text}</pre>;
	const end = first.indexOf('】');
	const kind = first.slice(1, end);
	const [title, ...detail] = first.slice(end + 1).split(' · ');
	const body = text.slice(boundary + 2);
	const toggle = raw ? t('阅读预览') : t('查看发送原文');
	return <section className="ai-excerpt-preview">
		<header>
			<span><BookOpen aria-hidden size={14} />{kind}</span>
			<button type="button" onClick={() => setRaw(!raw)} aria-pressed={raw}>
				{raw ? <Eye aria-hidden size={14} /> : <CodeXml aria-hidden size={14} />}{toggle}
			</button>
		</header>
		{raw ? <pre>{text}</pre> : <div className="ai-excerpt-reading">
			<strong>{title}</strong>
			{detail.length > 0 && <small>{detail.join(' · ')}</small>}
			{kind === SNAPSHOT_MARKERS.database ? <ReadingTable body={body} /> : <div className="ai-excerpt-body"><ReadingLines body={body} /></div>}
		</div>}
	</section>;
}

export function SnapshotChip({ label, text, remove }: { label: string; text: string; remove(): void }) {
	return <Popover>
		<span className="ai-chip ai-paste-chip" data-attached="true" data-snapshot="">
			<PopoverTrigger asChild>
				<button type="button" className="ai-chip-open" aria-label={t('查看引用「{label}」', { label })} title={label}>
					<BookOpen aria-hidden /><span className="ai-chip-label">{label}</span>
				</button>
			</PopoverTrigger>
			<button type="button" className="ai-chip-remove" aria-label={t('移除引用「{label}」', { label })} onClick={remove}><X aria-hidden /></button>
		</span>
		<PopoverContent className="ai-excerpt-list" side="top" align="start" collisionPadding={12} aria-label={t('本次引用预览')}>
			<ExcerptPreview text={text} />
			<small>{t('仅附在本次提问，原笔记的后续修改不会改变这份摘录。')}</small>
		</PopoverContent>
	</Popover>;
}
