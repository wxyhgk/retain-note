import { useEffect } from 'react';

import { cn } from '@retainnote/lib/utils';
import { dismissToast, toasts, type ToastShown } from '../common/toast';
import { useStore } from '../common/store';

function Message({ shown }: { shown: ToastShown }) {
	// Long enough to change one's mind when there is something to undo.
	useEffect(() => {
		if (shown.ongoing) return;
		const timer = window.setTimeout(() => dismissToast(shown.round), shown.error || shown.action || shown.links?.length ? 8000 : 3500);
		return () => window.clearTimeout(timer);
	}, [shown.ongoing, shown.version]);
	return (
		<div
			role={shown.error ? 'alert' : 'status'}
			className={cn(
				'retainnote-toast fixed bottom-6 left-1/2 z-[60] flex min-h-10 max-w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-md px-3 py-2 text-(length:--retainnote-fs-ui) leading-normal shadow-lg animate-in fade-in-0 slide-in-from-bottom-2',
				shown.error ? 'is-error bg-destructive text-(--retainnote-on-danger)' : 'bg-foreground text-background',
			)}
		>
			<span>{shown.message}</span>
			{/* What it names, each to go to (the conversations that finished together). */}
			{shown.links?.map((link, at) => (
				<button
					key={`${at}:${link.label}`}
					type="button"
					className="retainnote-toast-link max-w-[180px] min-w-0 flex-none truncate rounded-sm px-1 font-medium underline decoration-current/40 underline-offset-2 hover:bg-current/10 hover:decoration-current"
					onClick={() => {
						dismissToast(shown.round);
						link.run();
					}}
				>
					{link.label}
				</button>
			))}
			{shown.action && (
				<button
					type="button"
					className="retainnote-toast-action flex-none rounded-sm border border-current/35 px-2 py-0.5 font-semibold hover:bg-current/10"
					onClick={() => {
						dismissToast(shown.round);
						shown.action!.run();
					}}
				>
					{shown.action.label}
				</button>
			)}
		</div>
	);
}

/** The message at the bottom of the window (common/toast.ts shows it): the latest only. */
export function Toast() {
	const { shown } = useStore(toasts);
	return shown ? <Message key={shown.round} shown={shown} /> : null;
}
