import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleX, Info, LoaderCircle, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@retainnote/ui/collapsible';
import { Tooltip, TooltipContent, TooltipTrigger } from '@retainnote/ui/tooltip';

// The parts every page of 设置 is made of (SettingsDialog.tsx): a card, a group of rows, a row (an icon, a short name,
// ⓘ for what it does), a fold of what is seldom changed, tabs; a state as a small icon in a quiet colour. A row and a
// group after Open Vetta's SettingRow and SettingSection (packages/theme-ui/src/settings/SettingChrome.tsx, Apache
// License 2.0, see THIRD_PARTY_NOTICES.md): a name on the left, its control on the right, rows in one framed group;
// written anew for the RetainNote, a description in ⓘ rather than under the name.

/** The card 设置 points at (opened at it, or found by the search): `n` new each time, the same card pointed at again too. */
export type Pointed = { card: string; n: number } | null;

export const PointedCard = createContext(null as Pointed);

/** The card 设置 points at now (null: none, or the author has gone to another page since). */
export function usePointed(): Pointed {
	return useContext(PointedCard);
}

/**
 * ⓘ beside a name: what it does, how and why, shown when the pointer rests on it, it is focused, or it is clicked (a
 * tap on an iPad). Not on the page otherwise: 设置 says names, not paragraphs.
 */
export function Hint({ text, label, className }: { text: ReactNode; label?: string; className?: string }) {
	const [open, setOpen] = useState(false);
	if (!text) return null;
	return (
		<Tooltip open={open} onOpenChange={setOpen}>
			<TooltipTrigger asChild>
				<button
					type="button"
					data-hint
					aria-label={label ?? t('说明')}
					className={cn('inline-grid size-5 flex-none place-items-center rounded-full text-muted-foreground/70 transition-colors duration-(--retainnote-dur-fast) hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-ring/40', className)}
					onClick={(event) => {
						// Clicked (or tapped): kept open, not closed as a tooltip's trigger is.
						event.preventDefault();
						setOpen(true);
					}}
				>
					<Info aria-hidden className="size-(--retainnote-icon-sm)" />
				</button>
			</TooltipTrigger>
			<TooltipContent side="top" className="max-w-72 text-left leading-(--retainnote-lh-text) font-normal text-pretty">
				{text}
			</TooltipContent>
		</Tooltip>
	);
}

/** Where a thing stands, in a word and a colour: can be used, wants something done, under way, off, gone wrong. */
export type Tone = 'ok' | 'todo' | 'busy' | 'off' | 'error';

const TONE_ICONS: Record<Tone, LucideIcon> = { ok: CircleCheck, todo: CircleAlert, busy: LoaderCircle, off: CircleDashed, error: CircleX };

/** A state as a small icon: green when it works, amber when something is to be done, red when it went wrong, gray else. */
export function StateIcon({ tone, className }: { tone: Tone; className?: string }) {
	const Icon = TONE_ICONS[tone];
	return (
		<Icon
			aria-hidden
			data-tone={tone}
			className={cn(
				'size-(--retainnote-icon-sm) flex-none',
				tone === 'ok' && 'text-(--success)',
				tone === 'todo' && 'text-(--warning)',
				tone === 'busy' && 'animate-spin text-muted-foreground motion-reduce:animate-none',
				tone === 'off' && 'text-muted-foreground/70',
				tone === 'error' && 'text-destructive',
				className,
			)}
		/>
	);
}

/** A state as an icon and a few words (已连接, 运行中…), the words in the state's colour only when it went wrong. */
export function StateLine({ id, tone, className, children }: { id?: string; tone: Tone; className?: string; children: ReactNode }) {
	return (
		<span data-tone={tone} className={cn('inline-flex min-w-0 items-center gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground', tone === 'error' && 'text-destructive', className)}>
			<StateIcon tone={tone} />
			<span id={id} className="min-w-0">
				{children}
			</span>
		</span>
	);
}

/** An icon in a small framed square: what a card or a page is, at the head of it. */
export function IconTile({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
	return (
		<span aria-hidden className={cn('grid size-7 flex-none place-items-center rounded-md border border-border bg-(--retainnote-card) text-muted-foreground', className)}>
			<Icon className="size-(--retainnote-icon-md)" />
		</span>
	);
}

/**
 * A card of a page: its icon, its name and what it is for in a line under it, then what it sets. `id` is what it is opened at and
 * pointed at by (`data-settings-card`), and its old part's name where it was one: `#settings-<id>` as that part was.
 */
export function SettingsCard({ id, icon, title, about, hint, control, className, children }: { id: string; icon?: LucideIcon; title?: ReactNode; about?: ReactNode; hint?: ReactNode; control?: ReactNode; className?: string; children?: ReactNode }) {
	return (
		<section id={`settings-${id}`} data-settings-card={id} aria-label={typeof title === 'string' ? title : undefined} className={cn('settings-card -m-3 grid gap-3 rounded-lg p-3', className)}>
			{(title || control) && (
				<header className="flex min-h-7 items-center gap-2.5">
					{icon && <IconTile icon={icon} />}
					{title && <h3 className="truncate text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{title}</h3>}
					{hint && <Hint text={hint} label={typeof title === 'string' ? t('{title}说明', { title }) : undefined} />}
					{control && <div className="ml-auto flex-none">{control}</div>}
				</header>
			)}
			{about && <p className="text-pretty text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">{about}</p>}
			{children}
		</section>
	);
}

/** Rows of settings in one framed group, a hairline between them. */
export function SettingsGroup({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
	return (
		<div id={id} className={cn('grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-(--retainnote-card)', className)}>
			{children}
		</div>
	);
}

/**
 * A setting in a row: its icon and a short name on the left, essential context below, optional help beside it, its control (a
 * switch, a choice) on the right; `more` under that (how its last run went).
 */
export function SettingRow({ id, icon: Icon, title, about, hint, more, className, children }: { id?: string; icon?: LucideIcon; title: ReactNode; about?: ReactNode; hint?: ReactNode; more?: ReactNode; className?: string; children?: ReactNode }) {
	return (
		<div id={id} className={cn('settings-row flex min-h-11 items-center gap-3 px-3 py-2', className)}>
			{Icon && <Icon aria-hidden className="size-(--retainnote-icon-md) flex-none text-muted-foreground" />}
			<div className="grid min-w-0 flex-1 gap-0.5">
				<div className="flex min-w-0 items-center gap-1">
					<span className="min-w-0 text-(length:--retainnote-fs-ui) font-medium text-foreground">{title}</span>
					{hint && <Hint text={hint} label={typeof title === 'string' ? t('{title}说明', { title }) : undefined} />}
				</div>
				{about && <span className="text-pretty text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">{about}</span>}
				{more}
			</div>
			{children && <div className="flex flex-none items-center gap-2">{children}</div>}
		</div>
	);
}

/** The line between the cards of a page. */
export function CardLine() {
	return <hr className="border-border" />;
}

/**
 * What is seldom changed, folded away under 高级 (or 更多), the same everywhere: shut at first, open when a card in it
 * (`cards`) is pointed at. Shut, what is in it is not on the page.
 */
export function Fold({ id, label, cards = [], className, children }: { id: string; label?: string; cards?: string[]; className?: string; children: ReactNode }) {
	const pointed = usePointed();
	const wanted = Boolean(pointed && cards.includes(pointed.card));
	const [open, setOpen] = useState(wanted);
	useEffect(() => {
		if (wanted) setOpen(true);
	}, [pointed]);
	return (
		<Collapsible open={open} onOpenChange={setOpen} className={cn('settings-fold grid', className)} data-fold={id}>
			<CollapsibleTrigger
				type="button"
				data-fold-trigger={id}
				className="group flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-(--retainnote-card) px-3 text-left text-(length:--retainnote-fs-ui) font-medium text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:text-foreground"
			>
				<ChevronRight aria-hidden className="size-3.5 transition-transform duration-(--retainnote-dur) group-data-[state=open]:rotate-90" />
				{label ?? t('高级')}
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className="grid gap-6 pt-3">{children}</div>
			</CollapsibleContent>
		</Collapsible>
	);
}

/** Tabs over a part of a page (诊断's): each an icon and a name, the one shown underlined. */
export function SettingsTabs<T extends string>({ label, tabs, shown, onShow, end }: { label: string; tabs: Array<{ id: T; label: string; icon?: LucideIcon }>; shown: T; onShow(id: T): void; end?: ReactNode }) {
	return (
		<div className="flex items-center gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label={label}>
			{tabs.map((tab) => (
				<button
					key={tab.id}
					type="button"
					role="tab"
					data-settings-tab={tab.id}
					aria-selected={tab.id === shown}
					className={cn('-mb-px flex flex-none items-center gap-1.5 border-b-2 border-transparent px-2.5 pb-2 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:text-foreground', tab.id === shown && 'border-foreground font-medium text-foreground')}
					onClick={() => onShow(tab.id)}
				>
					{tab.icon && <tab.icon aria-hidden className="size-(--retainnote-icon-sm)" />}
					{tab.label}
				</button>
			))}
			{end && <div className="ml-auto flex-none pb-2">{end}</div>}
		</div>
	);
}
