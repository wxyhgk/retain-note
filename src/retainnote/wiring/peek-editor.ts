import { t } from '@blog/i18n/index.mjs';
import { createRetainNoteEditor, type RetainNoteEditor, type RetainNoteEditorHost } from '../editor/retainnote-editor';
import { ArticleSession, type SessionApi } from '../state/article-session';
import type { ArticleProperties } from '../types';
import type { AutosaveOptions } from '../state/autosave';

/** What an editor needs of the RetainNote that is the same for every page's (main.ts editorHost), its page named by `slugOf`. */
type HostFor = (slugOf: () => string | null, own: PeekOwn) => RetainNoteEditorHost;
type PeekOwn = Pick<RetainNoteEditorHost, 'subPage' | 'editFile' | 'openFile' | 'fileMenu' | 'changed' | 'openArticle' | 'makePage' | 'enterPage' | 'askAI' | 'writeWithAI' | 'ocrPdf' | 'recognize' | 'reviewing' | 'shown'>;

/**
 * A database row's text written in its side peek, as Notion's (DatabasePeek.tsx): the RetainNote's own editor, a second
 * one, made once and put into whichever peek is open, with a session of its own (state/article-session.ts) that reads
 * the row's page, saves what is typed a moment after (only the blocks changed written, as the editor in the middle
 * writes), and saves before it goes to another row or the peek closes. What needs the whole page (the AI in the
 * editor, OCR, the file panel's menus) opens it there.
 */
export function createPeekEditor({ api, hostFor, whole, toast, saved, autosave }: {
	api: SessionApi;
	hostFor: HostFor;
	/** The row's page opened in the middle (the peek closed first). */
	whole(slug: string): void;
	toast(message: string, error?: boolean): void;
	/** Its page saved: its properties now (its title, when it was edited), for the tree. */
	saved(slug: string, properties: ArticleProperties): void;
	autosave?: Omit<AutosaveOptions, 'save'>;
}) {
	const root = document.createElement('div');
	// The editor's look (the middle's), not the shell's reset (data-host) nor the database's buttons (.db-peek-editor).
	root.className = 'crepe-host math-editor block-editor db-peek-editor';
	root.dataset.host = '';
	root.setAttribute('aria-label', t('这一行的正文'));
	let editor: RetainNoteEditor | null = null;
	let shownSlug: string | null = null;
	let closePeek: (() => void) | null = null;
	const inWhole = () => {
		const slug = session.slug;
		if (slug) void openWhole(slug);
	};
	// The peek closed first: the page may be the one open already (a row's link back to its database), and nothing else
	// would close it, its text gone.
	const openWhole = async (slug: string) => {
		const close = closePeek;
		await leave();
		close?.();
		whole(slug);
	};
	const needsWhole = () => toast(t('整页打开这一行再用'));
	const session = new ArticleSession(
		api,
		{
			mount: (_article, body) => made().mount(body),
			review: (_article, body) => made().review(body),
			apply: (body, options) => made().apply(body, options),
			// No room in a peek to choose: both kept, for the whole page to sort out.
			resolve: async (_article, conflicts) => {
				toast(t('这一行在磁盘上也改了同一处：两版都留下了'));
				return conflicts.map(() => 'both' as const);
			},
			stopResolving() {},
			settle: () => editor?.settle(),
			confirm: (message) => window.confirm(message),
			toast: (message) => toast(message),
			opened() {},
			saveState(state) {
				if (state.kind === 'failed' || state.kind === 'conflict') toast(t('这一行的正文没能保存'), true);
			},
			roundtrip() {},
			retitled() {},
			saved: (slug, properties) => saved(slug, properties),
		},
		autosave,
	);
	const own: PeekOwn = {
		subPage: { plan: () => null, make: async () => false },
		editFile: inWhole,
		openFile: inWhole,
		fileMenu: () => {},
		changed: (markdown) => session.editBody(markdown),
		openArticle: (slug) => void openWhole(slug),
		makePage: async () => {
			needsWhole();
			return null;
		},
		enterPage: (slug) => void openWhole(slug),
		askAI: needsWhole,
		writeWithAI: needsWhole,
		ocrPdf: needsWhole,
		recognize: needsWhole,
		reviewing: () => {},
		shown: () => {},
	};
	function made(): RetainNoteEditor {
		editor ??= createRetainNoteEditor(root, hostFor(() => session.slug ?? null, own));
		return editor;
	}
	async function leave(): Promise<void> {
		if (!shownSlug) return;
		shownSlug = null;
		await session.saveBeforeLeaving();
		// Shown meanwhile in a peek again (another row: React leaves the one before as it shows the next): kept there.
		if (!shownSlug) root.remove();
	}
	return {
		/** The row `slug`'s text, to be written, in the peek's `into`; `close` closes that peek. */
		async show(into: HTMLElement, slug: string, close: () => void): Promise<void> {
			closePeek = close;
			if (shownSlug && shownSlug !== slug) await session.saveBeforeLeaving();
			shownSlug = slug;
			into.append(root);
			made();
			// The same row again: read anew (it may have been changed meanwhile, in its page or by an AI).
			if (session.slug === slug) await session.reload();
			else await session.open(slug, { discard: true });
		},
		leave,
		/** What is typed and not yet saved, saved now (⌘S, the window closing). */
		flush: () => session.flush(),
		hasUnsavedEdits: () => session.hasUnsavedEdits(),
		subscribe: (listener: (now: { dirty: boolean }) => void) => session.subscribe(listener),
		/**
		 * A write to the page of the row `slug` by the database (a value, its title): when its text is being written here,
		 * that saved first and read again after, so the one does not find the page changed under it and the other not undo it.
		 */
		async around<T>(slug: string, write: () => Promise<T>): Promise<T> {
			if (shownSlug !== slug || session.slug !== slug) return write();
			await session.flush();
			try {
				return await write();
			} finally {
				if (shownSlug === slug && session.slug === slug) await session.reload();
			}
		},
	};
}
