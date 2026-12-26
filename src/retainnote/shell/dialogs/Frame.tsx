import type { ReactNode } from 'react';

import type { LucideIcon } from '../../icons/index.ts';
import { cn } from '@retainnote/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@retainnote/ui/dialog';

/**
 * A dialog of the RetainNote, open while it is drawn: its title and what it is for above, × and Esc close it (`onClose`).
 * `focus` is what has the keys when it opens (the first field or button, else).
 */
export function Frame({ id, title, description, className, onClose, focus, children }: { id: string; title: ReactNode; description: ReactNode; className?: string; onClose(): void; focus?: () => HTMLElement | null; children: ReactNode }) {
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				id={id}
				className={cn('max-h-[calc(100vh-2rem)] gap-4 p-6 sm:max-w-[480px]', className)}
				onOpenAutoFocus={(event) => {
					const element = focus?.();
					if (!element) return;
					event.preventDefault();
					element.focus();
				}}
			>
				<DialogHeader className="gap-1 pr-8 text-left">
					<DialogTitle className="text-(length:--retainnote-fs-title) text-accent-foreground">{title}</DialogTitle>
					<DialogDescription className="text-(length:--retainnote-fs-caption) leading-normal">{description}</DialogDescription>
				</DialogHeader>
				{children}
			</DialogContent>
		</Dialog>
	);
}

/** A dialog's line saying how what was asked went; red when it went wrong. */
export function Status({ id, text, error = false }: { id: string; text: string; error?: boolean }) {
	return (
		<p id={id} className={cn('min-h-4 text-(length:--retainnote-fs-caption) text-muted-foreground', error && 'is-error text-destructive')} role="status" aria-live="polite">
			{text}
		</p>
	);
}

/** Nothing to list yet: a pale icon, what is empty, what will be there. */
export function Empty({ icon: Icon, title, about }: { icon: LucideIcon; title: string; about?: string }) {
	return (
		<span className="empty-state mx-auto grid max-w-80 justify-items-center gap-1 text-center text-(length:--retainnote-fs-ui) text-muted-foreground">
			<Icon aria-hidden className="mb-1 size-6 opacity-60" />
			<span className="font-medium text-foreground">{title}</span>
			{about && <span className="text-(length:--retainnote-fs-caption) leading-(--retainnote-lh-text)">{about}</span>}
		</span>
	);
}

/** The buttons at a dialog's foot, on the right. */
export function Actions({ children }: { children: ReactNode }) {
	return <div className="flex flex-wrap justify-end gap-2">{children}</div>;
}

export const errorText = (error: unknown, fallback: string): string => (error instanceof Error ? error.message : fallback);
