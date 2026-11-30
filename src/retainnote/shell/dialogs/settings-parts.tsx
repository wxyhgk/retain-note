import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@retainnote/ui/collapsible';

// The parts every page of 设置 is made of (SettingsDialog.tsx): a card, a fold of what is seldom changed, tabs.

/** The card 设置 points at (opened at it, or found by the search): `n` new each time, the same card pointed at again too. */
export type Pointed = { card: string; n: number } | null;

export const PointedCard = createContext(null as Pointed);

/** The card 设置 points at now (null: none, or the author has gone to another page since). */
export function usePointed(): Pointed {
	return useContext(PointedCard);
}

/**
 * A card of a page: its name and what it is for in a line, then what it sets. `id` is what it is opened at and pointed
 * at by (`data-settings-card`), and its old part's name where it was one: `#settings-<id>` as that part was.
 */
export function SettingsCard({ id, title, about, control, className, children }: { id: string; title?: ReactNode; about?: ReactNode; control?: ReactNode; className?: string; children?: ReactNode }) {
	return (
		<section id={`settings-${id}`} data-settings-card={id} aria-label={typeof title === 'string' ? title : undefined} className={cn('settings-card -m-3 grid gap-3 rounded-lg p-3', className)}>
			{(title || about || control) && (
				<header className="flex items-start justify-between gap-3">
					<div className="grid min-w-0 gap-0.5">
						{title && <h3 className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{title}</h3>}
						{about && <p className="text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{about}</p>}
					</div>
					{control && <div className="flex-none">{control}</div>}
				</header>
			)}
			{children}
		</section>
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
				className="group -mx-2 flex h-7 w-fit items-center gap-1 rounded-sm px-2 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover) hover:text-foreground"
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

/** Tabs over a part of a page (诊断's): the one shown underlined. */
export function SettingsTabs<T extends string>({ label, tabs, shown, onShow }: { label: string; tabs: Array<{ id: T; label: string }>; shown: T; onShow(id: T): void }) {
	return (
		<div className="flex items-center gap-1 border-b border-border" role="tablist" aria-label={label}>
			{tabs.map((tab) => (
				<button
					key={tab.id}
					type="button"
					role="tab"
					data-settings-tab={tab.id}
					aria-selected={tab.id === shown}
					className={cn('-mb-px border-b-2 border-transparent px-2.5 pb-2 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:text-foreground', tab.id === shown && 'border-foreground font-medium text-foreground')}
					onClick={() => onShow(tab.id)}
				>
					{tab.label}
				</button>
			))}
		</div>
	);
}
