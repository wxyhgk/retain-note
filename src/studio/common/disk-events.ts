import type { SemanticProgress } from '../api/semantic.ts';

/** Something changed in this article's folder: `paths` relative to it, `''` for the folder itself. */
export type DiskChange = { slug: string; paths: string[] };

/**
 * The server's news, one line for the page (`/api/studio/events`; a browser keeps few lines open to one server): what
 * changed in `blog/` (its messages), a page app's files changed (`app-changed`). The browser reconnects by itself if
 * the server restarts.
 */
let line: EventSource | null = null;
const news = () => (line ??= new EventSource('/api/studio/events'));

/**
 * Listens to the server for changes in `blog/`, from the terminal, Finder
 * or anything else.
 */
export function watchDisk(onChange: (changes: DiskChange[]) => void): () => void {
	const heard = (event: MessageEvent) => {
		let changes: DiskChange[];
		try {
			changes = JSON.parse(event.data);
		} catch {
			return;
		}
		onChange(changes);
	};
	news().addEventListener('message', heard);
	return () => news().removeEventListener('message', heard);
}

/** Listens for a page app's files changed (its windows load it again), by the app's id. */
export function watchApps(onChange: (id: string) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			const { id } = JSON.parse(event.data) as { id?: unknown };
			if (typeof id === 'string') onChange(id);
		} catch {
			// Not news of an app.
		}
	};
	news().addEventListener('app-changed', heard as EventListener);
	return () => news().removeEventListener('app-changed', heard as EventListener);
}

/** Listens for how far 按意思搜's indexing is (`semantic-index`: off, idle, or `done` of `total` sources). */
export function watchSemanticIndex(onProgress: (progress: SemanticProgress) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			onProgress(JSON.parse(event.data) as SemanticProgress);
		} catch {
			// Not news of the index.
		}
	};
	news().addEventListener('semantic-index', heard as EventListener);
	return () => news().removeEventListener('semantic-index', heard as EventListener);
}

/** Listens for a conversation's 要点 begun or made (`chat-digest`), by the conversation's id. */
export function watchDigests(onChange: (id: string) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			const { id } = JSON.parse(event.data) as { id?: unknown };
			if (typeof id === 'string') onChange(id);
		} catch {
			// Not news of a 要点.
		}
	};
	news().addEventListener('chat-digest', heard as EventListener);
	return () => news().removeEventListener('chat-digest', heard as EventListener);
}

/** Listens for the conversations' folders changed (对话的整理: by the author here or elsewhere, or by the AI). */
export function watchChatLibrary(onChange: () => void): () => void {
	const heard = () => onChange();
	news().addEventListener('chat-library', heard);
	return () => news().removeEventListener('chat-library', heard);
}

/** Listens for what there is today changed (`today`: the conversations, the calculations, the pages, as `parts`). */
export function watchToday(onChange: (parts: string[]) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			const { parts } = JSON.parse(event.data) as { parts?: unknown };
			onChange(Array.isArray(parts) ? parts.filter((part): part is string => typeof part === 'string') : []);
		} catch {
			// Not news of today.
		}
	};
	news().addEventListener('today', heard as EventListener);
	return () => news().removeEventListener('today', heard as EventListener);
}
