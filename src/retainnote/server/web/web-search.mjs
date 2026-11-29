// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src-tauri/src/web_tools.rs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import { fromHtmlIsomorphic as fromHtml } from 'hast-util-from-html-isomorphic';
import { toText } from 'hast-util-to-text';

import { t } from '@blog/i18n/index.mjs';
import { fetchPage, isBlockedHost, WebError } from './web-fetch.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * Searching the web for an AI (web_search): DuckDuckGo's page for browsers without JavaScript, which needs no key;
 * its results read off it (an ad's left out), only those of some sites (`allowed`) or not of some (`blocked`).
 */

/** DuckDuckGo's HTML results (`?q=`). */
export const DDG_ENDPOINT = 'https://html.duckduckgo.com/html/';
export const GITHUB_ENDPOINT = 'https://api.github.com/search/repositories';
const RESULTS = 10;
const MOST = 25;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const SEARCH_TIMEOUT = 15_000;

function resultLimit(limit) {
	return Math.min(MOST, Math.max(1, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : RESULTS));
}

function listOf(value) {
	return (Array.isArray(value) ? value : typeof value === 'string' && value ? value.split(',') : []).map((entry) => String(entry).trim()).filter(Boolean);
}

function projectQuery(query) {
	return /\b(?:github(?:\.com)?|repo|repos|repository|repositories|open[ -]source|project|projects)\b|开源|项目|仓库|代码库/u.test(query);
}

function githubQuery(query) {
	const cleaned = query
		.replace(/\bsite:github\.com\b/giu, ' ')
		.replace(/\bgithub(?:\.com)?\b/giu, ' ')
		.replace(/\bopen[ -]source\b/giu, ' ')
		.replace(/\b(?:repo|repos|repository|repositories|project|projects)\b/giu, ' ')
		.replace(/(?:请)?(?:帮我)?(?:查找|搜索|找|查|搜)/gu, ' ')
		.replace(/开源|项目|仓库|代码库|代码/gu, ' ')
		.replace(/\s+/gu, ' ')
		.trim();
	return `${cleaned || query} in:name,description,readme`;
}

function resultUrl(value) {
	try {
		const url = new URL(String(value ?? ''));
		if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || isBlockedHost(url.hostname)) return null;
		return url.href;
	} catch {
		return null;
	}
}

async function jsonResponse(fetchImpl, url, options, provider) {
	let response;
	try {
		response = await fetchImpl(url, { ...options, signal: options.signal ?? AbortSignal.timeout(SEARCH_TIMEOUT) });
	} catch {
		throw new WebError(t('{provider} 搜索暂不可用', { provider }));
	}
	if (!response.ok) throw new WebError(t('{provider} 搜索返回 HTTP {status}', { provider, status: response.status }));
	const tooLarge = () => new WebError(t('{provider} 搜索结果过大', { provider }));
	const declaredBytes = Number(response.headers.get('content-length'));
	if (Number.isFinite(declaredBytes) && declaredBytes > MAX_JSON_BYTES) {
		await response.body?.cancel().catch(() => {});
		throw tooLarge();
	}
	const reader = response.body?.getReader();
	if (!reader) throw new WebError(t('{provider} 搜索结果为空', { provider }));
	const chunks = [];
	let totalBytes = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			totalBytes += value.byteLength;
			if (totalBytes > MAX_JSON_BYTES) {
				await reader.cancel().catch(() => {});
				throw tooLarge();
			}
			chunks.push(Buffer.from(value));
		}
	} finally {
		reader.releaseLock();
	}
	const text = Buffer.concat(chunks, totalBytes).toString('utf8');
	try {
		return JSON.parse(text);
	} catch {
		throw new WebError(t('{provider} 搜索结果不是有效 JSON', { provider }));
	}
}

async function githubRepositories(query, limit, { fetchImpl = fetch, token = ownEnv('GITHUB_TOKEN') } = {}) {
	const url = new URL(GITHUB_ENDPOINT);
	url.searchParams.set('q', githubQuery(query));
	url.searchParams.set('sort', 'stars');
	url.searchParams.set('order', 'desc');
	url.searchParams.set('per_page', String(limit));
	const headers = {
		accept: 'application/vnd.github+json',
		'user-agent': 'RetainNote',
		'x-github-api-version': '2022-11-28',
		...(token ? { authorization: `Bearer ${token}` } : {}),
	};
	const data = await jsonResponse(fetchImpl, url, { headers }, t('GitHub'));
	if (!Array.isArray(data?.items)) throw new WebError(t('GitHub 搜索结果格式无效'));
	const hits = data.items.flatMap((item) => {
		const address = resultUrl(item?.html_url);
		if (!address || new URL(address).hostname !== 'github.com' || typeof item?.full_name !== 'string') return [];
		const details = [
			Number.isFinite(item.stargazers_count) ? `★ ${item.stargazers_count.toLocaleString('en-US')}` : '',
			typeof item.language === 'string' && item.language ? item.language : '',
			typeof item.license?.spdx_id === 'string' && item.license.spdx_id !== 'NOASSERTION' ? item.license.spdx_id : '',
		].filter(Boolean).join(' · ');
		const description = String(item.description ?? '').trim().slice(0, 500);
		return [{ title: item.full_name.slice(0, 300), url: address, snippet: [description, details].filter(Boolean).join(' · ') }];
	});
	return { hits, found: Number.isSafeInteger(data.total_count) && data.total_count >= 0 ? data.total_count : hits.length };
}

async function searxngSearch(query, limit, { endpoint, fetchImpl = fetch }) {
	const url = new URL(endpoint);
	if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new WebError(t('SearXNG 地址必须是 HTTP 或 HTTPS'));
	url.searchParams.set('q', query);
	url.searchParams.set('format', 'json');
	const data = await jsonResponse(fetchImpl, url, { headers: { accept: 'application/json' } }, 'SearXNG');
	if (!Array.isArray(data?.results)) throw new WebError(t('SearXNG 搜索结果格式无效'));
	const hits = data.results.flatMap((item) => {
		const address = resultUrl(item?.url);
		if (!address || typeof item?.title !== 'string' || !item.title.trim()) return [];
		return [{ title: item.title.trim().slice(0, 500), url: address, snippet: String(item.content ?? item.snippet ?? '').trim().slice(0, 1000) }];
	});
	return { hits: hits.slice(0, limit), found: Number.isSafeInteger(data.number_of_results) && data.number_of_results >= 0 ? data.number_of_results : hits.length };
}

const classesOf = (node) => {
	const value = node.properties?.className;
	return Array.isArray(value) ? value.map(String) : [];
};

function each(tree, visit) {
	for (const child of tree.children ?? []) {
		if (child.type !== 'element') continue;
		visit(child);
		each(child, visit);
	}
}

/** An ad: DuckDuckGo's ads all go by duckduckgo.com/y.js. */
const isAd = (url) => url.includes('duckduckgo.com/y.js');

/** The address a result's link goes to: DuckDuckGo's (//duckduckgo.com/l/?uddg=<address>&rut=…) unwrapped; null for an ad or one not http(s). */
function resultAddress(href) {
	const text = String(href ?? '').trim();
	const absolute = text.startsWith('//') ? `https:${text}` : text;
	if (isAd(absolute)) return null;
	let url;
	try {
		url = new URL(absolute, 'https://duckduckgo.com/');
	} catch {
		return null;
	}
	const wrapped = url.searchParams.get('uddg');
	const target = wrapped ?? (/^https?:$/u.test(url.protocol) && !url.hostname.endsWith('duckduckgo.com') ? url.href : null);
	if (!target || !/^https?:\/\//iu.test(target) || isAd(target)) return null;
	return target;
}

/**
 * The results on a page of DuckDuckGo's (parse_ddg_results): each link `a.result__a` (its title, where it goes), with
 * the first `.result__snippet` after it and before the next link; ads and links not to http(s) left out.
 * @param {string} html
 * @returns {Array<{ title: string, url: string, snippet: string }>}
 */
export function parseDdgResults(html) {
	const tree = fromHtml(html);
	/** @type {Array<{ title: string, url: string | null, snippet: string }>} */
	const found = [];
	each(tree, (node) => {
		const classes = classesOf(node);
		if (node.tagName === 'a' && classes.includes('result__a')) found.push({ title: toText(node).replace(/\s+/gu, ' ').trim(), url: resultAddress(node.properties?.href), snippet: '' });
		else if (classes.includes('result__snippet') && found.length && !found.at(-1).snippet) found.at(-1).snippet = toText(node).replace(/\s+/gu, ' ').trim();
	});
	return found.filter((hit) => hit.url).map((hit) => ({ title: hit.title, url: /** @type {string} */ (hit.url), snippet: hit.snippet }));
}

/** A site's name as it is compared: no scheme, path, port, `www.`. */
function siteName(text) {
	let name = String(text ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//u, '');
	name = name.split('/')[0].replace(/^\[|\]$/gu, '');
	if (!name.includes(']')) name = name.replace(/:\d+$/u, '');
	return name.replace(/^\.+|\.+$/gu, '').replace(/^www\./u, '');
}

/** Whether `host` is `domain` or a site under it (host_matches). */
export function hostMatches(host, domain) {
	const h = siteName(host);
	const d = siteName(domain);
	return Boolean(h && d) && (h === d || h.endsWith(`.${d}`));
}

/**
 * Only the results of the sites `allowed`, or those not of the sites `blocked` (filter_domains); not both at once.
 * @param {Array<{ url: string }>} hits
 * @param {string[]} [allowed]
 * @param {string[]} [blocked]
 */
export function filterDomains(hits, allowed = [], blocked = []) {
	if (allowed.length && blocked.length) throw new WebError(t('allowed_domains 和 blocked_domains 只能给一个'), 400);
	if (!allowed.length && !blocked.length) return hits;
	return hits.filter((hit) => {
		let host = '';
		try {
			host = new URL(hit.url).hostname;
		} catch {
			return false;
		}
		return allowed.length ? allowed.some((domain) => hostMatches(host, domain)) : !blocked.some((domain) => hostMatches(host, domain));
	});
}

/**
 * The web searched for `query`: repository queries try GitHub first, then DuckDuckGo; an optional SearXNG endpoint is
 * tried when DuckDuckGo fails or returns no matching results. Results are limited to `limit` (10; 25 at most).
 * @param {{ query: string, limit?: number, allowed_domains?: string[], blocked_domains?: string[] }} args
 * @param {{ endpoint?: string, fallbackEndpoint?: string, fetchOptions?: Parameters<typeof fetchPage>[1], fetchImpl?: typeof fetch, readDdg?: typeof fetchPage, githubToken?: string }} [options]
 */
export async function webSearch({ query, limit = RESULTS, allowed_domains: allowed = [], blocked_domains: blocked = [] }, {
	endpoint = ownEnv('WEB_SEARCH_URL') || DDG_ENDPOINT,
	fallbackEndpoint = ownEnv('WEB_SEARCH_FALLBACK_URL'),
	fetchOptions = {},
	fetchImpl = fetch,
	readDdg = fetchPage,
	githubToken = ownEnv('GITHUB_TOKEN'),
} = {}) {
	const words = String(query ?? '').trim();
	if (!words) throw new WebError(t('要搜什么？'), 400);
	const most = resultLimit(limit);
	const allowedList = listOf(allowed);
	const blockedList = listOf(blocked);
	const filtered = (hits) => filterDomains(hits, allowedList, blockedList);

	if (projectQuery(words)) {
		try {
			const { hits, found } = await githubRepositories(words, most, { fetchImpl, token: githubToken });
			const results = filtered(hits);
			if (results.length) return { query: words, results, found };
		} catch {
			// Public repository search is a first choice, not a requirement for ordinary web search to continue.
		}
	}

	const address = new URL(endpoint);
	address.searchParams.set('q', words);
	let ddgFailure;
	try {
		const page = await readDdg(address.href, fetchOptions);
		const hits = parseDdgResults(page.text);
		const results = filtered(hits);
		if (results.length) return { query: words, results: results.slice(0, most), found: hits.length };
		if (!fallbackEndpoint) return emptyResult(words, hits.length);
	} catch (error) {
		ddgFailure = error;
		if (!fallbackEndpoint) throw error;
	}

	try {
		const { hits, found } = await searxngSearch(words, most, { endpoint: fallbackEndpoint, fetchImpl });
		const results = filtered(hits).slice(0, most);
		if (results.length) return { query: words, results, found };
		return emptyResult(words, found);
	} catch (error) {
		if (!ddgFailure) throw error;
		throw new WebError(t('DuckDuckGo 搜索失败，备用 SearXNG 也不可用：{reason}', { reason: error instanceof Error ? error.message : String(error) }));
	}
}

function emptyResult(query, found) {
	return { query, results: [], found, note: t('没有搜到结果') };
}
