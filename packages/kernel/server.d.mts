import { Service, type Context } from '@deepseek-ai/cordis';

/**
 * `ctx.server`, the RetainNote's dev server (node.mjs `serverKernel`): what a
 * plugin's server.mjs may know of the RetainNote and do with its articles.
 */

/** The articles' folders, checked: a plugin never builds a path into them by hand. */
export type RetainNoteFiles = {
	/** The folder of an article (its name checked); it may not exist. */
	articleFolder(slug: string): string;
	/** A path inside `root`; throws (400) if the segments would leave it. */
	inside(root: string, ...segments: string[]): string;
	/** Writes a file whole or not at all (a temporary file renamed over it). */
	writeText(path: string, text: string): Promise<void>;
};

export type RetainNoteServer = {
	/** The project (this repository). */
	projectRoot: string;
	/** The articles' folder (blog/; the browser tests' copy when testing). */
	blogRoot: string;
	/** The RetainNote's settings (.retainnote-settings.json, kept out of git): a plugin keeps its own key in it. */
	settingsFile: string;
	/** Where a plugin keeps private state (`.retainnote-<name>.json`, kept out of git). */
	privateFile(name: string): string;
	/** The browser tests run this server: their own articles, nothing started for nothing. */
	testing: boolean;
	files: RetainNoteFiles;
	/** The active signed implementation for a registered computation program. */
	jobProgram?(original: import('@blog/compute/programs.mjs').JobProgram | null): import('@blog/compute/programs.mjs').JobProgram | null;
	/** The server's log. */
	logger: { info(message: string): void; warn(message: string): void };
	/**
	 * Tells the author something of itself, where they are (主动告诉你: at the Mac the page says it; away, their
	 * channels): sent once per `key`, as the RetainNote's settings say. None where nothing can be told (tests).
	 */
	notify?(notice: { kind: 'job' | 'ai-done' | 'ai-waiting' | 'automation' | 'brief' | 'found'; title: string; body?: string; key?: string | null; urgent?: boolean }): Promise<unknown>;
	/** An article's title (null when it has none, or is not there). */
	articleTitle?(slug: string): Promise<string | null>;
};

export type CapabilityPackage = {
	id: string;
	version: number;
	nodes?: Record<string,
		{ action: string } |
		{ read: string; write?: string; schema: Record<string, unknown>; select(result: any): unknown; input?(value: any): unknown }
	>;
	operations: Record<string, {
		description: string;
		access: 'read' | 'write';
		permission?: 'allow' | 'grant' | 'confirm';
		inputSchema: { type: 'object'; [key: string]: unknown };
		execute(args: Readonly<Record<string, unknown>>, context?: { signal?: AbortSignal; [key: string]: unknown }): unknown;
	}>;
};

export type CapabilityRegistrar = {
	register(definition: CapabilityPackage): () => void;
	registerAll?(definitions: CapabilityPackage[], owner: string): Array<(() => unknown) & { drain(): Promise<unknown> }>;
};

export declare class Capabilities extends Service {
	constructor(ctx: Context, registrar: CapabilityRegistrar);
	register(definition: CapabilityPackage): () => Promise<void>;
}

declare module '@deepseek-ai/cordis' {
	interface Context {
		server: RetainNoteServer;
		capabilities: Capabilities;
	}
}
