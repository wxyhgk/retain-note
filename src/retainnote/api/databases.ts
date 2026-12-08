import type { DatabaseConfig } from '@blog/database/config.ts';
import { articleWriteRequest, jsonOptions, request } from './http.ts';

/** 数据库 (server/articles/databases.mjs): a database is a page (`type: database`), asked for by its folder name. */
const databaseUrl = (slug: string, rest = '') => `/api/retainnote/databases/${encodeURIComponent(slug)}${rest}`;

/** A database's rows: the pages under it, with their values. */
export function databaseRows(slug: string): Promise<{ rows: Array<{ slug: string; title: string; icon: string; props: Record<string, unknown> }> }> {
	return request(databaseUrl(slug));
}

/** One value of a row set (empty: taken out); what the column's kind kept of it. */
export function setDatabaseValue(row: string, column: string, type: string, value: unknown): Promise<{ value: unknown }> {
	return articleWriteRequest(`/api/retainnote/databases/rows/${encodeURIComponent(row)}`, jsonOptions('PUT', { column, type, value }));
}

/** Several values of a row set at once (a block pasted), one write; what each kept. */
export function setDatabaseValues(row: string, values: Array<{ column: string; type: string; value: unknown }>): Promise<{ values: unknown[] }> {
	return articleWriteRequest(`/api/retainnote/databases/rows/${encodeURIComponent(row)}`, jsonOptions('PUT', { values }));
}

/** A page's title set (a row's, a database's). */
export function setDatabaseTitle(row: string, title: string): Promise<{ title: string }> {
	return articleWriteRequest(`/api/retainnote/databases/rows/${encodeURIComponent(row)}`, jsonOptions('PUT', { title }));
}

/** A database: its settings, title and icon; null: that page is not one (or not there). */
export async function databaseInfo(slug: string): Promise<{ config: DatabaseConfig; title: string; icon: string } | null> {
	const found = await request<{ config: DatabaseConfig | null; title?: string; icon?: string }>(databaseUrl(slug, '/config'));
	return found.config ? { config: found.config, title: found.title ?? '', icon: found.icon ?? '' } : null;
}

/** The settings of a database; null: that page is not one. */
export async function databaseConfig(slug: string): Promise<DatabaseConfig | null> {
	return (await databaseInfo(slug))?.config ?? null;
}

/** A database's settings changed (from a page showing it). */
export async function setDatabaseConfig(slug: string, config: DatabaseConfig): Promise<DatabaseConfig> {
	return (await articleWriteRequest<{ config: DatabaseConfig }>(databaseUrl(slug, '/config'), jsonOptions('PUT', { config }))).config;
}

/** A choice more for a column of a database; its settings now. */
export async function addDatabaseOption(slug: string, column: string, option: string): Promise<DatabaseConfig> {
	return (await articleWriteRequest<{ config: DatabaseConfig }>(databaseUrl(slug, '/options'), jsonOptions('POST', { column, option }))).config;
}

/** A database made: a page of its own, under `parent` when given. Its folder name. */
export function createDatabase(title: string, parent = '', config: Partial<DatabaseConfig> = {}): Promise<{ slug: string }> {
	return articleWriteRequest('/api/retainnote/databases', jsonOptions('POST', { title, parent, config }));
}

/** A block from before databases were pages, in the page `page` (its text), made a database: its folder name. */
export function detachDatabase(page: string, text: string): Promise<{ slug: string; rows: string[] }> {
	return articleWriteRequest(databaseUrl(page, '/detach'), jsonOptions('POST', { text }));
}

/** A row made in a database: a page under it, of this title and these values, from a template when given. */
export function addDatabaseRow(database: string, row: { title?: string; props?: Record<string, unknown>; template?: string | null }): Promise<{ slug: string }> {
	return articleWriteRequest(databaseUrl(database, '/rows'), jsonOptions('POST', row));
}

/** What changes in every row of a database: columns renamed (old → new), taken away, of another kind; a choice renamed or taken away (`to` null). */
export type DatabaseColumnsChange = {
	renames?: Record<string, string>;
	removed?: string[];
	types?: Record<string, string>;
	values?: Array<{ column: string; from: string; to: string | null }>;
};

export function changeDatabaseColumns(database: string, change: DatabaseColumnsChange): Promise<{ changed: string[] }> {
	return articleWriteRequest(databaseUrl(database, '/columns'), jsonOptions('POST', change));
}

/** A cell of an AI column as the server is filling it (server/articles/ai-columns.mjs). */
export type AiCellState = 'queued' | 'running' | 'done' | 'error' | 'idle';
/** What the server says of a cell (its news, `event: ai-column`): `value` once written, `error` once failed. */
export type AiCellEvent = { database: string; column: string; row: string; state: AiCellState; value?: unknown; error?: string };
/** A database's AI columns: the cells being filled or that failed; whether there is a model to ask; how much of a row's text it reads. */
export type AiColumnStatus = {
	model: { ready: boolean; label: string; why: string | null };
	cells: Array<{ column: string; row: string; state: 'queued' | 'running' | 'error'; error?: string }>;
	bodyMost: number;
};

export function aiColumnStatus(slug: string): Promise<AiColumnStatus> {
	return request(databaseUrl(slug, '/ai-columns'));
}

/**
 * An AI column filled: the empty cells (填空白行), all of them (全部重新生成), or those of `rows`; `prompt`, its instruction
 * as typed now. How many rows it will fill (`more`: past the most a run fills).
 */
export function fillAiColumn(slug: string, asked: { column: string; prompt?: string; scope: 'empty' | 'all' | 'rows'; rows?: string[] }): Promise<{ count: number; more: number }> {
	return request(databaseUrl(slug, '/ai-columns/fill'), jsonOptions('POST', asked));
}

/** An AI column's filling stopped (the rows not begun dropped). */
export function cancelAiColumn(slug: string, column: string): Promise<{ cancelled: number }> {
	return request(databaseUrl(slug, '/ai-columns/cancel'), jsonOptions('POST', { column }));
}
