import { t } from '@blog/i18n/index.mjs';
import { isBlockedHost, WebError } from '../web/web-fetch.mjs';

const TOKEN = /^[a-f0-9]{64}$/u;
const TAB_ID = /^[a-z0-9_-]{1,80}$/iu;
const ELEMENT_REF = /^@e[0-9a-f]{32}-[1-9][0-9]{0,5}$/u;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_TREE_CHARS = 24_000;
const MAX_TITLE_CHARS = 500;
const MAX_TEXT_CHARS = 4000;
const MAX_TABS = 32;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false };
const TAB_INPUT = {
	type: 'object',
	properties: { tabId: { type: 'string', pattern: TAB_ID.source, maxLength: 80 } },
	required: ['tabId'],
	additionalProperties: false,
};
const TYPE_INPUT = {
	type: 'object',
	properties: {
		tabId: { type: 'string', pattern: TAB_ID.source, maxLength: 80 },
		ref: { type: 'string', pattern: ELEMENT_REF.source, maxLength: 48 },
		text: { type: 'string', maxLength: MAX_TEXT_CHARS },
	},
	required: ['tabId', 'ref', 'text'],
	additionalProperties: false,
};

function checkedBridge({ url, token }) {
	let endpoint;
	try {
		endpoint = new URL(url);
	} catch {
		throw new TypeError('Electron browser bridge URL is invalid');
	}
	const host = endpoint.hostname.replace(/^\[(.*)\]$/u, '$1');
	if (endpoint.protocol !== 'http:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash
		|| !['127.0.0.1', '::1', 'localhost'].includes(host) || !TOKEN.test(token)) {
		throw new TypeError('Electron browser bridge must use loopback HTTP and a 256-bit token');
	}
	return { endpoint, token };
}

function checkedPublicUrl(value, allowBlank = false) {
	if (allowBlank && value === 'about:blank') return null;
	if (typeof value !== 'string' || value.length > 2000) throw new WebError(t('浏览器返回的网址无效'), 502);
	let url;
	try {
		url = new URL(value);
	} catch {
		throw new WebError(t('浏览器返回的网址无效'), 502);
	}
	if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || isBlockedHost(url.hostname)) {
		throw new WebError(t('浏览器返回了非公开网页地址'), 502);
	}
	return url.href;
}

function checkedTabId(value) {
	if (typeof value !== 'string' || !TAB_ID.test(value)) throw new WebError(t('浏览器标签编号无效'), 400);
	return value;
}

function checkedRef(value) {
	if (typeof value !== 'string' || !ELEMENT_REF.test(value)) throw new WebError(t('网页元素引用无效，请重新读取快照'), 400);
	return value;
}

function checkedText(value) {
	if (typeof value !== 'string' || value.length > MAX_TEXT_CHARS) throw new WebError(t('浏览器输入内容过长'), 400);
	return value;
}

function checkedTabs(value) {
	if (!Array.isArray(value) || value.length > MAX_TABS) throw new WebError(t('浏览器标签列表无效'), 502);
	return value.map((tab) => {
		if (!tab || typeof tab !== 'object' || Array.isArray(tab) || typeof tab.active !== 'boolean') {
			throw new WebError(t('浏览器标签列表无效'), 502);
		}
		return {
			id: checkedTabId(tab.id),
			title: String(tab.title ?? '').slice(0, MAX_TITLE_CHARS),
			url: checkedPublicUrl(tab.url, true),
			active: tab.active,
		};
	});
}

function checkedSnapshot(value, tab = null) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new WebError(t('浏览器快照无效'), 502);
	return {
		url: value.url === undefined ? tab?.url ?? null : checkedPublicUrl(value.url, true),
		title: String(value.title ?? tab?.title ?? '').slice(0, MAX_TITLE_CHARS),
		snapshot: typeof value.snapshot === 'string' ? value.snapshot.slice(0, MAX_TREE_CHARS) : '',
		refs: Number.isSafeInteger(value.refs) && value.refs >= 0 ? value.refs : 0,
		revision: Number.isSafeInteger(value.revision) && value.revision >= 0 ? value.revision : 0,
	};
}

function requireDesktopWrite(context) {
	if (!context || context.desktop !== true || context.remote === true || context.readOnly === true || context.canWrite?.() === false) {
		throw new WebError(t('浏览器交互只允许在 RetainNote.app 的桌面 AI 对话中使用'), 403);
	}
}

/** A capability client for the private loopback bridge hosted by RetainNote.app. */
export function createElectronBrowserCapability({ url, token, fetchImpl = fetch, timeout = 10_000 }) {
	const bridge = checkedBridge({ url, token });

	async function invoke(action, signal) {
		let response;
		try {
			response = await fetchImpl(new URL('/invoke', bridge.endpoint), {
				method: 'POST',
				headers: {
					Authorization: 'Bearer ' + bridge.token,
					'Content-Type': 'application/json',
					Accept: 'application/json',
				},
				body: JSON.stringify(action),
				signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
			});
		} catch (error) {
			if (error instanceof DOMException && error.name === 'AbortError') throw error;
			throw new WebError(t('RetainNote.app 的浏览器桥接暂不可用'), 503);
		}
		if (!response.ok) throw new WebError(t('RetainNote.app 的浏览器操作失败（HTTP {status}）', { status: response.status }), 502);
		const declared = Number(response.headers.get('content-length'));
		if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) throw new WebError(t('浏览器返回内容过大'), 413);
		const text = await response.text();
		if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new WebError(t('浏览器返回内容过大'), 413);
		try {
			return JSON.parse(text);
		} catch {
			throw new WebError(t('RetainNote.app 的浏览器回答格式无效'), 502);
		}
	}

	const read = (description, inputSchema, execute) => ({
		access: 'read',
		description,
		inputSchema,
		execute: (args, context) => execute(args, context),
	});
	const write = (description, inputSchema, action) => ({
		access: 'write',
		permission: 'confirm',
		description,
		inputSchema,
		execute: async (args, context) => {
			requireDesktopWrite(context);
			return invoke(action(args), context?.signal);
		},
	});

	return {
		id: 'browser',
		version: 2,
		nodes: {
			'/browser/tabs': { action: 'tabs' },
			'/browser/snapshot': { action: 'snapshot' },
			'/browser/screenshot': { action: 'screenshot' },
			'/browser/click': { action: 'click' },
			'/browser/type': { action: 'type' },
		},
		operations: {
			tabs: read(t('读取 RetainNote.app 当前打开的浏览器标签'), EMPTY, async (_args, context) => checkedTabs(await invoke({ action: 'tabs' }, context?.signal))),
			snapshot: read(t('读取当前登录浏览器网页的无障碍快照，交互元素带有 @e 编号'), TAB_INPUT, async ({ tabId }, context) => {
				const id = checkedTabId(tabId);
				const [snapshot, tabs] = await Promise.all([
					invoke({ action: 'snapshot', tabId: id }, context?.signal),
					invoke({ action: 'tabs' }, context?.signal),
				]);
				return checkedSnapshot(snapshot, checkedTabs(tabs).find((tab) => tab.id === id));
			}),
			screenshot: read(t('截取当前登录浏览器网页画面'), TAB_INPUT, async ({ tabId }, context) => {
				const result = await invoke({ action: 'screenshot', tabId: checkedTabId(tabId) }, context?.signal);
				const image = result?.image ?? result;
				if (image?.mediaType !== 'image/png' || typeof image.data !== 'string' || image.data.length > MAX_RESPONSE_BYTES
					|| !/^(?:[a-z0-9+/]{4})*(?:[a-z0-9+/]{2}==|[a-z0-9+/]{3}=)?$/iu.test(image.data)) {
					throw new WebError(t('浏览器截图无效或过大'), 502);
				}
				return { image: { mediaType: 'image/png', data: image.data } };
			}),
			click: write(t('点击当前网页无障碍快照中的 @e 元素编号'), {
				type: 'object',
				properties: { tabId: TYPE_INPUT.properties.tabId, ref: TYPE_INPUT.properties.ref },
				required: ['tabId', 'ref'],
				additionalProperties: false,
			}, ({ tabId, ref }) => ({ action: 'click', tabId: checkedTabId(tabId), ref: checkedRef(ref) })),
			type: write(t('在当前网页无障碍快照中的 @e 输入框填入文字'), TYPE_INPUT,
				({ tabId, ref, text }) => ({ action: 'fill', tabId: checkedTabId(tabId), ref: checkedRef(ref), text: checkedText(text) })),
		},
	};
}
