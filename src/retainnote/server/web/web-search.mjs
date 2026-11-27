// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src-tauri/src/web_tools.rs, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import { fromHtmlIsomorphic as fromHtml } from 'hast-util-from-html-isomorphic';
import { toText } from 'hast-util-to-text';

import { t } from '@blog/i18n/index.mjs';
import { fetchPage, WebError } from './web-fetch.mjs';
import { ownEnv } from '../own-names.mjs';

/**
 * Searching the web for an AI (web_search): DuckDuckGo's page for browsers without JavaScript, which needs no key;
 * its results read off it (an ad's left out), only those of some sites (`allowed`) or not of some (`blocked`).
 */

/** DuckDuckGo's HTML results (`?q=`). */
export const DDG_ENDPOINT = 'https://html.duckduckgo.com/html/';
const RESULTS = 10;
const MOST = 25;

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
 * The web searched for `query` (DuckDuckGo): at most `limit` results (10; 25 at most), each its title, address and
 * the words of it shown; of the sites `allowed`, or not of those `blocked`.
 * @param {{ query: string, limit?: number, allowed_domains?: string[], blocked_domains?: string[] }} args
 * @param {{ endpoint?: string, fetchOptions?: Parameters<typeof fetchPage>[1] }} [options]
 */
export async function webSearch({ query, limit = RESULTS, allowed_domains: allowed = [], blocked_domains: blocked = [] }, { endpoint = ownEnv('WEB_SEARCH_URL') || DDG_ENDPOINT, fetchOptions = {} } = {}) {
	const words = String(query ?? '').trim();
	if (!words) throw new WebError(t('要搜什么？'), 400);
	const list = (value) => (Array.isArray(value) ? value : typeof value === 'string' && value ? value.split(',') : []).map((entry) => String(entry).trim()).filter(Boolean);
	const address = new URL(endpoint);
	address.searchParams.set('q', words);
	const page = await fetchPage(address.href, fetchOptions);
	const hits = parseDdgResults(page.text);
	const kept = filterDomains(hits, list(allowed), list(blocked));
	const most = Math.min(MOST, Math.max(1, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : RESULTS));
	return { query: words, results: kept.slice(0, most), found: hits.length, ...(hits.length ? {} : { note: t('没有搜到结果（也可能是 DuckDuckGo 暂时不让程序搜：过一会儿再试）') }) };
}
