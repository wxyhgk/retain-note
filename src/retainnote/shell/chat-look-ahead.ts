/** How long the pointer rests on a conversation of the list before it is read ahead: passing over one, it is not. */
export const LOOK_AHEAD_MS = 150;

/**
 * The left column's conversations (Sidebar.tsx's list): the one the pointer rests on read ahead (`prefetch`), so that it
 * is drawn at once when it is clicked. Handlers for the list, one for all its rows (each row's `data-chat`).
 */
export function lookAhead(prefetch: (id: string) => void) {
	let timer = 0;
	let over: string | null = null;
	const leave = () => {
		over = null;
		window.clearTimeout(timer);
	};
	return {
		onPointerOver(event: { target: EventTarget | null }): void {
			const row = event.target instanceof Element ? event.target.closest('.chat-row[data-chat]') : null;
			const id = row?.getAttribute('data-chat') ?? null;
			if (id === over) return;
			leave();
			over = id;
			if (id) timer = window.setTimeout(() => prefetch(id), LOOK_AHEAD_MS);
		},
		onPointerLeave: leave,
	};
}
