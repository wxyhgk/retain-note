import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ArrowUpRight, Folder, TriangleAlert } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { fileSize } from '@blog/ui/file-size.mjs';
import { linesLabel } from '@blog/document/note-citations.ts';
import { cn } from '@retainnote/lib/utils';
import type { Store } from '../../common/store';
import { chatFileRawUrl, readChatFile, type ChatFile } from '../../api/chat-files';
import { AnchoredCard } from '../../ui/anchored-card';
import { useFileLines } from '../code-highlight';
import { iconOf, requestFor, useFileRoots } from './FileView';
import { shownPath, type FileRequest } from './file-view-state';
import { PEEK_CLOSE_DELAY, PEEK_ENTRIES, PEEK_OPEN_DELAY, peekReads, peekScrollTop, slicePeekText } from './file-peek-model';
import type { PanelState } from './panel-state';

/**
 * A file the AI panel names, the pointer resting on it (a path in what the AI said, a step's file, a path a command
 * printed): a card of it, as PagePeek's of a page. A text's stretch around the lines named (numbered, in its language's
 * colours, those lines marked and in sight), a picture, a folder's first files; anything else what it is and how large.
 * Clicked (its ↗), the file opens in the file view (FileView.tsx), as a click on the path does. Read as the file view
 * reads it (`readChatFile`: the server's chat-file-view.mjs decides what may be read), kept a little while.
 */

// From Kettu: src/renderer/src/features/files/file-hover-preview.tsx (AGPL-3.0, THIRD_PARTY_NOTICES.md): its card (head,
// lines badge, open, text, picture, notices), drawn with RetainNote's AnchoredCard; a folder's files added.

type Shown = { link: HTMLElement; request: FileRequest };
type Read = { file: ChatFile } | { failed: string };

const reads = peekReads<Read>(
	(key) => {
		const [conversation = '', path = ''] = key.split('\0');
		return readChatFile(conversation, path).then(
			(file) => ({ file }),
			(error: unknown) => ({ failed: error instanceof Error ? error.message : String(error) }),
		);
	},
	{ weigh: (read) => ('file' in read && read.file.kind === 'text' ? Math.max(1024, read.file.text.length) : 1024) },
);
const keyOf = (request: FileRequest) => `${request.conversation}\0${request.path}`;

export function FilePeek({ pane, store }: { pane: HTMLElement; store: Store<PanelState> }) {
	const [shown, setShown] = useState<Shown | null>(null);
	const last = useRef<Shown | null>(null);
	const timer = useRef(0);
	const pointed = useRef<HTMLElement | null>(null);
	/** The path pressed (opened): no card for it till the pointer has left it. */
	const pressed = useRef<HTMLElement | null>(null);
	const later = (then: () => void, wait: number) => {
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(then, wait);
	};

	useEffect(() => {
		// A path written as text (a step's, a command's, the AI's); not a button (查看文件, a chip: what they do is said).
		const linkOf = (target: EventTarget | null) => {
			const link = target instanceof Element ? target.closest<HTMLElement>('[data-file-path]') : null;
			if (!link || link.tagName === 'BUTTON' || link.closest('.ai-page-link, a[data-page]')) return null;
			return pane.contains(link) || link.closest('.ai-aside') ? link : null;
		};
		const gone = () => {
			window.clearTimeout(timer.current);
			pointed.current = null;
			setShown(null);
		};
		// The pointer moved onto it, not only found over it: a path that comes under a pointer at rest (the file view
		// closed over it, the conversation scrolled) shows no card till the pointer moves.
		const move = (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			const link = linkOf(event.target);
			if (!link || link === pointed.current || link === pressed.current) return;
			const conversation = store.get().conversation;
			if (!conversation) return;
			pointed.current = link;
			const request = requestFor(link, conversation);
			// Read while the pointer rests, so that the card comes with what it shows.
			void reads.get(keyOf(request));
			later(() => setShown({ link, request }), PEEK_OPEN_DELAY);
		};
		const out = (event: PointerEvent) => {
			const link = linkOf(event.target);
			if (!link || link === linkOf(event.relatedTarget)) return;
			if (link === pressed.current) pressed.current = null;
			pointed.current = null;
			later(() => setShown(null), PEEK_CLOSE_DELAY);
		};
		// Pressed anywhere but on the card (a click on the path opens the file view): gone.
		const down = (event: PointerEvent) => {
			if (event.target instanceof Element && event.target.closest('.file-peek')) return;
			pressed.current = linkOf(event.target);
			gone();
		};
		// Scrolled: the card goes with its path (AnchoredCard); gone once the path is out of sight.
		const away = (event: Event) => {
			if (event.target instanceof Element && event.target.closest('.file-peek')) return;
			const link = pointed.current ?? last.current?.link;
			if (!link?.isConnected) return gone();
			const anchor = link.getBoundingClientRect();
			const view = pane.getBoundingClientRect();
			if (anchor.bottom < view.top || anchor.top > view.bottom) gone();
		};
		document.addEventListener('pointermove', move);
		document.addEventListener('pointerout', out);
		document.addEventListener('pointerdown', down, true);
		document.addEventListener('scroll', away, true);
		return () => {
			window.clearTimeout(timer.current);
			document.removeEventListener('pointermove', move);
			document.removeEventListener('pointerout', out);
			document.removeEventListener('pointerdown', down, true);
			document.removeEventListener('scroll', away, true);
		};
	}, [pane, store]);

	// What the AI does changes files: what was read is read again.
	useEffect(() => {
		let items = store.get().items;
		return store.subscribe(() => {
			if (store.get().items === items) return;
			items = store.get().items;
			reads.drop();
		});
	}, [store]);

	// The last one shown kept, drawn as its card goes (AnchoredCard's motion).
	if (shown) last.current = shown;
	if (!last.current) return null;
	const { link, request } = last.current;
	const open = () => {
		setShown(null);
		// As a click on the path: the file view's own handler (FileView.tsx) opens it, with its diff, its 子 AI.
		if (link.isConnected) link.click();
	};
	return (
		<AnchoredCard
			anchor={shown?.link ?? null}
			onClose={() => setShown(null)}
			className="file-peek"
			aria-label={t('预览 {path}', { path: request.path })}
			onPointerEnter={() => window.clearTimeout(timer.current)}
			onPointerLeave={() => later(() => setShown(null), PEEK_CLOSE_DELAY)}
		>
			<PeekCard key={keyOf(request)} request={request} open={open} />
		</AnchoredCard>
	);
}

function PeekCard({ request, open }: { request: FileRequest; open(): void }) {
	const roots = useFileRoots();
	const key = keyOf(request);
	const [read, setRead] = useState<Read | null>(() => reads.cached(key));
	useEffect(() => {
		if (read) return;
		let live = true;
		void reads.get(key).then((found) => live && setRead(found));
		return () => {
			live = false;
		};
	}, [key]);
	const file = read && 'file' in read ? read.file : null;
	const said = file?.shown ?? shownPath(request.path, request.cwd, roots);
	const cut = said.replace(/\/$/u, '').lastIndexOf('/');
	const name = cut >= 0 ? said.replace(/\/$/u, '').slice(cut + 1) : said.replace(/\/$/u, '');
	const folder = cut >= 0 ? said.slice(0, cut + 1) : '';
	const Icon = iconOf(said, file?.kind ?? null);
	return (
		<div className="file-peek-inner" data-file-peek="">
			<div className="file-peek-head">
				<Icon className="file-peek-icon" aria-hidden />
				<span className="file-peek-path" title={file?.path ?? request.path}>
					<span className="file-peek-name">{file?.kind === 'folder' ? `${name}/` : name}</span>
					{folder && <span className="file-peek-folder">{folder}</span>}
				</span>
				{request.lines && <span className="file-peek-lines">{linesLabel(request.lines.from, request.lines.to)}</span>}
				<button type="button" className="file-peek-open" onClick={open} aria-label={t('打开 {name}', { name })}>
					{t('打开')}
					<ArrowUpRight aria-hidden />
				</button>
			</div>
			{!read ? (
				<div className="file-peek-loading" aria-busy="true">
					<span />
					<span />
					<span />
				</div>
			) : 'failed' in read ? (
				<p className="file-peek-note is-failed">
					<TriangleAlert aria-hidden />
					{read.failed}
				</p>
			) : (
				<PeekBody file={read.file} request={request} open={open} />
			)}
		</div>
	);
}

function PeekBody({ file, request, open }: { file: ChatFile; request: FileRequest; open(): void }) {
	if (file.kind === 'text') return <PeekText file={file} request={request} open={open} />;
	if (file.kind === 'image')
		return (
			<div className="file-peek-picture">
				<img src={chatFileRawUrl(request.conversation, request.path)} alt={file.shown} decoding="async" draggable={false} />
				<span className="file-peek-facts">{fileSize(file.size)}</span>
			</div>
		);
	if (file.kind === 'folder') {
		if (!file.entries.length) return <p className="file-peek-note">{t('空文件夹')}</p>;
		const listed = file.entries.slice(0, PEEK_ENTRIES);
		const more = file.entries.length - listed.length + file.more;
		return (
			<ul className="file-peek-entries">
				{listed.map((entry) => {
					const EntryIcon = entry.folder ? Folder : iconOf(entry.name, null);
					return (
						<li key={entry.name}>
							<EntryIcon aria-hidden />
							<span className="file-peek-entry-name">{entry.folder ? `${entry.name}/` : entry.name}</span>
							{entry.size !== null && <span className="file-peek-facts">{fileSize(entry.size)}</span>}
						</li>
					);
				})}
				{more > 0 && <li className="file-peek-more">{t('还有 {count} 个没列出', { count: more })}</li>}
			</ul>
		);
	}
	// A PDF, a Word or Excel file, anything else: what it is; the file view shows it (or says it cannot).
	const what = file.kind === 'pdf' ? 'PDF' : file.kind === 'office' ? (file.office === 'document' ? t('Word 文档') : t('表格')) : t('二进制文件');
	return (
		<p className="file-peek-note">
			{what} · {fileSize(file.size)}
			{(file.kind === 'pdf' || file.kind === 'office') && (
				<button type="button" className="file-peek-link" onClick={open}>
					{t('点开看')}
				</button>
			)}
		</p>
	);
}

/** A text's stretch (file-peek-model.ts), its lines numbered, those named marked and scrolled to the middle. */
function PeekText({ file, request, open }: { file: Extract<ChatFile, { kind: 'text' }>; request: FileRequest; open(): void }) {
	const slice = useMemo(() => slicePeekText(file.text, request.lines ?? null), [file.text, request.lines?.from, request.lines?.to]);
	const code = useMemo(() => slice.lines.map((line) => line.text).join('\n'), [slice]);
	const tokens = useFileLines(file.path.split('/').pop() ?? file.path, code);
	const scroller = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const box = scroller.current;
		if (!box || !slice.marked) return;
		const first = box.querySelector<HTMLElement>(`[data-peek-line="${slice.marked.from}"]`);
		if (!first) return;
		const end = slice.marked.to > slice.marked.from ? box.querySelector<HTMLElement>(`[data-peek-line="${slice.marked.to}"]`) : null;
		box.scrollTop = peekScrollTop({ rowTop: first.offsetTop, rowHeight: first.offsetHeight || 19, markedHeight: end ? end.offsetTop + end.offsetHeight - first.offsetTop : first.offsetHeight, height: box.clientHeight, scrollHeight: box.scrollHeight });
	}, [slice]);
	if (slice.empty) return <p className="file-peek-note">{t('空文件')}</p>;
	const digits = Math.max(2, String(slice.to).length);
	return (
		<>
			<div ref={scroller} className="file-peek-code" style={{ ['--line-digits' as string]: digits }}>
				{slice.lines.map((line, index) => {
					const marked = slice.marked && line.number >= slice.marked.from && line.number <= slice.marked.to;
					const words = tokens[index];
					return (
						<div key={line.number} className={cn('file-peek-line', marked && 'is-marked')} data-peek-line={line.number}>
							<span className="file-peek-number" aria-hidden>
								{line.number}
							</span>
							<span className="file-peek-text">{words?.length ? words.map(([text, classes], at) => (classes ? <span key={at} className={classes}>{text}</span> : text)) : line.text || ' '}</span>
						</div>
					);
				})}
			</div>
			{(slice.cut || file.truncated) && (
				<div className="file-peek-foot">
					<span>{slice.before || slice.after ? t('第 {from}–{to} 行，共 {total} 行', { from: slice.from, to: slice.to, total: file.truncated ? `${slice.total}+` : slice.total }) : t('有的行太长，没显示完')}</span>
					<button type="button" className="file-peek-link" onClick={open}>
						{t('看完整文件')}
					</button>
				</div>
			)}
		</>
	);
}
