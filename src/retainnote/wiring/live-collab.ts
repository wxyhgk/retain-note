// 实时协同（试验）: the page open shared with the other windows and devices that have it open, as they type (设置 › 通用 ›
// 编辑, off unless turned on; it follows the author from device to device, common/shared-prefs.ts). The editor's body is
// bound to the page's shared document on the RetainNote's server (collab/live-page.ts, editor/collab-binding.ts,
// server/collab/live-articles.mjs); the file stays the truth, written back by one of the pages, the scribe, when the
// server asks (state/article-session.ts collabStore). A book (a long article held a window at a time) is never shared.
import { t } from '@blog/i18n/index.mjs';
import { liveCollabOn, onLiveCollab } from '../common/live-collab-setting';
import { LivePage } from '../collab/live-page';
import type { CollabBind } from '../editor/collab-binding';
import type { RetainNoteEditor } from '../editor/retainnote-editor';
import type { ArticleSession } from '../state/article-session';
import type { ArticlePayload } from '../types';

type Parts = {
	editor: RetainNoteEditor;
	session: () => ArticleSession;
	toast(message: string): void;
};

export type LiveCollab = ReturnType<typeof createLiveCollab>;

export function createLiveCollab({ editor, session, toast }: Parts) {
	let live: LivePage | null = null;
	/** What was set up for `live` (its listeners), let go with it. */
	let wired: Array<() => void> = [];

	function leave(): void {
		for (const stop of wired) stop();
		wired = [];
		live?.destroy();
		live = null;
	}

	/** Off: the body no longer shared, what it shows kept as this page's, saved as any page's. */
	function stop(): void {
		editor.unshare();
		leave();
		session().setCollab(null);
	}

	/**
	 * For the editor's mount of `article`: how to join its shared document (the one joined kept when the same page is
	 * shown again); undefined when 实时协同 is off. Called only for a page that can be shared (not a book's window).
	 */
	function joiner(article: ArticlePayload): (() => Promise<CollabBind | null>) | undefined {
		if (!liveCollabOn()) return undefined;
		return async () => {
			// Shown again (read anew, its blocks' plugins loaded again): bound again (filled, if it was not yet).
			if (live?.slug === article.slug) return live.bind(article.revision);
			leave();
			const joined = await LivePage.join(article.slug);
			if (!joined) {
				toast(t('实时协同没连上，这一页照常保存'));
				return null;
			}
			live = joined;
			return joined.bind(article.revision);
		};
	}

	/** The article is shown: shared, the session told so and what the server says followed; not, let go. */
	function shown(article: ArticlePayload): void {
		if (!live || live.slug !== article.slug || !editor.shared()) {
			leave();
			session().setCollab(null);
			return;
		}
		const page = live;
		session().setCollab({ scribe: page.scribe });
		if (wired.length) return;
		wired.push(
			page.on('scribe', (scribe) => {
				session().setCollab({ scribe });
				if (scribe) void store(page);
			}),
			page.on('store', () => void store(page)),
			// Back on a document seeded anew meanwhile (the server restarted, the file changed): joined afresh, as on disk.
			page.on('stale', () => {
				if (live !== page) return;
				stop();
				toast(t('实时协同断开过，页面按磁盘上的重新打开'));
				void session().reload();
			}),
		);
		page.followUse();
		// What was kept on the server may hold edits not written yet: the scribe looks (a page as on disk is not written).
		if (page.scribe) void store(page);
	}

	/** The scribe writes the page back, once what it changed has reached the server (the others see what it writes). */
	async function store(page: LivePage): Promise<void> {
		if (live !== page || !page.scribe) return;
		await page.sent();
		if (live !== page) return;
		await session().collabStore();
	}

	// Turned on: the page open shared at once (what it has saved first); off: no longer.
	onLiveCollab((on) => {
		if (!on) {
			if (live) stop();
			return;
		}
		const now = session();
		if (!now.slug || live) return;
		void now.flush().then(() => now.remount());
	});

	return { joiner, shown, leave: stop };
}
