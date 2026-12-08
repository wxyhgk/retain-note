import type { SemanticProgress } from '../api/semantic.ts';
import type { InboxEvent } from '../api/notices.ts';
import type { ReviewEvent } from '../api/to-review.ts';
import type { AiCellEvent } from '../api/databases.ts';

/** Something changed in this article's folder: `paths` relative to it, `''` for the folder itself; `writers`, the writer of each text file whose bytes on disk were checked. */
export type DiskChange = { slug: string; paths: string[]; writers?: Record<string, string> };

/**
 * The server's news, one line for the page (`/api/retainnote/events`; a browser keeps few lines open to one server): what
 * changed in `blog/` (its messages), a page app's files changed (`app-changed`). The browser reconnects by itself if
 * the server restarts.
 */
let line: EventSource | null = null;
const news = () => (line ??= new EventSource('/api/retainnote/events'));

export function watchAppearance(onUpdate: (value: unknown) => void, refresh: () => void): void {
	const source = news();
	source.addEventListener('open', refresh);
	source.addEventListener('appearance', (event: MessageEvent) => {
		try {
			onUpdate(JSON.parse(event.data));
		} catch {
			// Ignore malformed events.
		}
	});
}

/**
 * Listens to the server for changes in `blog/`, from the terminal, Finder
 * or anything else.
 */
export function watchDisk(onChange: (changes: DiskChange[]) => void, onReset: () => void): () => void {
	const heard = (event: MessageEvent) => {
		let changes: DiskChange[];
		try {
			changes = JSON.parse(event.data);
		} catch {
			return;
		}
		onChange(changes);
	};
	const source = news();
	source.addEventListener('message', heard);
	source.addEventListener('disk-reset', onReset);
	return () => {
		source.removeEventListener('message', heard);
		source.removeEventListener('disk-reset', onReset);
	};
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

/** Listens for 改装 changed, turned on or off (`mods`: their names), and for the line back after a loss (missed: all). */
export function watchMods(onChange: (names: string[]) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			const { names } = JSON.parse(event.data) as { names?: unknown };
			onChange(Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : []);
		} catch {
			// Not news of the mods.
		}
	};
	const again = () => onChange([]);
	news().addEventListener('mods', heard as EventListener);
	news().addEventListener('open', again);
	return () => {
		news().removeEventListener('mods', heard as EventListener);
		news().removeEventListener('open', again);
	};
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

/**
 * Listens for the conversations themselves changed (one begun, renamed, deleted or moved: here, or on another device
 * of the author's, 其他设备访问), and for the line back after a loss (the server says it then too: what was missed).
 */
export function watchConversationList(onChange: () => void): () => void {
	const heard = () => onChange();
	news().addEventListener('conversation-list', heard);
	return () => news().removeEventListener('conversation-list', heard);
}

/** Listens for the conversations' folders changed (对话的整理: by the author here or elsewhere, or by the AI). */
export function watchChatLibrary(onChange: () => void): () => void {
	const heard = () => onChange();
	news().addEventListener('chat-library', heard);
	return () => news().removeEventListener('chat-library', heard);
}

/** A preference that follows the author set (`prefs`: server/author-prefs.mjs), by the page `from`. */
export type PrefEvent = { key: string; value: unknown; from: string };
/** A conversation's unsent words changed (`chat-draft`), by the page `from`; '' when sent or cleared. */
export type DraftEvent = { id: string; text: string; at: number; from: string };

/** Listens for `name`'s events (JSON), and for the line back after a loss (`back`: what was missed is to be read again). */
function listen<T>(name: string, onEvent: (event: T) => void, back: () => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			onEvent(JSON.parse(event.data) as T);
		} catch {
			// Not news of this.
		}
	};
	news().addEventListener(name, heard as EventListener);
	news().addEventListener('open', back);
	return () => {
		news().removeEventListener(name, heard as EventListener);
		news().removeEventListener('open', back);
	};
}

/** Listens for a preference that follows the author set (the starred models, the left column), here or on another device. */
export function watchPrefs(onEvent: (event: PrefEvent) => void, back: () => void): () => void {
	return listen('prefs', onEvent, back);
}

/** Listens for who has the RetainNote open and what each looks at (`devices`: server/devices-here.mjs); `back`, the line back after a loss. */
export function watchDevicesHere(onEvent: (event: { pages: unknown[] }) => void, back: () => void): () => void {
	return listen('devices', onEvent, back);
}

/** Listens for a conversation's unsent words changed, here or on another device. */
export function watchDrafts(onEvent: (event: DraftEvent) => void, back: () => void): () => void {
	return listen('chat-draft', onEvent, back);
}

/** Listens for 待看: a page an AI changed, or one let go (`review`: server/articles/to-review.mjs). */
export function watchReview(onEvent: (event: ReviewEvent) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			onEvent(JSON.parse(event.data) as ReviewEvent);
		} catch {
			// Not news of 待看.
		}
	};
	news().addEventListener('review', heard as EventListener);
	return () => news().removeEventListener('review', heard as EventListener);
}

/** Listens for 消息: a notice added to the inbox, or some read (`notice`: server/notify/notice-inbox.mjs). */
export function watchNotices(onEvent: (event: InboxEvent) => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			onEvent(JSON.parse(event.data) as InboxEvent);
		} catch {
			// Not news of the inbox.
		}
	};
	news().addEventListener('notice', heard as EventListener);
	return () => news().removeEventListener('notice', heard as EventListener);
}

/**
 * Listens for the cells of the databases' AI columns being filled (server/articles/ai-columns.mjs, `event: ai-column`),
 * and for the line back after a loss (`again`: what was missed asked anew).
 */
export function watchAiColumns(onEvent: (event: AiCellEvent) => void, again: () => void): () => void {
	const heard = (event: MessageEvent) => {
		try {
			onEvent(JSON.parse(event.data) as AiCellEvent);
		} catch {
			// Not news of a cell.
		}
	};
	news().addEventListener('ai-column', heard as EventListener);
	news().addEventListener('open', again);
	return () => {
		news().removeEventListener('ai-column', heard as EventListener);
		news().removeEventListener('open', again);
	};
}
