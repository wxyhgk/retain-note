import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { locale, t } from '@blog/i18n/index.mjs';
import { History } from '@blog/icons/index.ts';
import { Button } from '@retainnote/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';
import { SkeletonLines } from '@retainnote/ui/SkeletonLines';
import { articleFileUrl, listVersions, readVersion } from '../../api/client';
import type { HistoryEntry, HistoryReason } from '../../types';
import { timeAgo } from '../../common/time-ago';
import { Empty, errorText } from './Frame';
import { drawTemplatePreview } from './template-preview';

/** What the history needs from the RetainNote around it. */
export type HistoryHost = {
	/** Brings this earlier version's body back, through review. */
	restore(source: string): void;
};

const REASONS: Record<HistoryReason, string> = {
	'before-change': t('磁盘上改动之前'),
	unsaved: t('你没保存的改动'),
	'before-restore': t('恢复旧版本之前'),
	edit: t('自动存档'),
};

/** The day a version was kept, as the list heads it: 今天, 昨天, or its date. */
function dayOf(time: number): string {
	const day = new Date(time).toDateString();
	const today = new Date();
	if (day === today.toDateString()) return t('今天');
	if (day === new Date(today.getTime() - 24 * 60 * 60_000).toDateString()) return t('昨天');
	return new Date(time).toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
}

function size(bytes: number): string {
	return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** The title a version had, as its `title:` line says it (written by the RetainNote: on one line, quoted or not). */
function titleOf(yaml: string): string {
	const written = /^title:[ \t]*(.*?)[ \t]*$/mu.exec(yaml)?.[1] ?? '';
	if (written.startsWith("'")) return written.slice(1, -1).replaceAll("''", "'");
	if (!written.startsWith('"')) return written;
	try {
		return String(JSON.parse(written));
	} catch {
		return written.slice(1, -1);
	}
}

/** A version's time of day, in the list. */
const clock = (time: number) => new Date(time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/** What a version shows: being read, its title and body, or why it cannot be read. */
type Shown = 'reading' | { title: string; body: string; source: string } | { failed: string };

/**
 * 历史版本, as Notion's: the page as it was at the left, the versions of the article `slug` the RetainNote kept at the
 * right (in its ai/history: every ten minutes of writing, before a change on disk or a restore; see
 * article-history.mjs), by day, the newest first and shown first. The one shown is compared with what is there now and
 * brought back, through review.
 */
export function HistoryDialog({ slug, host, onClose }: { slug: string; host: HistoryHost; onClose(): void }) {
	const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
	const [failed, setFailed] = useState('');
	const [chosen, setChosen] = useState('');
	const [versions, setVersions] = useState<Record<string, Shown>>({});
	const list = useRef<HTMLDivElement>(null);
	const page = useRef<HTMLDivElement>(null);
	const body = useRef<HTMLDivElement>(null);

	function load(): void {
		setFailed('');
		listVersions(slug).then(
			(listed) => {
				setEntries(listed);
				setChosen((now) => now || (listed[0]?.name ?? ''));
			},
			(error: unknown) => setFailed(errorText(error, t('读不到历史版本'))),
		);
	}
	useEffect(load, [slug]);

	/** A version's text, read once and kept while the dialog is open. */
	function read(name: string): void {
		const put = (shown: Shown) => setVersions((now) => ({ ...now, [name]: shown }));
		put('reading');
		readVersion(slug, name).then(
			(source) => {
				const document = parseRetainNoteDocument(source);
				put({ source, body: document.body.raw, title: titleOf(document.frontmatter?.yamlRaw ?? '') });
			},
			(error: unknown) => put({ failed: errorText(error, t('读不到这个版本')) }),
		);
	}
	useEffect(() => {
		if (chosen && !versions[chosen]) read(chosen);
	}, [chosen]);

	const shown = versions[chosen];
	const ready = typeof shown === 'object' && 'body' in shown ? shown : null;
	useEffect(() => {
		if (!body.current) return;
		if (ready) drawTemplatePreview(ready.body, body.current, (src) => articleFileUrl(slug, src));
		else body.current.replaceChildren();
		page.current?.scrollTo({ top: 0 });
	}, [ready]);

	// The keys on the version shown, once they are listed.
	useEffect(() => {
		if (entries?.length) list.current?.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
	}, [entries]);

	/** ↑ ↓ Home End go through the versions, each shown as it is come to. */
	function step(event: KeyboardEvent<HTMLDivElement>): void {
		const at = entries?.findIndex((entry) => entry.name === chosen) ?? -1;
		const last = (entries?.length ?? 0) - 1;
		const to = { ArrowUp: Math.max(0, at - 1), ArrowDown: Math.min(last, at + 1), Home: 0, End: last }[event.key];
		if (to === undefined || last < 0) return;
		event.preventDefault();
		setChosen(entries![to]!.name);
		list.current?.querySelectorAll<HTMLElement>('.history-item')[to]?.focus();
	}

	function restore(): void {
		if (!ready) return;
		onClose();
		host.restore(ready.source);
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent id="history-dialog" className="gap-0 overflow-hidden p-0">
				<section ref={page} className="history-page" aria-label={t('这个版本的内容')} aria-busy={shown === 'reading' || (entries === null && !failed)} tabIndex={0}>
					{ready && <div className="template-preview-title history-title">{ready.title || t('无标题')}</div>}
					{(shown === 'reading' || (entries === null && !failed)) && <SkeletonLines />}
					{typeof shown === 'object' && 'failed' in shown && (
						<div className="grid justify-items-start gap-2" role="alert">
							<p className="text-(length:--retainnote-fs-ui) text-destructive">{shown.failed}</p>
							<Button type="button" variant="outline" onClick={() => read(chosen)}>
								{t('重试')}
							</Button>
						</div>
					)}
					{entries?.length === 0 && (
						<div className="history-empty m-auto">
							<Empty icon={History} title={t('还没有历史版本')} about={t('写作时每 10 分钟自动存一份；终端、AI 或别的编辑器改动这一页前，也会先把原来的存在这里。')} />
						</div>
					)}
					<div ref={body} className="template-preview" data-host />
				</section>
				<aside className="history-side">
					<div className="px-4 pt-4 pr-12 pb-2">
						<DialogTitle className="text-(length:--retainnote-fs-body) leading-7 font-semibold text-foreground">{t('历史版本')}</DialogTitle>
						<DialogDescription className="text-(length:--retainnote-fs-caption) leading-normal">{t('写作时每 10 分钟自动存一份，不会发布')}</DialogDescription>
					</div>
					<div ref={list} id="history-list" className="history-list" onKeyDown={step}>
						{failed && (
							<div className="grid justify-items-start gap-2 px-2 pt-2" role="alert">
								<p className="text-(length:--retainnote-fs-caption) text-destructive">{failed}</p>
								<Button type="button" variant="outline" onClick={load}>
									{t('重试')}
								</Button>
							</div>
						)}
						{entries?.map((entry, at) => (
							<Fragment key={entry.name}>
								{(at === 0 || dayOf(entries[at - 1]!.time) !== dayOf(entry.time)) && <div className="history-day px-2 pt-2.5 pb-1 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{dayOf(entry.time)}</div>}
								<button
									type="button"
									className="history-item"
									aria-current={entry.name === chosen || undefined}
									tabIndex={entry.name === chosen ? 0 : -1}
									title={`${timeAgo(entry.time)} · ${size(entry.size)}`}
									onClick={() => setChosen(entry.name)}
								>
									<span className="history-time text-(length:--retainnote-fs-body) text-foreground tabular-nums">{clock(entry.time)}</span>
									<span className="history-reason truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{REASONS[entry.reason]}</span>
								</button>
							</Fragment>
						))}
					</div>
					<div className="border-t p-3">
						<Button id="history-restore" type="button" size="lg" className="w-full" disabled={!ready} onClick={restore}>
							{t('对比并恢复')}
						</Button>
					</div>
				</aside>
			</DialogContent>
		</Dialog>
	);
}
