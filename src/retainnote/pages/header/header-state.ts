import { createStore, type Store } from '../../common/store.ts';
import type { ArticleProperties } from '../../types.ts';
import type { Column, DatabaseConfig } from '@blog/database/config.ts';

/** What the page header needs from the RetainNote around it. */
export type PageHeaderHost = {
	/** The properties as typed. Why they cannot be saved, or null. */
	changed(properties: ArticleProperties): string | null;
	/** 发布 was pressed: whether the article may be published (the check before it). */
	mayPublish(): Promise<boolean>;
	/** 发布 or 撤回 was pressed, and the new draft state taken: save it now. */
	publish(): void;
	/**
	 * On to the body from the title: ↓, to its first block; Enter (`newBlock`), to a new block at its top, as Notion
	 * has it, with what was after the caret in the title (`text`).
	 */
	leaveTitle(newBlock?: boolean, text?: string): void;
	/** Where to load a file the article names (`./img/cover.jpg`) from. */
	fileUrl(src: string): string;
	/** The article's pictures, as the article names them: `./img/plot.png`. */
	pictures(): Promise<string[]>;
	/** Puts a picture into the article's img/; how the article names it. */
	upload(file: File): Promise<string>;
	/** Downloads a picture on the web (its address) into the article's img/; how the article names it. */
	webPicture(url: string): Promise<string>;
	/** A choice more for a column of the database `database` (its page); its settings now. */
	addDatabaseOption?(database: string, column: string, option: string): Promise<DatabaseConfig>;
	/** A page of the path in the header opened (the pages the open one is under). */
	openPage(slug: string): void;
	/** The pages under one, for the menu after its name in the path. */
	pagesUnder(slug: string): Array<{ slug: string; title: string }>;
};

/** What the page header shows (PageHeader.tsx draws it). */
export type HeaderState = {
	/** An article's properties to edit; none yet: the fields wait, disabled. */
	properties: (Required<Omit<ArticleProperties, 'parent' | 'type'>> & Pick<ArticleProperties, 'type'>) | null;
	/** Why the blog could not build the properties as saved, from the server. */
	problems: string[];
	/** Why the properties as typed cannot be saved. */
	typedError: string | null;
	/** The tags other articles use, offered while typing one. */
	knownTags: string[];
	/** Counted each time an article is shown: what was added for the one before (an empty property) is let go. */
	shownAt: number;
	/** The database the article is a row of (the page it is under has one): its columns shown among its properties. */
	database: { slug: string; config: DatabaseConfig } | null;
};

const initial: HeaderState = { properties: null, problems: [], typedError: null, knownTags: [], shownAt: 0, database: null };

/** The page header's state, and what changes it: each change handed to the RetainNote (`host.changed`) as it is made. */
export function createHeaderState(host: PageHeaderHost) {
	const store: Store<HeaderState> = createStore(initial);
	const get = store.get;

	/** The properties changed by `change`, handed over; false (and nothing kept) when they cannot be saved. */
	function edit(change: Partial<ArticleProperties>, keepIfRefused = true): boolean {
		const now = get().properties;
		if (!now) return false;
		const next = { ...now, ...change };
		// As typed in the fields; handed over without the spaces at either end of the title and the description.
		const problem = host.changed({ ...next, title: next.title.trim(), description: next.description.trim() });
		if (problem && !keepIfRefused) {
			store.set({ typedError: problem });
			return false;
		}
		store.set({ properties: next, typedError: problem });
		return !problem;
	}

	const actions = {
		edit: (change: Partial<ArticleProperties>) => void edit(change),
		host,
		/** A choice typed in a row's page not among its column's: one of them, in the database's page. */
		addOption(column: Column, option: string): void {
			const database = get().database;
			if (!database || !host.addDatabaseOption) return;
			void host.addDatabaseOption(database.slug, column.name, option).then(
				(config) => get().database?.slug === database.slug && store.set({ database: { slug: database.slug, config } }),
				() => {},
			);
		},
		/** 发布 or 撤回; to publish, the check before it first. */
		async togglePublished(): Promise<void> {
			const now = get().properties;
			if (!now) return;
			if (now.draft && !(await host.mayPublish())) return;
			if (edit({ draft: !now.draft }, false)) host.publish();
		},
	};

	/** What the RetainNote around it asks of the page header. */
	const api = {
		/** An article's properties, ready to edit, and what is wrong with them as saved. */
		show(properties: ArticleProperties, saved: string[] = []): void {
			store.set({
				properties: { title: properties.title, description: properties.description, pubDate: properties.pubDate, tags: [...properties.tags], draft: properties.draft, icon: properties.icon ?? '', cover: properties.cover ?? '', coverY: properties.coverY ?? 50, kind: properties.kind ?? 'post', wide: properties.wide ?? false, numbered: properties.numbered ?? false, props: { ...(properties.props ?? {}) }, ...(properties.type ? { type: properties.type } : {}) },
				problems: saved,
				// Which database it is a row of: told next (showDatabase), once read.
				database: null,
				typedError: null,
				shownAt: get().shownAt + 1,
			});
		},
		/** The database the article shown is a row of, or none. */
		showDatabase(database: { slug: string; config: DatabaseConfig } | null): void {
			store.set({ database });
		},
		/** What is wrong with the properties now saved; an empty list when nothing is. */
		showProblems(saved: string[]): void {
			if (saved.join('\n') !== get().problems.join('\n')) store.set({ problems: saved });
		},
		/** The tags other articles use, offered while typing one. */
		knowTags(all: string[]): void {
			store.set({ knownTags: [...new Set(all)].sort((a, b) => a.localeCompare(b, 'zh-CN')) });
		},
		/** Whether the page uses the full width. */
		isWide: (): boolean => get().properties?.wide ?? false,
		/** Whether the page's headings are numbered (标题编号). */
		isNumbered: (): boolean => get().properties?.numbered ?? false,
		/** Whether the page is a draft (not on the blog): 发布到博客 in its ⋯ menu, else 撤回发布. */
		isDraft: (): boolean => get().properties?.draft ?? true,
		/** 发布到博客 (the check before it first) or 撤回发布, from the page's ⋯ menu. */
		togglePublished: (): Promise<void> => actions.togglePublished(),
		/** The page to use the full width, or not; false when the properties cannot be saved now. */
		setWide: (value: boolean): boolean => edit({ wide: value }, false),
		/** The page's headings numbered, or not; false when the properties cannot be saved now. */
		setNumbered: (value: boolean): boolean => edit({ numbered: value }, false),
		/** A title given elsewhere (the page tree's, double-clicked): as if typed here; false when it cannot be saved now. */
		setTitle: (title: string): boolean => edit({ title }, false),
		/** The caret at the end of the title, from the start of the body. */
		focusTitle(): void {
			const title = document.querySelector<HTMLTextAreaElement>('#article-title-input');
			if (!title) return;
			title.focus();
			title.setSelectionRange(title.value.length, title.value.length);
		},
		/** The title selected, for a page just made: what is typed is its title. */
		selectTitle(): void {
			const title = document.querySelector<HTMLTextAreaElement>('#article-title-input');
			title?.focus();
			title?.select();
		},
	};

	return { store, actions, api };
}

export type HeaderActions = ReturnType<typeof createHeaderState>['actions'];
