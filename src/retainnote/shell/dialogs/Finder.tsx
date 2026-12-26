import { useRef, type ReactNode } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { CornerDownLeft } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Command, CommandItem, CommandList } from '@retainnote/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';
import { GlyphIcon } from '@retainnote/ui/glyph-icon';
import { SkeletonLines } from '@retainnote/ui/SkeletonLines';

/**
 * A line of a finder: an icon, a title, a line under it; what was typed marked in both, or where `marks` and
 * `snippetMarks` say ([start, end) in the title, the line under it: a title found by its pinyin, `zb` in 周报). `group`:
 * the heading it is listed under (最近打开), written over the first line of each. `when`: a day at the line's end (when it
 * was opened, or changed: `whenTitle` says which).
 */
export type FinderRow = { key: string; icon: string; title: string; where?: string; snippet?: string; drive?: boolean; long?: boolean; marks?: Array<[number, number]>; snippetMarks?: Array<[number, number]>; group?: string; when?: string; whenTitle?: string };

/** `text` with each word of `needle` in it marked, or the ranges given. */
function Marked({ text, needle, ranges }: { text: string; needle: string; ranges?: Array<[number, number]> }) {
	const lower = text.toLocaleLowerCase('zh-CN');
	let found = ranges;
	if (!found) {
		found = [];
		// Lower case kept the length (it does but for a few letters): the words are where they are found in it.
		const words = lower.length === text.length ? needle.toLocaleLowerCase('zh-CN').split(/\s+/u).filter(Boolean) : [];
		for (const word of words) for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) found.push([at, at + word.length]);
		found.sort((a, b) => a[0] - b[0]);
	}
	const parts: ReactNode[] = [];
	let at = 0;
	for (const [start, end] of found) {
		if (start < at || end > text.length || end <= start) continue;
		parts.push(text.slice(at, start), <mark key={start}>{text.slice(start, end)}</mark>);
		at = end;
	}
	parts.push(text.slice(at));
	return <>{parts}</>;
}

/**
 * A finder over the page, as Notion's search: a field, the lines found under it (↑ ↓ to go through them, ↵ or a click to
 * take one; not ↵ while the input method is putting a word together), a hint at the foot. What is found is the caller's (`rows`, for `query`); Esc or a click outside gives up.
 */
export function Finder({
	id,
	title,
	icon,
	inputId,
	placeholder,
	query,
	onQuery,
	rows,
	selected,
	onSelected,
	onChoose,
	empty,
	busy,
	failure,
	retry,
	hint,
	onClose,
	aside,
	filters,
	onTab,
	onChooseAside,
	onChooseNewTab,
	needle,
}: {
	id: string;
	title: string;
	icon: string;
	inputId: string;
	placeholder: string;
	query: string;
	onQuery(query: string): void;
	rows: FinderRow[];
	selected: string;
	onSelected(key: string): void;
	onChoose(key: string): void;
	empty: string;
	busy?: boolean;
	failure?: string;
	retry?(): void;
	hint: ReactNode;
	onClose(): void;
	/** Beside the field, at its end (⌘K's 按意思). */
	aside?: ReactNode;
	/** Under the field, over the list (⌘K's 只搜标题, 排序, 日期). */
	filters?: ReactNode;
	/** Tab in the field (not Shift+Tab, nor while a word is being put together): this instead of leaving it. */
	onTab?(): void;
	/** ⌘↵ on a line: taken another way (⌘K's: a page opened beside the article open). */
	onChooseAside?(key: string): void;
	/** A line clicked with ⌘ (Ctrl) held, or with the middle button: opened in a tab of its own, as a link is. */
	onChooseNewTab?(key: string): void;
	/** What is marked in the lines found; the words typed unless given ('' marks nothing). */
	needle?: string;
}) {
	const input = useRef<HTMLInputElement>(null);
	const marked = needle ?? query.trim();
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				id={id}
				showCloseButton={false}
				className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[600px]"
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					input.current?.focus();
				}}
			>
				<DialogTitle className="sr-only">{title}</DialogTitle>
				<DialogDescription className="sr-only">{placeholder}</DialogDescription>
				<Command shouldFilter={false} loop value={selected} onValueChange={onSelected} className="rounded-none">
					<div className="flex items-center gap-2 border-b px-4 focus-within:border-(--retainnote-line-strong)">
						<span aria-hidden className="text-(length:--retainnote-fs-title) text-muted-foreground">
							<GlyphIcon icon={icon} className="size-[18px] align-[-4px]" />
						</span>
						{/* Not cmdk's own field, which takes its own id: the arrows and ↵ reach the list all the same. */}
						<input
							ref={input}
							id={inputId}
							type="text"
							autoComplete="off"
							spellCheck={false}
							role="combobox"
							aria-label={title}
							aria-expanded
							aria-controls={`${id}-results`}
							className="h-14 min-w-0 flex-1 bg-transparent text-(length:--retainnote-fs-title) outline-none placeholder:text-muted-foreground"
							placeholder={placeholder}
							value={query}
							onChange={(event) => onQuery(event.target.value)}
							onKeyDown={(event) => {
								if (onChooseAside && event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
									// Not the list's ↵ too.
									event.preventDefault();
									event.stopPropagation();
									onChooseAside(selected);
									return;
								}
								if (!onTab || event.key !== 'Tab' || event.shiftKey || event.nativeEvent.isComposing) return;
								event.preventDefault();
								onTab();
							}}
						/>
						{aside}
					</div>
					{filters}
					<CommandList id={`${id}-results`} aria-busy={busy} className="max-h-[min(55dvh,520px)] p-2">
						{rows.map((row, at) => [
							row.group && row.group !== rows[at - 1]?.group && (
								<div key={`group:${row.group}:${at}`} role="presentation" className="quick-find-group px-2.5 pt-2 pb-1 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">
									{row.group}
								</div>
							),
							<CommandItem key={row.key} value={row.key} className="quick-find-item group/line items-start gap-2 rounded-md px-2 py-2" onSelect={() => onChoose(row.key)}
								// Before the list's own click, which takes the line the plain way.
								onClickCapture={(event) => {
									if (!onChooseNewTab || !(event.metaKey || event.ctrlKey)) return;
									event.preventDefault();
									event.stopPropagation();
									onChooseNewTab(row.key);
								}}
								onAuxClick={(event) => event.button === 1 && onChooseNewTab?.(row.key)}
							>
								<span className={cn('quick-find-icon w-5 flex-none text-center text-muted-foreground', row.drive && 'is-drive')} title={row.drive ? t('资料库') : undefined}>
									<GlyphIcon icon={row.icon || '▤'} />
								</span>
								<span className="grid min-w-0 flex-1 gap-0.5 [&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-(--retainnote-focus)">
									<span className="quick-find-title truncate text-(length:--retainnote-fs-body)">
										<Marked text={row.title} needle={marked} ranges={marked ? row.marks : undefined} />
										{row.where && <span className="quick-find-where ml-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{row.where}</span>}
									</span>
									{row.snippet && (
										<span className={cn('quick-find-snippet text-(length:--retainnote-fs-caption) text-muted-foreground', row.long ? 'line-clamp-2 leading-normal' : 'truncate')}>
											<Marked text={row.snippet} needle={marked} ranges={marked ? row.snippetMarks : undefined} />
										</span>
									)}
								</span>
								{/* As Notion's: the day at the end; ↵ in its place on the line ↵ takes. */}
								<span className="quick-find-end flex h-5 flex-none items-center text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">
									{row.when && <span className="quick-find-when group-data-[selected=true]/line:hidden" title={row.whenTitle}>{row.when}</span>}
									<CornerDownLeft aria-hidden className="quick-find-enter hidden size-(--retainnote-icon-sm) group-data-[selected=true]/line:block" />
								</span>
							</CommandItem>,
						])}
						{!rows.length && !failure && <CommandPrimitive.Empty role="status" className="quick-find-empty px-3 py-4 text-center text-(length:--retainnote-fs-ui) text-muted-foreground">
							{busy ? <><span className="sr-only">{t('正在搜索…')}</span><SkeletonLines /></> : empty}
						</CommandPrimitive.Empty>}
					</CommandList>
				</Command>
				{failure && <div role="alert" className="finder-failure flex items-center justify-between gap-2 px-4 py-2 text-(length:--retainnote-fs-ui) text-muted-foreground">
					{failure}
					<button type="button" className="shrink-0 rounded-sm px-2 py-1 text-foreground hover:bg-accent focus-visible:ring-2" onClick={() => {
						retry?.();
						input.current?.focus();
					}}>{t('重试')}</button>
				</div>}
				<p className="border-t px-4 py-2 text-(length:--retainnote-fs-caption) text-muted-foreground [&_kbd]:mr-0.5 [&_kbd]:border-0 [&_kbd]:bg-transparent [&_kbd]:px-1 [&_kbd]:font-sans">{hint}</p>
			</DialogContent>
		</Dialog>
	);
}
