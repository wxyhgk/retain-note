import { t } from '@blog/i18n/index.mjs';
import { mergeMarkdownBody, parseRetainNoteDocument, replaceRetainNoteDocumentBody, updateRetainNoteFrontmatter } from '@blog/document/index.ts';
import { mergeMarkdown, mergeSources, type Choice, type Conflict } from '@blog/document/three-way-merge.ts';
import { rewriteMovedReferences } from '@blog/markdown/articles/article-references.mjs';
import type { ArticlePayload, ArticleProperties, HistoryReason } from '../types.ts';
import { RecentArticles } from './recent-articles.ts';
import { ArticleStore, type ArticleSnapshot } from './article-store.ts';
import { Autosave, type AutosaveOptions, type SaveOutcome } from './autosave.ts';
import { trackWrite, writesSettled } from './writes.ts';

/** Where saving stands, for the status line. */
export type SaveState =
	| { kind: 'loading' }
	| { kind: 'loaded' }
	| { kind: 'dirty' }
	| { kind: 'saving' }
	| { kind: 'saved' }
	| { kind: 'reviewing' }
	| { kind: 'conflict' }
	| { kind: 'failed'; message: string }
	| { kind: 'blocked'; message: string }
	/** The editor could not show the article; its properties can still be edited. */
	| { kind: 'unshown'; message: string };

export type OpenedArticle = { article: ArticlePayload; properties: ArticleProperties };

type NativeSharing = {
	changed(markdown: string): void;
	flush(): Promise<boolean>;
	dirty(): boolean;
	saveProperties(previous: string, next: string): Promise<boolean>;
};

type MoleculeViews = ArticlePayload['chemistryViews'];

/** The server, as far as an open article needs it. */
export type SessionApi = {
	getArticle(slug: string, previous?: ArticlePayload): Promise<ArticlePayload>;
	/** `collab`: written by the scribe of a page of 实时协同 (what the pages open on it wrote together). */
	saveArticle(slug: string, source: string, expectedRevision: string, options?: { collab?: boolean; expectedIdentity?: string }): Promise<{ revision: string; problems?: string[] }>;
	saveMoleculeView(
		slug: string,
		key: string,
		format: string,
		view: number[],
		expectedRevision: string,
		display?: unknown,
	): Promise<{ revision: string; chemistryViews: MoleculeViews }>;
	/** Whether this failure means the article changed on disk since it was loaded. */
	isConflict(error: unknown): boolean;
	/** This page's id, as it saves (api/articles.ts THIS_PAGE): a version another page wrote is told from its own. */
	page?: string;
	/** Keeps a version of the article in its ai/history, to go back to. */
	keepVersion(slug: string, source: string, reason: HistoryReason): Promise<void>;
};

/** What the session asks of the page around it. */
export type SessionHost = {
	/** Flush an active invitation editor before changing the page. */
	closeSharing?(): Promise<boolean>;
	/**
	 * Shows this Markdown body in the editor and resolves with the Markdown
	 * the editor writes for it. `again` is the open article shown anew, where
	 * the author was reading.
	 */
	mount(article: ArticlePayload, body: string, again: boolean): Promise<string>;
	/**
	 * Shows the differences from the body in the editor to `body` (the body
	 * as it is now on disk, or an earlier version's, `from`), each to accept
	 * or reject, and resolves with the Markdown the editor holds once every
	 * one is decided.
	 */
	review(article: ArticlePayload, body: string, from: 'disk' | 'history' | 'ai'): Promise<string>;
	/**
	 * Puts this body in the editor in place of the one shown, as one edit (⌘Z takes it back in one step; not when
	 * `undoable` is false), the caret and the place read kept; resolves with the Markdown the editor then holds.
	 */
	apply(body: string, options?: { undoable?: boolean }): Promise<string>;
	/**
	 * The places both the author's unsaved edits and the change on disk changed, each to choose on (the author's, the
	 * disk's, or both); resolves with the choices, in order, once every one is made, or once stopResolving() is called.
	 */
	resolve(article: ArticlePayload, conflicts: Conflict[], from?: string | null): Promise<Choice[]>;
	/** The choosing under way is over: what is not chosen yet keeps both. */
	stopResolving(): void;
	/**
	 * Reports, through `editBody`, the edits the editor holds but has not
	 * reported yet: it reports them a moment after the typing, and a save
	 * or the page closing can come sooner.
	 */
	settle(): void;
	/** A yes/no question the author answers before anything is lost. */
	confirm(message: string): boolean;
	/** A short message; `action`, a button in it (查看). */
	toast(message: string, action?: { label: string; run: () => void }): void;
	/**
	 * Another article is being read, the one shown still (true): what is written now is meant for the other, so nothing
	 * is taken in this one. False once the other is to be shown, or this one `stays`.
	 */
	leaving?(leaving: boolean, stays?: boolean): void;
	/** The article in the editor and its properties, once it is there. */
	opened(opened: OpenedArticle): void;
	saveState(state: SaveState): void;
	/** Whether the Markdown is still as it was loaded or saved, byte for byte. */
	roundtrip(exact: boolean): void;
	/** The title as typed, before it is saved. */
	retitled(title: string): void;
	/** These properties are now on disk; `problems` says why the blog could not build them. */
	saved(slug: string, properties: ArticleProperties, problems: string[]): void;
};

/** An article's own text (its words, its views), as against its other files. */
export const ARTICLE_TEXT_FILES = ['index.md', 'article.views.json'];

const PROPERTY_NAMES: Record<keyof ArticleProperties, string> = {
	title: t('标题'),
	description: t('简介'),
	pubDate: t('发布日期'),
	tags: t('标签'),
	draft: t('状态'),
	icon: t('图标'),
	cover: t('封面'),
	coverY: t('封面位置'),
	kind: t('类型'),
	wide: t('全宽'),
	numbered: t('标题编号'),
	parent: t('上级页面'),
	props: t('数据库里的值'),
	type: t('数据库'),
};

/** A property as it counts: left out, empty and (for `wide`, `numbered`) off are all none. */
function propertyValue(properties: ArticleProperties, key: keyof ArticleProperties): string {
	const value = properties[key];
	const none = value === undefined || value === '' || ((key === 'wide' || key === 'numbered') && value === false) || (key === 'coverY' && value === 50) || (key === 'props' && Object.keys(value as object).length === 0);
	return JSON.stringify(none ? null : value);
}

/** Which properties differ, by their names on the page: 「标题」「标签」. */
export function changedProperties(before: ArticleProperties, after: ArticleProperties): string[] {
	return (Object.keys(PROPERTY_NAMES) as (keyof ArticleProperties)[])
		// A move in the tree of pages is seen there, not told.
		.filter((key) => key !== 'parent')
		.filter((key) => propertyValue(before, key) !== propertyValue(after, key))
		.map((key) => PROPERTY_NAMES[key]);
}

/**
 * The article open in the RetainNote: loading it, taking in the editor's and
 * the property fields' edits, saving them by itself, and settling with
 * changes made to it on disk. It knows no DOM; the page shows what it
 * reports through its host.
 */
export class ArticleSession {
	readonly #store = new ArticleStore();
	readonly #recent = new RecentArticles();
	readonly #autosave: Autosave;
	/** The host told another article is being read (`leaving`). */
	#leaving = false;
	readonly #api: SessionApi;
	readonly #host: SessionHost;
	/** Bumped by every load: a load that finds it changed was overtaken. */
	#sequence = 0;
	/** A new page request supersedes the last one even while it waits for a save. */
	#openRequest = 0;
	/** The active navigation belongs to this load until the new article is shown. */
	#fetchingPage: number | null = null;
	/** Checks against the disk, one after the other. */
	#diskCheck: Promise<void> = Promise.resolve();
	#properties: ArticleProperties | null = null;
	#propertiesValid = true;
	#propertiesError: string | null = null;
	#state: SaveState['kind'] = 'loading';
	/**
	 * The last change on disk merged in: the body as it then was in the editor, and that body without what came in
	 * (as the author had it, with the conflicts as chosen); for reviewIncoming() to show what came in.
	 */
	#incoming: { body: string; without: string; count: number } | null = null;
	/** The conflicts of a change on disk being chosen on, and what is done once they are: saving waits for it. */
	#deciding: Promise<void> | null = null;
	/**
	 * 实时协同: the body is shared with the other pages open on it (collab/, wiring/live-collab.ts), kept by the server
	 * while they are; null when it is not. `scribe`: this page writes the body back, when the server asks (collabStore).
	 * The others save only the properties typed in them: the body as on disk, theirs.
	 */
	#collab: { scribe: boolean } | null = null;
	/** The invitation room is the sole writer. Only frontmatter remains in the local autosaver. */
	#sharing?: NativeSharing & {
		prefix: string; typed: string; sending?: string; body: string; crlf: boolean;
		remote?: { prefix: string; properties: ArticleProperties; revision?: string };
	};

	constructor(api: SessionApi, host: SessionHost, autosave: Omit<AutosaveOptions, 'save'> = {}) {
		this.#api = api;
		this.#host = host;
		this.#autosave = new Autosave({ ...autosave, save: () => this.#save() });
	}

	attachSharing(binding: NativeSharing): () => void {
		const { source, article, dirty } = this.current;
		const { body } = parseRetainNoteDocument(source);
		const typed = source.slice(0, body.start);
		// Reconnecting can replace the transport while a title draft is still pending.
		const prefix = dirty && article ? article.source.slice(0, parseRetainNoteDocument(article.source).body.start) : typed;
		this.#sequence++;
		this.#incoming = null;
		this.#autosave.cancel();
		this.invalidatePage(this.slug ?? undefined);
		const sharing = this.#sharing = { ...binding, prefix, typed, body: body.raw, crlf: source.includes('\r\n') };
		if (dirty) this.#autosave.changed();
		return () => {
			if (this.#sharing !== sharing) return;
			this.#autosave.cancel();
			this.#sharing = undefined;
			this.#sequence++;
		};
	}

	/** A room update can arrive between two keystrokes, even while an earlier title is being saved. */
	receiveSharing(body: string, prefix?: string, properties?: ArticleProperties, revision?: string): void {
		const sharing = this.#sharing;
		const article = this.current.article;
		if (!sharing || !article) return;
		const incoming = prefix ?? sharing.prefix;
		const pending = sharing.sending !== undefined || sharing.typed !== sharing.prefix || !this.#propertiesValid;
		const accepted = !pending || incoming === sharing.typed || incoming === sharing.sending;
		const retitled = !pending && incoming !== sharing.prefix && properties;
		if (!accepted && incoming !== sharing.prefix && properties) {
			sharing.remote = { prefix: incoming, properties, revision };
		} else if (accepted || incoming === sharing.prefix) sharing.remote = undefined;
		if (accepted) {
			sharing.prefix = incoming;
			if (!pending) sharing.typed = incoming;
		}
		sharing.body = sharing.crlf ? body.replace(/\n/gu, '\r\n') : body;
		const updated = {
			...article, bodyStamp: undefined, source: sharing.prefix + sharing.body,
			properties: accepted && properties ? properties : article.properties,
			revision: accepted ? revision ?? article.revision : article.revision,
		};
		this.#store.load(updated);
		if (sharing.typed !== sharing.prefix) this.#store.updateSource(sharing.typed + sharing.body);
		if (retitled) {
			this.#properties = retitled;
			this.#host.opened({ article: updated, properties: retitled });
		}
	}

	/** A disk event, or all pages after the connection was reset. Open edits are owned by ArticleStore. */
	invalidatePage(slug?: string): void {
		this.#recent.invalidate(slug);
	}

	get current(): ArticleSnapshot {
		return this.#store.current;
	}

	get slug(): string | null {
		return this.#store.current.article?.slug ?? null;
	}

	/** The source changed: edited, saved or loaded. */
	subscribe(listener: (snapshot: ArticleSnapshot) => void): () => void {
		return this.#store.subscribe(listener);
	}

	/**
	 * Opens another article, saving this one first. Unless `discard`, the
	 * author is asked before edits that could not be saved are dropped.
	 */
	/**
	 * The open article read again from disk, as it is there now (after a
	 * change the RetainNote made to it there: 并入上级页面). Unsaved edits are let go.
	 */
	async reload(): Promise<void> {
		const slug = this.slug;
		if (!slug || this.#sharing) return;
		if ((this.#state === 'reviewing' || this.#deciding) && !(await this.saveBeforeLeaving())) return;
		const sequence = ++this.#sequence;
		this.#setState({ kind: 'loading' });
		const article = await this.#api.getArticle(slug);
		if (sequence !== this.#sequence) return;
		await this.#present(article, sequence, true);
	}

	async open(slug: string, { discard = false } = {}): Promise<void> {
		const request = ++this.#openRequest;
		const protectedReview = this.#state === 'reviewing' || Boolean(this.#deciding);
		const stay = () => {
			if (request !== this.#openRequest || this.#fetchingPage !== this.#sequence) return;
			this.#fetchingPage = null;
			if (this.#state === 'loading') this.#setState({ kind: this.#store.current.dirty ? 'dirty' : 'loaded' });
		};
		if ((this.#state === 'reviewing' || this.#deciding) && !(await this.saveBeforeLeaving())) {
			stay();
			return;
		}
		if (this.slug === slug || ((!discard || this.#sharing) && !protectedReview && !(await this.saveBeforeLeaving()))) {
			stay();
			return;
		}
		if (request !== this.#openRequest) return;
		const beforeFetch = this.#store.current;
		const sequence = ++this.#sequence;
		this.#fetchingPage = sequence;
		this.#setState({ kind: 'loading' });
		if (this.slug) this.#leave(true);
		let article: ArticlePayload;
		try {
			const previous = this.#recent.get(slug);
			article = await this.#api.getArticle(slug, previous);
			// A file event may arrive while the metadata check is in flight.
			if (previous && article === previous && this.#recent.get(slug) !== previous) article = await this.#api.getArticle(slug);
		} catch (error) {
			if (request !== this.#openRequest || sequence !== this.#sequence) return;
			this.#fetchingPage = null;
			// The article open before stays open, as it was.
			this.#host.toast(t('打不开「{slug}」：{error}', { slug, error: error instanceof Error ? error.message : String(error) }));
			const { article: open, dirty } = this.#store.current;
			this.#setState(open ? { kind: dirty ? 'dirty' : 'loaded' } : { kind: 'failed', message: t('没有打开页面') });
			return;
		}
		if (request !== this.#openRequest || sequence !== this.#sequence) return;
		// Only the version present before the fetch could have been discarded (by the caller
		// or by confirmation). Drain later edits, including ones typed during a slow save.
		// On failure stay here: presenting the next article would cancel the retry.
		while (this.hasUnsavedEdits() && this.#store.current !== beforeFetch) {
			const pending = this.#store.current;
			const saved = await this.#autosave.flush();
			if (request !== this.#openRequest || sequence !== this.#sequence) return;
			if (!saved && this.#store.current === pending) {
				stay();
				return;
			}
		}
		this.#fetchingPage = null;
		await this.#present(article, sequence, false);
	}

	/** The editor's Markdown, after an edit (on a page of 实时协同, the others' too: the body as it is shared). */
	editBody(markdown: string): void {
		if (this.#sharing) return this.#sharing.changed(markdown);
		const { article, source } = this.#store.current;
		if (!article) return;
		const merged = mergeMarkdownBody(parseRetainNoteDocument(article.source).body.raw, markdown);
		const next = replaceRetainNoteDocumentBody(parseRetainNoteDocument(source), merged.body);
		this.#store.updateSource(next);
		this.#host.roundtrip(article.source === next);
		this.#noteEdit('body');
	}

	/** 实时协同 on this page (`scribe`: this page writes the body back), or off (null): saved as any page from then on. */
	setCollab(collab: { scribe: boolean } | null): void {
		const was = this.#collab;
		this.#collab = collab;
		if (!collab && was && this.#store.current.dirty) this.#noteEdit('body');
	}

	get collab(): { scribe: boolean } | null {
		return this.#collab;
	}

	/** The scribe told to write the body back (the server's `store`, a while after the edits stopped). Whether it is. */
	collabStore(): Promise<boolean> {
		if (!this.#collab?.scribe) return Promise.resolve(true);
		this.#host.settle();
		return this.#autosave.flush();
	}

	/**
	 * The editor drawn again on what it holds: its blocks are others now (a
	 * block's plugin was loaded again). The edits not yet reported are
	 * taken first; nothing is lost, nothing saved.
	 */
	async remount(): Promise<void> {
		if (this.#sharing) return;
		const { article } = this.#store.current;
		if (!article) return;
		const sequence = this.#sequence;
		this.#host.settle();
		const body = parseRetainNoteDocument(this.#store.current.source).body.raw;
		try {
			const markdown = await this.#host.mount(article, body, true);
			// Shared (实时协同, maybe joined just now): what the editor shows is the shared body.
			if (this.#collab && sequence === this.#sequence) this.editBody(markdown);
		} catch (error) {
			if (sequence !== this.#sequence) return;
			this.#setState({ kind: 'unshown', message: t('编辑器没能显示正文：{error}', { error: error instanceof Error ? error.message : String(error) }) });
		}
	}

	/** The properties as typed. Why they cannot be saved, or null. */
	editProperties(properties: ArticleProperties): string | null {
		const { article, source } = this.#store.current;
		if (!article) return null;
		try {
			const next = updateRetainNoteFrontmatter(source, properties);
			if (this.#sharing) this.#sharing.typed = next.slice(0, parseRetainNoteDocument(next).body.start);
			this.#store.updateSource(next);
		} catch (error) {
			this.#propertiesValid = false;
			const message = error instanceof Error ? error.message : t('页面属性无效');
			this.#propertiesError = message;
			this.#setState({ kind: 'blocked', message });
			return message;
		}
		this.#properties = properties;
		this.#propertiesValid = true;
		this.#propertiesError = null;
		this.#host.retitled(properties.title || article.slug);
		this.#noteEdit('properties');
		return null;
	}

	/** Saves now. Whether everything is saved. */
	async flush(): Promise<boolean> {
		this.#host.settle();
		const sharing = this.#sharing;
		if (!sharing) return this.#autosave.flush();
		if (!this.#propertiesValid || !(await this.#autosave.flush()) || sharing !== this.#sharing) return false;
		return await sharing.flush() && sharing === this.#sharing && !this.current.dirty && this.#propertiesValid;
	}

	/**
	 * Whether there are edits not yet saved, including the ones just typed. On a page of 实时协同 the body is kept by the
	 * server meanwhile: only the scribe's is this page's to write, the others' only their properties.
	 */
	hasUnsavedEdits(): boolean {
		this.#host.settle();
		return this.#unsaved();
	}

	#unsaved(): boolean {
		if (this.#sharing) return this.#sharing.dirty() || this.current.dirty || !this.#propertiesValid;
		const { article, source, dirty } = this.#store.current;
		if (!this.#collab || !dirty || !article) return dirty;
		return this.#collab.scribe || withBodyOf(source, article.source) !== article.source;
	}

	/** Before the author leaves this article: saves it, or asks to let the edits go if it cannot. */
	async saveBeforeLeaving(): Promise<boolean> {
		if (this.#host.closeSharing && !await this.#host.closeSharing()) return false;
		this.#host.settle();
		// A review's accepted changes do not enter the session until its last item is decided.
		if (this.#state === 'reviewing' && !this.#deciding) {
			this.#host.toast(t('请先完成当前改动审阅，再切换页面；已接受的内容会保留在当前页面。'));
			return false;
		}
		// Keep the current page and conflict controls in place until every conflict has an explicit choice.
		while (this.#deciding) await this.#deciding;
		if (!this.hasUnsavedEdits() || (await this.#autosave.flush())) return true;
		return this.#host.confirm(t('当前页面没能保存，切换后未保存的改动会丢失。确定吗？'));
	}

	/** Saves a molecule's view, after the text, on the revision that leaves. */
	async saveView(key: string, format: string, view: number[], display?: unknown): Promise<void> {
		if (!await this.flush()) throw new Error(t('请先保存当前页面'));
		const { article, revision } = this.#store.current;
		if (!article) throw new Error(t('页面尚未载入'));
		const result = await trackWrite(() => this.#api.saveMoleculeView(article.slug, key, format, view, revision, display));
		this.#store.updateRevision(result.revision, result.chemistryViews);
	}

	/**
	 * A file the article uses was renamed or moved. When the server rewrote
	 * `index.md` to follow it, or unsaved text names it, the article is shown
	 * again: what was saved as it now is on disk, and unsaved edits kept as
	 * edits, their references pointed at the new name the same way.
	 */
	async fileMoved(from: string, to: string, rewritten: boolean): Promise<void> {
		const current = this.#store.current;
		if (!current.article || this.#sharing) return;
		const edited = rewriteMovedReferences(current.source, from, to);
		if (!rewritten && edited.changed === 0) return;
		const properties = this.#properties ?? current.article.properties;
		const sequence = ++this.#sequence;
		const article = await this.#api.getArticle(current.article.slug);
		if (sequence !== this.#sequence) return;
		await this.#present(article, sequence, true, current.dirty ? { source: edited.source, properties } : undefined);
	}

	/**
	 * Brings back an earlier version's body: the editor shows how it differs
	 * from what is there now, each difference to take or leave, as a change
	 * on disk is reviewed. What is there now is kept in the history first.
	 */
	async restoreVersion(source: string): Promise<void> {
		this.#host.settle();
		const { article, source: now } = this.#store.current;
		if (!article) return;
		const body = parseRetainNoteDocument(source).body.raw;
		if (body === parseRetainNoteDocument(now).body.raw) {
			this.#host.toast(t('正文和这个版本一样，没有要恢复的'));
			return;
		}
		if (!(await this.#keep(article.slug, [[now, 'before-restore']]))) return;
		if (this.#collab || this.#sharing) {
			await this.#applyShared(body);
			return;
		}
		const sequence = ++this.#sequence;
		this.#autosave.cancel();
		this.#setState({ kind: 'reviewing' });
		const markdown = await this.#host.review(article, body, 'history');
		if (sequence !== this.#sequence) return;
		this.#setState({ kind: this.#store.current.dirty ? 'dirty' : 'loaded' });
		// What was taken is an edit, saved as any other.
		this.editBody(markdown);
	}

	/**
	 * What the AI in the editor proposes for the body: shown as the differences to take or leave, where they are, as a
	 * change on disk is reviewed; what is taken is an edit, saved as any other.
	 */
	async reviewProposal(body: string, expectedSource?: string, previewShared?: (body: string) => Promise<boolean>): Promise<void> {
		this.#host.settle();
		const { article, source: now } = this.#store.current;
		if (!article) return;
		if (expectedSource !== undefined && now !== expectedSource) throw new Error(t('AI 写的时候页面改过了：再选一次，重新问'));
		if (body.trim() === parseRetainNoteDocument(now).body.raw.trim()) {
			this.#host.toast(t('AI 写的和原来一样'));
			return;
		}
		if (this.#collab || this.#sharing) {
			const sequence = this.#sequence;
			const accept = previewShared ? await previewShared(body) : this.#host.confirm(t('将 AI 改写应用到实时协同页面？'));
			if (!accept) return;
			this.#host.settle();
			if ((!this.#collab && !this.#sharing) || sequence !== this.#sequence || this.#store.current.source !== now || this.slug !== article.slug) {
				throw new Error(t('预览时协同页面已变化，请重新改写'));
			}
			await this.#applyShared(body);
			return;
		}
		const sequence = ++this.#sequence;
		this.#autosave.cancel();
		this.#setState({ kind: 'reviewing' });
		const markdown = await this.#host.review(article, body, 'ai');
		if (sequence !== this.#sequence) return;
		this.#setState({ kind: this.#store.current.dirty ? 'dirty' : 'loaded' });
		this.editBody(markdown);
	}

	/**
	 * These files of the open article changed on disk (paths in its folder). `lookOver`: what the AI changed in its turn,
	 * just over: what came in is shown for review at once, not only offered (查看).
	 */
	changedOnDisk(paths: string[], { lookOver = false } = {}): void {
		const slug = this.slug;
		if (this.#sharing || !slug || !paths.some((path) => ARTICLE_TEXT_FILES.includes(path))) return;
		this.#checkDisk(slug, undefined, lookOver);
	}

	/**
	 * A body put in on a page of 实时协同, as one edit (⌘Z takes it back), not reviewed change by change: a review takes
	 * the differences out of the editor while it is open (Milkdown's diff holds back every other change meanwhile, the
	 * others' too), and the editor's body is shared.
	 */
	async #applyShared(body: string): Promise<void> {
		this.editBody(await this.#host.apply(body));
		this.#host.toast(t('实时协同的页面不逐处审阅：已改好，⌘Z 能撤回'));
	}

	/**
	 * What the last change on disk brought in (merged into the editor already), reviewed: the editor shows the body
	 * without it, each change to accept (keep) or reject (take out). What was typed since stays as typed.
	 */
	async reviewIncoming(): Promise<void> {
		this.#host.settle();
		const incoming = this.#incoming;
		const { article, source } = this.#store.current;
		// Conflicts being chosen on first: what came in is looked at after.
		if (!incoming || !article || this.#deciding) return;
		const now = parseRetainNoteDocument(source).body.raw;
		// Typed since: what came in taken out of what is there now; where the author changed what came in, theirs stays.
		const without = now === incoming.body ? incoming.without : mergeMarkdown(incoming.body, now, incoming.without).result();
		if (without === now) {
			this.#incoming = null;
			this.#host.toast(t('没有要查看的改动了'));
			return;
		}
		const sequence = ++this.#sequence;
		this.#autosave.cancel();
		this.#setState({ kind: 'reviewing' });
		await this.#host.apply(without, { undoable: false });
		if (sequence !== this.#sequence) return;
		const markdown = await this.#host.review(article, now, 'disk');
		if (sequence !== this.#sequence) return;
		this.#incoming = null;
		this.#setState({ kind: this.#store.current.dirty ? 'dirty' : 'saved' });
		// What was rejected is an edit, saved over the version on disk.
		this.editBody(markdown);
	}

	/**
	 * Puts a loaded article in the editor. `edited` is unsaved text to keep
	 * instead of what is on disk, with the properties typed for it.
	 */
	async #present(
		article: ArticlePayload,
		sequence: number,
		again: boolean,
		edited?: { source: string; properties: ArticleProperties },
	): Promise<void> {
		this.#leave(false);
		this.#recent.keep(article);
		const source = edited?.source ?? article.source;
		const properties = edited?.properties ?? article.properties;
		// Conflicts of the article shown before, still to choose on: over (it is not shown any more).
		this.#host.stopResolving();
		this.#incoming = null;
		this.#store.load(article);
		this.#store.updateSource(source);
		this.#properties = properties;
		this.#propertiesValid = true;
		this.#propertiesError = null;
		this.#autosave.cancel();
		// The properties shown are this article's before its body is: what is
		// typed in them belongs to it, even should the body fail to show.
		this.#host.opened({ article, properties });
		const original = parseRetainNoteDocument(source);
		let markdown: string;
		try {
			markdown = await this.#host.mount(article, original.body.raw, again);
		} catch (error) {
			if (sequence !== this.#sequence) return;
			this.#setState({ kind: 'unshown', message: t('编辑器没能显示正文：{error}', { error: error instanceof Error ? error.message : String(error) }) });
			return;
		}
		if (sequence !== this.#sequence) return;
		const normalized = replaceRetainNoteDocumentBody(original, mergeMarkdownBody(original.body.raw, markdown).body);
		this.#host.roundtrip(source === normalized);
		this.#setState({ kind: 'loaded' });
		// Shared (实时协同): what the editor shows is the shared body, which may hold edits not written yet.
		if (this.#collab) this.editBody(markdown);
		else this.#noteEdit();
	}

	/**
	 * After an edit: unsaved text is saved shortly, by itself. On a page of 实时协同 the body is not: the scribe writes it
	 * when the server asks (collabStore); the properties typed are saved as ever.
	 */
	#noteEdit(kind: 'body' | 'properties' = 'body'): void {
		// Conflicts being chosen on: under review till they are, saved after.
		if (this.#deciding) return;
		if (this.#collab && kind === 'body') {
			if (this.#state === 'dirty' && !this.#unsaved()) this.#setState({ kind: 'saved' });
			return;
		}
		if (this.#store.current.dirty) {
			if (this.#state !== 'saving') {
				if (!this.#propertiesValid) this.#setState({ kind: 'blocked', message: this.#propertiesError ?? t('页面属性无效') });
				else this.#setState({ kind: 'dirty' });
			}
			this.#autosave.changed();
		} else if (this.#state === 'dirty' || this.#state === 'blocked') {
			this.#setState({ kind: 'saved' });
		}
	}

	/** One save, as autosave runs it. */
	async #save(): Promise<SaveOutcome> {
		const { article, revision, dirty } = this.#store.current;
		let { source } = this.#store.current;
		if (!article || !dirty) return 'saved';
		// Conflicts with the disk being chosen on: saved once they are.
		if (!this.#propertiesValid || this.#deciding) return 'held';
		const sharing = this.#sharing;
		if (sharing) {
			const properties = this.#properties ?? article.properties;
			const next = sharing.typed;
			this.#setState({ kind: 'saving' });
			sharing.sending = next;
			try {
				const saved = await trackWrite(() => sharing.saveProperties(sharing.prefix, next));
				if (sharing !== this.#sharing) return 'held';
				if (!saved) {
					this.#setState({ kind: 'blocked', message: t('共享页面属性未保存，请检查连接和其他人的改动') });
					if (sharing.remote) {
						this.#host.toast(t('其他窗口也改了页面属性，已保留你的修改。'), {
							label: t('采用对方属性'),
							run: () => {
								const remote = sharing.remote;
								if (this.#sharing !== sharing || !remote || sharing.sending || !this.#propertiesValid) return;
								const fields = changedProperties(this.#properties ?? properties, remote.properties);
								const message = t('采用对方属性将放弃本地未保存的修改（{fields}），保留正文。继续吗？', {
									fields: fields.join('、') || t('页面属性'),
								});
								if (!this.#host.confirm(message)) return;
								this.#autosave.cancel();
								sharing.typed = sharing.prefix;
								this.receiveSharing(sharing.body.replace(/\r\n/gu, '\n'), remote.prefix, remote.properties, remote.revision);
								this.#setState({ kind: 'saved' });
							},
						});
					}
					return 'held';
				}
				sharing.prefix = next;
				this.#store.markSaved(this.current.revision, next + sharing.body, properties);
				this.#host.saved(article.slug, properties, []);
				const more = sharing.typed !== next;
				this.#setState({ kind: more ? 'dirty' : 'saved' });
				return more ? 'more' : 'saved';
			} catch (error) {
				this.#setState({ kind: 'failed', message: error instanceof Error ? error.message : t('保存失败') });
				return 'failed';
			} finally {
				sharing.sending = undefined;
			}
		}
		const collab = this.#collab;
		// 实时协同, not the scribe: the properties typed here, on the body as on disk (the shared body is the scribe's to write).
		if (collab && !collab.scribe) {
			source = withBodyOf(source, article.source);
			if (source === article.source) return 'saved';
		}
		const properties = this.#properties ?? article.properties;
		this.#setState({ kind: 'saving' });
		try {
			const result = await trackWrite(() => this.#api.saveArticle(article.slug, source, revision, {
				expectedIdentity: article.pageIdentity, collab: collab?.scribe,
			}));
			if (this.slug !== article.slug) return 'saved';
			this.#store.markSaved(result.revision, source, properties);
			this.#host.saved(article.slug, properties, result.problems ?? []);
			if (this.#unsaved()) {
				this.#setState({ kind: 'dirty' });
				return 'more';
			}
			this.#host.roundtrip(true);
			this.#setState({ kind: 'saved' });
			return 'saved';
		} catch (error) {
			if (error instanceof Error && 'code' in error && error.code === 'page-replaced') {
				this.#setState({ kind: 'blocked', message: error.message });
				return 'held';
			}
			if (this.#api.isConflict(error)) {
				this.#setState({ kind: 'conflict' });
				// The author decides between the two versions; saving goes on after.
				this.#checkDisk(article.slug, () => this.#autosave.resume());
				return 'conflict';
			}
			this.#setState({ kind: 'failed', message: error instanceof Error ? error.message : t('保存失败') });
			return 'failed';
		}
	}

	#checkDisk(slug: string, then?: () => void, lookOver = false): void {
		this.#diskCheck = this.#diskCheck
			.then(() => this.#compareWithDisk(slug, lookOver))
			.catch(() => {})
			.then(() => then?.());
	}

	/**
	 * Keeps these versions in the history, each unless it is what is on disk
	 * now (`except`). Whether they all were; the author is told when not.
	 */
	async #keep(slug: string, versions: [string, HistoryReason][], except?: string): Promise<boolean> {
		try {
			for (const [source, reason] of versions) {
				if (source !== except) await this.#api.keepVersion(slug, source, reason);
			}
			return true;
		} catch (error) {
			this.#host.toast(t('没能存下历史版本：{error}', { error: error instanceof Error ? error.message : String(error) }));
			return false;
		}
	}

	/**
	 * The article may have changed on disk (the terminal, an AI, another editor). The version on disk becomes the
	 * saved one, and it is merged with what the editor shows (three ways, from the version last loaded or saved): what
	 * only the disk changed comes into the editor, the author's unsaved edits stay; where both changed the same block
	 * differently, the author chooses. Nothing is lost whatever they choose: what was saved before, and edits not yet
	 * saved, are kept in the history first.
	 */
	async #compareWithDisk(slug: string, lookOver: boolean): Promise<void> {
		// The RetainNote's own writes are not someone else's changes.
		await writesSettled();
		if (this.#sharing || this.slug !== slug) return;
		// What was just typed counts as unsaved.
		this.#host.settle();
		const sequence = this.#sequence;
		// The watcher may be reporting a change that the open request already read.
		// Only revalidate the last clean response. Local saves invalidate its stamp.
		const mounted = this.#store.current.article;
		const article = await this.#api.getArticle(slug, mounted?.bodyStamp ? mounted : undefined);
		const current = this.#store.current;
		if (sequence !== this.#sequence || this.slug !== slug || !current.article) return;
		if (article === mounted && current.article !== mounted) return;
		if (article.pageIdentity && current.article.pageIdentity && article.pageIdentity !== current.article.pageIdentity) {
			this.invalidatePage(slug);
			const message = t('同名页面已被替换，请先保留改动，再打开新页面');
			if (this.#collab || this.#deciding || this.#state === 'reviewing') {
				this.#host.toast(message);
				return;
			}
			// Account for typing during the read. A replacement must never silently take over a draft.
			if (this.hasUnsavedEdits()) {
				this.#setState({ kind: 'blocked', message });
				return;
			}
			await this.#present(article, ++this.#sequence, true);
			return;
		}
		this.#recent.keep(article);
		if (article.revision === current.revision) return;
		// 实时协同: the shared body written back by a scribe (it is in the editor already), or, on a page that is not the
		// scribe, anything: the scribe merges a change from outside into the shared body, which brings it here.
		if (this.#collab && (article.writer?.collab || !this.#collab.scribe)) {
			this.#followShared(article);
			return;
		}
		const kept: [string, HistoryReason][] = [[current.article.source, 'before-change']];
		if (current.dirty) kept.push([current.source, 'unsaved']);
		await this.#keep(slug, kept, article.source);
		if (sequence !== this.#sequence || this.slug !== slug) return;
		// Not waited for: the author chooses when they will, and a later change on disk (an AI writing on) is merged
		// meanwhile, taking over this one.
		void this.#merge(article, current.article.source, this.#store.current.source, ++this.#sequence, {
			lookOver,
			from: writtenElsewhere(article, this.#api.page),
			// Against what was saved: properties typed and not yet saved are the author's, not the disk's.
			properties: changedProperties(current.article.properties, article.properties),
		});
	}

	/**
	 * 实时协同: the page on disk taken as the one saved, the body kept as the editor shows it (the shared one), the
	 * properties typed here and not saved yet kept too; those changed on disk shown.
	 */
	#followShared(article: ArticlePayload): void {
		const current = this.#store.current;
		const typed = current.article !== null && withBodyOf(current.source, current.article.source) !== current.article.source;
		const before = this.#properties ?? current.article?.properties ?? article.properties;
		this.#store.load(article);
		const body = parseRetainNoteDocument(current.source).body.raw;
		this.#store.updateSource(replaceRetainNoteDocumentBody(parseRetainNoteDocument(typed ? current.source : article.source), body));
		if (!typed) {
			this.#properties = article.properties;
			if (changedProperties(before, article.properties).length) this.#host.opened({ article, properties: article.properties });
		}
		this.#setState({ kind: this.#unsaved() ? 'dirty' : 'saved' });
		if (typed) this.#autosave.changed();
	}

	/**
	 * The version on disk becomes the saved one, merged with `mine` (what the editor shows) from `base` (what was last
	 * loaded or saved); the merge is put in the editor, an edit saved as any other. The author is told what came in
	 * (查看: what it was), which properties changed on disk, and, when something of theirs was not kept, that it is in
	 * the history.
	 */
	async #merge(article: ArticlePayload, base: string, mine: string, sequence: number, told: { lookOver: boolean; from?: string | null; properties: string[] }): Promise<void> {
		const merge = mergeSources(base, mine, article.source);
		// Conflicts of a change before, still to choose on: this one takes over (the author's side of them is in `mine`).
		this.#host.stopResolving();
		const typed = this.#properties;
		this.#store.load(article);
		// The merged article (the properties of the side that changed them) is what is edited from now on.
		this.#store.updateSource(merge.source());
		// The author's properties typed and not saved stay theirs, unless the disk changed them too.
		const properties = merge.properties === 'mine' && typed ? typed : article.properties;
		this.#properties = properties;
		this.#propertiesValid = true;
		this.#propertiesError = null;
		this.#autosave.cancel();
		this.#host.opened({ article, properties });
		const shown = parseRetainNoteDocument(mine).body.raw;
		const bodyNow = () => parseRetainNoteDocument(this.#store.current.source).body.raw;
		let choices: Choice[] = [];
		if (merge.conflicts.length) {
			let done!: () => void;
			const deciding = new Promise<void>((resolve) => { done = resolve; });
			this.#deciding = deciding;
			try {
				// What only one side changed, in place at once; the author's where both did, till they choose.
				this.#setState({ kind: 'reviewing' });
				const merged = merge.result();
				if (merged !== shown) this.editBody(await this.#host.apply(merged));
				if (sequence !== this.#sequence) return;
				const applied = bodyNow();
				choices = await this.#host.resolve(article, merge.conflicts, told.from ?? null);
				if (sequence !== this.#sequence) return;
				this.#host.settle();
				const now = bodyNow();
				const chosen = merge.result(choices);
				// Typed meanwhile: kept, the choices put round it; where both are in one block, both stay.
				const again = now === applied ? null : mergeMarkdown(applied, now, chosen);
				this.editBody(await this.#host.apply(again ? again.result(again.conflicts.map(() => 'both')) : chosen));
			} finally {
				if (this.#deciding === deciding) this.#deciding = null;
				done();
			}
			if (sequence !== this.#sequence) return;
		} else {
			const merged = merge.result();
			if (merged !== shown) {
				this.editBody(await this.#host.apply(merged));
				if (sequence !== this.#sequence) return;
			}
		}
		this.#setState({ kind: this.#store.current.dirty ? 'dirty' : 'saved' });
		this.#noteEdit();
		// What came in, with what came in before and was not looked at yet (an AI writing on, bit by bit): together. Not
		// another window's or device's (the author's own, elsewhere): merged, said, nothing to look over.
		const before = this.#incoming;
		// Shared (实时协同): not looked over change by change (a review takes them out of the shared body meanwhile).
		const shared = this.#collab !== null;
		if (merge.incoming && !told.from && !shared) {
			const without = merge.withoutIncoming(choices);
			this.#incoming = {
				body: bodyNow(),
				without: before ? mergeMarkdown(before.body, without, before.without).result() : without,
				count: (before?.count ?? 0) + merge.incoming,
			};
		}
		const lost = merge.properties === 'theirs-over-mine' || choices.includes('theirs');
		const notes = [
			...(told.properties.length ? [told.from ? t('{who}改了{properties}', { who: told.from, properties: told.properties.join('、') }) : t('磁盘上改了{properties}', { properties: told.properties.join('、') })] : []),
			...(lost ? [t('你没保存的版本已存进「历史版本」')] : []),
		];
		if (merge.incoming && told.from) {
			this.#host.toast([t('{who}改了这一页，已合进来', { who: told.from }), ...notes].join('；'));
		} else if (merge.incoming && shared) {
			this.#host.toast([t('已合并磁盘上的改动（{count} 处）', { count: merge.incoming }), ...notes].join('；'));
		} else if (merge.incoming && told.lookOver) {
			if (notes.length) this.#host.toast(notes.join('；'));
			await this.reviewIncoming();
		} else if (merge.incoming) {
			const count = this.#incoming!.count;
			this.#host.toast([t('已合并磁盘上的改动（{count} 处）', { count }), ...notes].join('；'), { label: t('查看'), run: () => void this.reviewIncoming() });
		} else if (notes.length) this.#host.toast(notes.join('；'));
	}

	#leave(leaving: boolean, stays = false): void {
		if (this.#leaving === leaving) return;
		this.#leaving = leaving;
		this.#host.leaving?.(leaving, stays);
	}

	#setState(state: SaveState): void {
		if (state.kind !== 'loading') this.#leave(false, true);
		this.#state = state.kind;
		this.#host.saveState(state);
	}
}

/** `source` with the body of `bodyFrom` (its properties, another's body). */
function withBodyOf(source: string, bodyFrom: string): string {
	return replaceRetainNoteDocumentBody(parseRetainNoteDocument(source), parseRetainNoteDocument(bodyFrom).body.raw);
}

/**
 * Who wrote `article` as it is now, when it was another RetainNote page than `page` (server/articles/last-writers.mjs):
 * another device's name (「iPad 」), or another window here; null when it was this page, or something outside (an AI,
 * the terminal, Finder), or the server cannot tell.
 */
export function writtenElsewhere(article: ArticlePayload, page: string | undefined): string | null {
	const writer = article.writer;
	if (!writer || !page || !writer.client || writer.client === page) return null;
	return writer.device ? t('{device} 上', { device: writer.device }) : t('另一个窗口里');
}
