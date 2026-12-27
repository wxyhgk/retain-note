// 移到…: blocks of the open page moved to the end of another page (editor/move-blocks.ts holds them, takes them out and
// puts them back): dropped on a page block of the page, on a page in the tree (common/block-drop.ts), or the block
// menu's「移到…」, which asks which page. The other page is written as any page is saved (`PUT /articles/:slug`, its
// earlier text kept in its history): its editor in another window, or the page shared there (实时协同), takes it in as
// a change on disk. The files the blocks show are copied into its folder first, as blocks pasted there bring theirs
// (`copy-files`), and the blocks' links follow them.
//
// From Ramet: packages/web/src/editor/page-drop.ts (moveBlockToPage: the other page written first, the blocks taken out
// here only once it has them; never a page into itself or a page under it).
import { t } from '@blog/i18n/index.mjs';
import { hasPageBlock } from '@blog/markdown/articles/page-blocks.mjs';
import { RetainNoteApiError } from '../api/http';
import { getArticle, saveArticle, setArticleParent } from '../api/articles';
import { copyPageFiles } from '../api/article-files';
import { setBlockDrop } from '../common/block-drop';
import { showToast } from '../common/toast';
import { letGo, withBlocksAtEnd, withoutBlocks, type HeldBlocks } from '../editor/move-blocks';
import { movedText } from '../editor/paste-files';
import type { createQuickFind } from '../shell/dialogs/ask';
import { trackWrite } from '../state/writes';
import type { RetainNote } from './retainnote';

/** A page's text changed as `change` says, saved as the page is (its revision expected: written meanwhile, read again and changed again). */
async function rewritePage(slug: string, change: (source: string) => string | null): Promise<boolean> {
	for (let tries = 0; ; tries += 1) {
		const article = await getArticle(slug);
		const next = change(article.source);
		if (next === null) return false;
		if (next === article.source) return true;
		try {
			await trackWrite(() => saveArticle(slug, next, article.revision));
			return true;
		} catch (error) {
			if (!(error instanceof RetainNoteApiError && error.status === 409) || tries >= 2) throw error;
		}
	}
}

/** A move done: what was moved where, to take it back (撤销). */
type Moved = { blocks: HeldBlocks; source: string; target: string; written: string; underTarget: string[] };

export function createBlockMoves(retainnote: RetainNote, parts: { readonly quickFind: ReturnType<typeof createQuickFind> }) {
	const { session, articleList, editor } = retainnote;
	/** One move at a time: a second drop while the first is written is not taken. */
	let busy = false;

	const pageOf = (slug: string) => articleList.articles().find((article) => article.slug === slug);
	const titleOf = (slug: string) => pageOf(slug)?.title || slug;

	/** Where blocks cannot go: the page they are in, the pages they are blocks of and those under them, a database (its rows are its pages, it has no text). */
	function excluded(source: string, blocks: Pick<HeldBlocks, 'pages'>): Set<string> {
		const all = articleList.articles();
		const out = new Set<string>(blocks.pages);
		for (let grew = true; grew; ) {
			grew = false;
			for (const article of all) {
				if (article.parent && out.has(article.parent) && !out.has(article.slug)) {
					out.add(article.slug);
					grew = true;
				}
			}
		}
		out.add(source);
		for (const article of all) if (article.type === 'database') out.add(article.slug);
		return out;
	}

	/** Why blocks cannot go to `target` now, or null when they can. */
	function refusal(source: string, target: string, blocks: HeldBlocks): string | null {
		if (!pageOf(target)) return t('没有这个页面');
		if (target === source) return t('它们已经在这一页里了');
		if (blocks.pages.includes(target)) return t('不能把页面块移进它自己的页面');
		if (excluded(source, blocks).has(target)) return pageOf(target)?.type === 'database' ? t('数据库的页面里不能放块') : t('不能把页面块移进它下面的页面');
		return null;
	}

	/**
	 * The blocks held moved to the end of `target`: its files copied there and linked there, the page written, the blocks
	 * then taken out here. The pages they are blocks of that were under this page go under that one (as the tree moves
	 * a page: the page block goes with it). Said so, with 撤销.
	 */
	async function moveTo(target: string, blocks: HeldBlocks): Promise<void> {
		const source = session.slug;
		const why = source ? refusal(source, target, blocks) : t('页面尚未载入');
		if (busy || !source || why) {
			letGo(blocks);
			if (why) showToast(why, true);
			return;
		}
		busy = true;
		try {
			let written = blocks.markdown;
			try {
				if (blocks.files.length) written = movedText(written, await trackWrite(() => copyPageFiles(target, source, blocks.files)));
				await rewritePage(target, (text) => withBlocksAtEnd(text, written));
			} catch (error) {
				letGo(blocks);
				showToast(t('没能移到《{title}》：{error}', { title: titleOf(target), error: error instanceof Error ? error.message : String(error) }), true);
				return;
			}
			// Changed here meanwhile (or another page opened): left here, and not kept there either.
			if (session.slug !== source || !editor.takeOut(blocks)) {
				await rewritePage(target, (text) => withoutBlocks(text, written)).catch(() => false);
				showToast(t('这些块刚刚改过，没有移动'), true);
				return;
			}
			const underTarget = blocks.pages.filter((slug) => pageOf(slug)?.parent === source);
			if (underTarget.length) await reparent(underTarget, target);
			const moved: Moved = { blocks, source, target, written, underTarget };
			showToast(t('已移到《{title}》', { title: titleOf(target) }), { action: { label: t('撤销'), run: () => void undo(moved) } });
		} finally {
			busy = false;
		}
	}

	/**
	 * Pages put under `parent` (the tree's move): the open page saved first, so the page block the server takes out of
	 * the page they leave, and puts at the end of the one they go under, is gone and there already (nothing written).
	 */
	async function reparent(slugs: string[], parent: string): Promise<void> {
		await session.flush();
		try {
			await trackWrite(async () => {
				for (const slug of slugs) await setArticleParent(slug, parent);
			});
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能移动这个页面'), true);
		}
		await articleList.load();
	}

	/**
	 * 撤销: the blocks back where they were here (the page opened again if another is open now), then taken from the end of
	 * the page they went to; changed there since, they are left there too, and said so (nothing is lost either way).
	 */
	async function undo(moved: Moved): Promise<void> {
		const { blocks, source, target, written, underTarget } = moved;
		if (session.slug !== source) {
			retainnote.showView('editor');
			await session.open(source);
		}
		if (session.slug !== source || !editor.putBack(blocks)) {
			showToast(t('没能放回原处'), true);
			return;
		}
		let taken = false;
		try {
			taken = await rewritePage(target, (text) => withoutBlocks(text, written));
		} catch {
			taken = false;
		}
		if (underTarget.length) await reparent(underTarget, source);
		if (!taken) showToast(t('已放回原处；《{title}》里的那份改过了，留在那里', { title: titleOf(target) }), true);
	}

	/** 移到… from the block menu: which page, asked (not those the blocks cannot go to). */
	async function choose(): Promise<void> {
		const source = session.slug;
		const blocks = editor.holdBlocks();
		if (!source || !blocks) return;
		const placeholder = blocks.count > 1 ? t('把 {count} 块移到哪个页面…', { count: blocks.count }) : t('移到哪个页面…');
		const target = await parts.quickFind.pickPage(excluded(source, blocks), placeholder);
		if (target === null) {
			letGo(blocks);
			return;
		}
		await moveTo(target, blocks);
	}

	/** The blocks being dragged from the editor, held once for the whole drag (not at each move of the pointer). */
	let dragged: { dragging: object; blocks: HeldBlocks | null } | null = null;
	function draggedBlocks(): HeldBlocks | null {
		const dragging = editor.view()?.dragging;
		if (!dragging?.move) return null;
		if (dragged?.dragging !== dragging) {
			if (dragged?.blocks) letGo(dragged.blocks);
			dragged = { dragging, blocks: editor.holdBlocks() };
		}
		return dragged.blocks;
	}

	/** Whether the blocks being dragged can go to `target` (asked as they are dragged over it). */
	function accepts(target: string): boolean {
		const source = session.slug;
		if (!source || busy || target === source || !pageOf(target)) return false;
		const blocks = draggedBlocks();
		return Boolean(blocks && !excluded(source, blocks).has(target));
	}

	/** The blocks being dragged let go of on `target`: moved there. */
	function drop(target: string): void {
		const blocks = draggedBlocks();
		dragged = null;
		if (blocks) void moveTo(target, blocks);
	}

	// The tree's rows take blocks dragged from the open page's editor.
	setBlockDrop({ dragging: () => Boolean(session.slug && draggedBlocks()), accepts, drop });

	/**
	 * Page blocks cut from `from` and pasted in the open page: the pages they are, that were under that one, go under this
	 * (as 移到… and the tree move them), else the tree would still have them where they were cut. Not one whose block is
	 * back there (the cut undone), nor one this page is under.
	 */
	async function cutPages(from: string, pages: string[]): Promise<void> {
		const target = session.slug;
		if (!target) return;
		const parents = new Set<string>();
		for (let at: string | undefined = target; at && !parents.has(at); at = pageOf(at)?.parent) parents.add(at);
		const moved = pages.filter((slug) => pageOf(slug)?.parent === from && !parents.has(slug));
		if (!moved.length || pageOf(target)?.type === 'database') return;
		// Read again a little later while a block is there still: the page may be open in another window, its cut not saved yet.
		let gone: string[] = [];
		for (const wait of [0, 1500, 4000]) {
			if (wait) await new Promise((done) => setTimeout(done, wait));
			if (session.slug !== target) return;
			try {
				const left = (await getArticle(from)).source;
				gone = moved.filter((slug) => !hasPageBlock(left, slug));
			} catch {
				return;
			}
			if (gone.length === moved.length) break;
		}
		if (session.slug !== target || !gone.length) return;
		await reparent(gone, target);
	}

	return { accepts, drop, choose, cutPages };
}
