import { useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';

/**
 * A question before what cannot be taken back, as Notion's: a narrow box over what asked it, the question in its middle,
 * the answers one under the other, the one that does it first (red; not `danger`: plain). The keys are on 取消; Esc and a press outside are 取消 too.
 */
export function Confirm({ id, title, about, yes, danger = true, onYes, onClose }: { id: string; title: ReactNode; about?: ReactNode; yes: string; danger?: boolean; onYes(): void; onClose(): void }) {
	const cancel = useRef<HTMLButtonElement>(null);
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				id={id}
				role="alertdialog"
				showCloseButton={false}
				className="gap-4 p-5 text-center sm:max-w-[320px]"
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					cancel.current?.focus();
				}}
			>
				<div className="grid gap-1">
					<DialogTitle className="text-(length:--retainnote-fs-body) leading-normal font-medium text-pretty text-foreground [overflow-wrap:anywhere]">{title}</DialogTitle>
					<DialogDescription className="text-(length:--retainnote-fs-caption) leading-normal text-pretty whitespace-pre-line [overflow-wrap:anywhere]">{about}</DialogDescription>
				</div>
				<div className="grid gap-2">
					<Button
						data-confirm="yes"
						type="button"
						variant={danger ? 'destructive' : 'default'}
						size="lg"
						onClick={() => {
							onClose();
							onYes();
						}}
					>
						{yes}
					</Button>
					<Button ref={cancel} data-confirm="no" type="button" variant="outline" size="lg" onClick={onClose}>
						{t('取消')}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}

/**
 * The question asked from anywhere (over a dialog open too, which stays): its first line the question, those after it
 * what it means; `yes`, what the button that does it says. Whether it was pressed.
 */
export function askConfirm(question: string, yes: string, { danger = true }: { danger?: boolean } = {}): Promise<boolean> {
	return new Promise((done) => {
		const [title, ...about] = question.split('\n');
		const seat = document.createElement('div');
		const root = createRoot(seat);
		let agreed = false;
		root.render(
			<Confirm
				id="ask-confirm"
				title={title}
				about={about.join('\n').trim() || undefined}
				yes={yes}
				danger={danger}
				onYes={() => void (agreed = true)}
				// (Told before `onYes`: answered once both are.)
				onClose={() =>
					queueMicrotask(() => {
						root.unmount();
						done(agreed);
					})
				}
			/>,
		);
	});
}
