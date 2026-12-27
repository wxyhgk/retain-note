import { t } from '@blog/i18n/index.mjs';
import { parseRetainNoteDocument } from './parse.ts';
import type { ArticleProperties } from './types.ts';
import { yamlFields, type YamlField } from './yaml-fields.ts';

const EDITABLE_KEYS = ['title', 'description', 'pubDate', 'tags', 'draft'] as const;
type EditableKey = typeof EDITABLE_KEYS[number];
/** Properties a page may go without: written when set, taken out when emptied, left alone when not given. */
const OPTIONAL_KEYS = { icon: 'icon', cover: 'heroImage', kind: 'kind', wide: 'wide', numbered: 'numbered', parent: 'parent' } as const;
type OptionalKey = keyof typeof OPTIONAL_KEYS;

function encodedValue(key: string, value: unknown): string {
	if (key === 'draft') return value ? 'true' : 'false';
	// A map (a database row's values): JSON on one line, spaced, which YAML reads as it is.
	if (key === 'props' || key === 'retainpdf') return JSON.stringify(value, null, 1).replace(/\n\s*/gu, ' ');
	if (key === 'order' || key === 'heroImagePosition') return String(value);
	if (key === 'tags') return `[${(value as string[]).map((tag) => JSON.stringify(tag)).join(', ')}]`;
	return JSON.stringify(value);
}

/** The YAML cannot be told apart around `key`: nothing is written, rather than something lost. */
function unreadable(key: string): Error {
	return new Error(t('属性「{key}」附近的 YAML 读不懂，没有改动：请先在源码里改好', { key }));
}

/** The field `key`, to be written over or taken out; null when there is none. */
function fieldNamed(fields: YamlField[], key: string): YamlField | null {
	const field = fields.find((each) => each.name === key) ?? null;
	if (field?.unclear) throw unreadable(key);
	return field;
}

/** Takes a top-level field out, with what continues it. */
function removeYamlField(yaml: string, key: string): string {
	const fields = yamlFields(yaml);
	if (!fields) {
		if (new RegExp(`(?:^|[\\s{,"'])${key}["']?[ \\t]*(?::|$)`, 'mu').test(yaml)) throw unreadable(key);
		return yaml;
	}
	const field = fieldNamed(fields, key);
	if (!field) return yaml;
	let left = yaml.slice(field.end, field.next);
	const before = fields[fields.indexOf(field) - 1];
	// After block text, the blanks and the indented comment left would read as more of that text: the comment is put
	// at the start of its line, which ends the text.
	if (before?.blockText && yaml.slice(before.end, field.start).trim() === '' && (before.blockText === 'keep' ? /^\s/u : /^[\r\n]*[ \t]/u).test(left)) left = left.trimStart();
	return `${yaml.slice(0, field.start)}${left}${yaml.slice(field.next)}`;
}

/** A field set, its value as `written`; a new one put after the field `after` when there is one (where the cover's position goes), else last. */
function writeYamlField(yaml: string, key: string, written: string, defaultEol: string, after?: string): string {
	const fields = yamlFields(yaml);
	if (!fields) throw unreadable(key);
	const field = fieldNamed(fields, key);
	if (field) return `${yaml.slice(0, field.start)}${field.key} ${written}${field.comment ? ` ${field.comment}` : ''}${field.eol || defaultEol}${yaml.slice(field.end)}`;
	const previous = after === undefined ? undefined : fields.find((each) => each.name === after);
	const at = previous?.end ?? yaml.length;
	const eol = previous?.eol || defaultEol;
	const before = yaml.slice(0, at);
	return `${before}${before === '' || /[\r\n]$/u.test(before) ? '' : eol}${key}: ${written}${eol}${yaml.slice(at)}`;
}

function replaceYamlField(yaml: string, key: string, value: unknown, defaultEol: string, after?: string): string {
	return writeYamlField(yaml, key, encodedValue(key, value), defaultEol, after);
}

function validateProperties(properties: ArticleProperties): void {
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(properties.pubDate)) throw new Error(t('发布日期格式无效'));
	if (properties.tags.some((tag) => !tag.trim())) throw new Error(t('标签不能为空'));
}

/**
 * A top-level field the tree of pages keeps (`title:`, `parent:`, `order:`), or where a
 * clipped page is from (`source:`, `site:`), set, or taken out when empty; the
 * rest of the text byte for byte as it was (the tree's moves change nothing else).
 */
export function setFrontmatterField(source: string, key: 'title' | 'parent' | 'order' | 'database' | 'type' | 'source' | 'site' | 'retainnoteId' | 'retainnoteCreateDigest', value: string | number | null): string {
	const document = parseRetainNoteDocument(source);
	if (!document.frontmatter) throw new Error(t('页面缺少 frontmatter，无法修改属性'));
	const defaultEol = document.frontmatter.openingRaw.endsWith('\r\n') ? '\r\n' : '\n';
	const yaml = value === null || value === ''
		? removeYamlField(document.frontmatter.yamlRaw, key)
		: replaceYamlField(document.frontmatter.yamlRaw, key, typeof value === 'number' ? String(value) : value, defaultEol);
	return `${document.preambleRaw}${document.frontmatter.openingRaw}${yaml}${document.frontmatter.closingRaw}${document.body.raw}`;
}

/**
 * A page's title as the database's table sets it: in single quotes, and `''` for none (the field stays); the rest of
 * the text byte for byte as it was.
 */
export function setFrontmatterTitle(source: string, title: string): string {
	const document = parseRetainNoteDocument(source);
	if (!document.frontmatter) throw new Error(t('页面缺少 frontmatter，无法修改属性'));
	const defaultEol = document.frontmatter.openingRaw.endsWith('\r\n') ? '\r\n' : '\n';
	const written = `'${title.trim().replace(/\s*[\r\n]+\s*/gu, ' ').replaceAll("'", "''")}'`;
	const yaml = writeYamlField(document.frontmatter.yamlRaw, 'title', written, defaultEol);
	return `${document.preambleRaw}${document.frontmatter.openingRaw}${yaml}${document.frontmatter.closingRaw}${document.body.raw}`;
}

/**
 * A database row's values (`props:`, database.mjs) set, or taken out when there are none; the rest of the text byte
 * for byte as it was.
 */
export function setFrontmatterProps(source: string, props: Record<string, unknown> | null): string {
	const document = parseRetainNoteDocument(source);
	if (!document.frontmatter) throw new Error(t('页面缺少 frontmatter，无法修改属性'));
	const defaultEol = document.frontmatter.openingRaw.endsWith('\r\n') ? '\r\n' : '\n';
	const yaml = !props || Object.keys(props).length === 0 ? removeYamlField(document.frontmatter.yamlRaw, 'props') : replaceYamlField(document.frontmatter.yamlRaw, 'props', props, defaultEol);
	return `${document.preambleRaw}${document.frontmatter.openingRaw}${yaml}${document.frontmatter.closingRaw}${document.body.raw}`;
}

/**
 * The block from before databases were pages whose row a page is (`database:`, its id) set, or taken out (null); the
 * rest of the text byte for byte as it was.
 */
export function setFrontmatterDatabase(source: string, id: string | null): string {
	return setFrontmatterField(source, 'database', id);
}

/**
 * What a page is in RetainPDF's 读书笔记 (`retainpdf:`: a book's notes, or the page they are under) set; the rest of
 * the text byte for byte as it was.
 */
export function setFrontmatterRetainpdf(source: string, value: { document?: string; job?: string; books?: boolean }): string {
	const document = parseRetainNoteDocument(source);
	if (!document.frontmatter) throw new Error(t('页面缺少 frontmatter，无法修改属性'));
	const defaultEol = document.frontmatter.openingRaw.endsWith('\r\n') ? '\r\n' : '\n';
	const yaml = replaceYamlField(document.frontmatter.yamlRaw, 'retainpdf', value, defaultEol);
	return `${document.preambleRaw}${document.frontmatter.openingRaw}${yaml}${document.frontmatter.closingRaw}${document.body.raw}`;
}

/** Updates only supported top-level fields while retaining all other YAML bytes. */
export function updateRetainNoteFrontmatter(source: string, properties: ArticleProperties): string {
	validateProperties(properties);
	const document = parseRetainNoteDocument(source);
	if (!document.frontmatter) throw new Error(t('页面缺少 frontmatter，无法修改属性'));
	const defaultEol = document.frontmatter.openingRaw.endsWith('\r\n') ? '\r\n' : '\n';
	let yaml = document.frontmatter.yamlRaw;
	for (const key of EDITABLE_KEYS) yaml = replaceYamlField(yaml, key, properties[key], defaultEol);
	for (const [property, key] of Object.entries(OPTIONAL_KEYS) as Array<[OptionalKey, string]>) {
		const value = properties[property];
		if (value === undefined) continue;
		const present = yamlFields(yaml)?.some((field) => field.name === key);
		// A post is what an article is unless it says otherwise: no `kind: post` is written for it.
		const empty = !value || (property === 'kind' && value === 'post' && !present);
		yaml = empty ? removeYamlField(yaml, key) : replaceYamlField(yaml, key, value, defaultEol);
	}
	// Where the cover is shown from (a number, 0 the top; 0 is a value, not none): the middle (50), or no cover, none.
	if (properties.coverY !== undefined) {
		const y = Math.round(Math.min(100, Math.max(0, Number(properties.coverY) || 0)) * 10) / 10;
		const none = properties.cover === '' || !Number.isFinite(Number(properties.coverY)) || y === 50;
		yaml = none ? removeYamlField(yaml, 'heroImagePosition') : replaceYamlField(yaml, 'heroImagePosition', y, defaultEol, 'heroImage');
	} else if (properties.cover === '') {
		yaml = removeYamlField(yaml, 'heroImagePosition');
	}
	if (properties.props !== undefined) {
		const kept = Object.fromEntries(Object.entries(properties.props).filter(([, value]) => value !== null && value !== undefined && value !== '' && value !== false && !(Array.isArray(value) && !value.length)));
		yaml = Object.keys(kept).length ? replaceYamlField(yaml, 'props', kept, defaultEol) : removeYamlField(yaml, 'props');
	}
	return `${document.preambleRaw}${document.frontmatter.openingRaw}${yaml}${document.frontmatter.closingRaw}${document.body.raw}`;
}
