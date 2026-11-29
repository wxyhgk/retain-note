type Article = { slug: string; title: string; source: string };

export type ArticleFile = { path: string; size: number | null; kind: string };

declare global {
	interface Window {
		retainnote: {
			article(): Promise<Article>;
			files: {
				list(): Promise<ArticleFile[]>;
				read(path: string): Promise<string>;
			};
			data: {
				readJson<T>(name: string): Promise<{ value: T; revision: string } | null>;
				writeJson(name: string, value: unknown, revision: string | null): Promise<{ revision: string }>;
			};
			openPage(slug: string, options?: { find?: string }): Promise<boolean>;
		};
	}
}

export const bridge = window.retainnote;
