import { useEffect, useMemo, useRef, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { LayoutTemplate } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Command, CommandItem, CommandList } from '@retainnote/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';
import { copyTemplate, listTemplates, renderTemplate, type PageTemplate } from '../../api/client';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { showToast } from '../../common/toast';
import { drawTemplatePreview } from './template-preview';
import './template-picker.css';

/**
 * 从模板新建 (and /模板's 插入模板): the templates in two groups, the author's own (templates/ in the notes) and the
 * RetainNote's (内置模板, read-only), each its name and what it is for; the one chosen drawn at the right (under the list
 * on a phone) as the page would show it, its `{{date}}`… filled in. What is typed finds them by name (or its pinyin);
 * ↑ ↓ go through them, ↵ or a click takes one: a new page made from it, or (`insert`) it put where the caret was. A
 * built-in one can be copied into templates/ to be changed there (复制为我的模板). With a finger, a first tap shows a
 * template, a second (or the button under it) takes it.
 *
 * From Ramet: packages/web/src/TemplatePicker.tsx (its two groups, a row's name and what it is for, the rows held while
 * one is being copied, what went wrong under them); the search, the preview and 复制为我的模板 are the RetainNote's.
 */
export type TemplatePickerAsk = {
	round: number;
	/** A new page from the template, or it put in the page open. */
	mode: 'new' | 'insert';
	/** What `{{title}}` is (the page open, for `insert`); '' for a new page: the template's own title. */
	title: string;
	/** The template taken (the dialog closed): the page made, or it put in; rejected with what went wrong. */
	choose(id: string): Promise<void>;
};

type Shown = { title: string; body: string } | 'reading' | 'failed';

const MINE = 'mine';
const BUILTIN = 'builtin';
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function TemplatePicker({ ask, onClose }: { ask: TemplatePickerAsk; onClose(): void }) {
	const [all, setAll] = useState<PageTemplate[] | null>(null);
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState('');
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState('');
	const [shown, setShown] = useState<Record<string, Shown>>({});
	const input = useRef<HTMLInputElement>(null);
	const preview = useRef<HTMLDivElement>(null);
	const taken = useRef(false);
	/** Whether the row tapped was the one shown already (with a finger: a first tap only shows it). */
	const tapped = useRef<{ key: string; wasShown: boolean } | null>(null);

	const load = (select?: string) =>
		listTemplates().then(
			({ templates }) => {
				setAll(templates);
				if (select) setSelected(select);
			},
			() => setAll([]),
		);
	useEffect(() => void load(), []);

	const found = useMemo(() => fuzzyFilter(all ?? [], query, { title: (template) => template.name, also: (template) => template.description }), [all, query]);
	const mine = found.filter((template) => !template.builtin);
	const builtin = found.filter((template) => template.builtin);
	const listed = [...mine, ...builtin];
	const current = listed.find((template) => template.id === selected) ?? null;
	useEffect(() => {
		if (listed.length && !current) setSelected(listed[0]!.id);
	}, [listed.map((template) => template.id).join('|')]);

	// The one chosen, filled in as it would be now (read once each time it is opened).
	useEffect(() => {
		if (!current || shown[current.id]) return;
		const id = current.id;
		setShown((before) => ({ ...before, [id]: 'reading' }));
		renderTemplate(id, ask.title).then(
			({ title, body }) => setShown((before) => ({ ...before, [id]: { title, body } })),
			() => setShown((before) => ({ ...before, [id]: 'failed' })),
		);
	}, [current?.id]);
	const look = current ? shown[current.id] : undefined;
	useEffect(() => {
		const into = preview.current;
		if (!into) return;
		if (typeof look === 'object') drawTemplatePreview(look.body, into);
		else into.replaceChildren();
		into.scrollTop = 0;
	}, [look, current?.id]);

	/**
	 * A template taken: the dialog closed first, focus not given back to what opened it, then the page made (its title
	 * to be typed) or the template put in (the editor focused at its caret): neither held by the dialog's focus trap.
	 */
	function take(id: string): void {
		if (busy || taken.current) return;
		taken.current = true;
		onClose();
		window.setTimeout(() => void ask.choose(id).catch((failed: unknown) => showToast(failed instanceof Error ? failed.message : String(failed), true)), 0);
	}

	async function copy(template: PageTemplate): Promise<void> {
		if (busy) return;
		setBusy(template.id);
		setError('');
		try {
			const made = await copyTemplate(template.id);
			setQuery('');
			await load(made.id);
			showToast(t('已复制为我的模板「{name}」：在笔记文件夹的 templates/{id}.md 里改', { name: made.name, id: made.id }));
		} catch (failed) {
			setError(failed instanceof Error ? failed.message : String(failed));
		} finally {
			setBusy(null);
		}
	}

	const row = (template: PageTemplate) => (
		<CommandItem
			key={template.id}
			value={template.id}
			data-template={template.id}
			className="template-picker-row items-start gap-2.5 rounded-sm px-2.5 py-2"
			disabled={busy !== null}
			onPointerDown={() => (tapped.current = { key: template.id, wasShown: template.id === selected })}
			onSelect={() => {
				const tap = tapped.current;
				tapped.current = null;
				if (tap?.key === template.id && !tap.wasShown && coarse()) {
					setSelected(template.id);
					return;
				}
				take(template.id);
			}}
		>
			<LayoutTemplate aria-hidden className="mt-0.5 size-4 flex-none text-muted-foreground" />
			<span className="grid min-w-0 gap-0.5">
				<span className="template-picker-name truncate text-(length:--retainnote-fs-body)">{template.name}</span>
				{template.description && <span className="template-picker-about truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{template.description}</span>}
			</span>
		</CommandItem>
	);
	const heading = (text: string) => (
		<div role="presentation" className="template-picker-group px-2.5 pt-2 pb-1 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">
			{text}
		</div>
	);

	const title = ask.mode === 'new' ? t('从模板新建') : t('插入模板');
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				id="template-picker"
				className="top-[8vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[880px]"
				onCloseAutoFocus={(event) => taken.current && event.preventDefault()}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					// Not the keyboard a phone would open over the list: the field is there to be tapped.
					if (!coarse()) input.current?.focus();
				}}
			>
				<div className="border-b px-4 pt-3.5 pb-3 pr-12">
					<DialogTitle className="text-(length:--retainnote-fs-title) font-semibold text-accent-foreground">{title}</DialogTitle>
					<DialogDescription className="template-picker-about-dialog mt-0.5 text-(length:--retainnote-fs-caption) text-muted-foreground">
						{ask.mode === 'new' ? t('选一个模板，新建一页；{date}、{title} 这些在新建时填好', { date: '{{date}}', title: '{{title}}' }) : t('选一个模板，放到光标处')}
					</DialogDescription>
				</div>
				<Command shouldFilter={false} loop value={selected} onValueChange={setSelected} className="template-picker-body rounded-none">
					<div className="template-picker-side">
						<input
							ref={input}
							id="template-picker-input"
							type="text"
							autoComplete="off"
							spellCheck={false}
							role="combobox"
							aria-expanded
							aria-controls="template-picker-list"
							aria-label={t('按名字找模板')}
							className="template-picker-search h-10 w-full border-b bg-transparent px-4 text-(length:--retainnote-fs-body) outline-none placeholder:text-muted-foreground"
							placeholder={t('按名字找模板…')}
							value={query}
							onChange={(event) => setQuery(event.target.value)}
						/>
						<CommandList id="template-picker-list" className="template-picker-list max-h-none p-1.5">
							{all !== null && !query.trim() && (
								<>
									{heading(t('我的模板'))}
									{mine.length ? mine.map(row) : <p className="template-picker-none px-2.5 pb-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有：选一个内置模板「复制为我的模板」，或在页面 ⋯ 里「存为模板…」')}</p>}
								</>
							)}
							{query.trim() && mine.length > 0 && (
								<>
									{heading(t('我的模板'))}
									{mine.map(row)}
								</>
							)}
							{builtin.length > 0 && (
								<>
									{heading(t('内置模板'))}
									{builtin.map(row)}
								</>
							)}
							{all !== null && !listed.length && <CommandPrimitive.Empty className="px-2.5 py-[18px] text-center text-(length:--retainnote-fs-ui) text-muted-foreground">{t('没有找到')}</CommandPrimitive.Empty>}
							{all === null && <p className="px-2.5 py-[18px] text-center text-(length:--retainnote-fs-ui) text-muted-foreground">{t('正在读取…')}</p>}
						</CommandList>
					</div>
					<section className="template-picker-preview" aria-label={t('预览')}>
						{current && (
							<div className="template-picker-head">
								<div className="min-w-0">
									<div className="truncate text-(length:--retainnote-fs-body) font-medium">{current.name}</div>
									<div className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{current.builtin ? t('内置模板 · 只读') : t('我的模板 · templates/{id}.md', { id: current.id })}</div>
								</div>
								<div className="flex flex-none gap-2">
									{current.builtin && (
										<Button id="template-picker-copy" type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void copy(current)}>
											{t('复制为我的模板')}
										</Button>
									)}
									<Button id="template-picker-take" type="button" size="sm" disabled={busy !== null} onClick={() => take(current.id)}>
										{ask.mode === 'new' ? t('新建页面') : t('插入')}
									</Button>
								</div>
							</div>
						)}
						{error && (
							<p className="template-picker-error px-5 pt-2 text-(length:--retainnote-fs-caption) text-destructive" role="alert">
								{error}
							</p>
						)}
						<div className="template-picker-page">
							{ask.mode === 'new' && typeof look === 'object' && <div className={cn('template-preview-title', !look.title && 'is-empty')}>{look.title || t('无标题')}</div>}
							{look === 'reading' && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('正在读取…')}</p>}
							{look === 'failed' && <p className="text-(length:--retainnote-fs-caption) text-destructive">{t('读不到这个模板')}</p>}
							<div ref={preview} className="template-preview" data-host />
						</div>
					</section>
				</Command>
				<p className="template-picker-hint border-t px-4 py-2 text-(length:--retainnote-fs-caption) text-muted-foreground [&_kbd]:mr-0.5 [&_kbd]:rounded-xs [&_kbd]:border [&_kbd]:px-1 [&_kbd]:font-sans">
					<kbd>↑</kbd>
					<kbd>↓</kbd> {t('选择')} · <kbd>↵</kbd> {ask.mode === 'new' ? t('新建') : t('插入')} · <kbd>esc</kbd> {t('关闭')}
				</p>
			</DialogContent>
		</Dialog>
	);
}
