import { shownWidth } from '@blog/markdown/widgets/fence-size.mjs';
import { t } from '@blog/i18n/index.mjs';
import { onlineVideo } from '../video/video.mjs';

/**
 * Something of another site shown in the page, written in the article as a fence: its address on the first line (as
 * copied from the browser), then one `key: value` a line.
 *
 *     ```embed
 *     https://www.figma.com/design/AbC/设计稿
 *     height: 480
 *     caption: 首页的设计稿
 *     ```
 *
 * A web page (a Figma file, a CodePen, a map…) is shown in a sandboxed frame; an address of an audio or video file
 * (`…/talk.mp3`, `…/clip.mp4`) is played by the browser's own player. Elsewhere (GitHub, another editor) it is a code
 * block with the address in it, which can still be copied. B 站 and YouTube have their own block (```video).
 */

export const EMBED_LANGUAGE = 'embed';

/** The lines after the address, in the order they are written. */
export const EMBED_FIELDS = /** @type {const} */ (['height', 'width', 'caption']);

/**
 * @typedef {{ url: string, height: string, width: string, caption: string }} Embed
 * @typedef {{ kind: 'iframe' | 'video' | 'audio', src: string, provider: string, ratio: boolean }} EmbedTarget
 */

/** One line: the whitespace of what is typed (line breaks too) as single spaces. */
const oneLine = (text) => String(text ?? '').replace(/\s+/gu, ' ').trim();

/** @returns {Embed} */
export function parseEmbed(text) {
	const [first = '', ...rest] = String(text ?? '').split('\n');
	/** @type {Embed} */
	const embed = { url: first.trim(), height: '', width: '', caption: '' };
	for (const line of rest) {
		const match = /^([a-z]+):\s?(.*)$/u.exec(line);
		if (match && EMBED_FIELDS.includes(/** @type {never} */ (match[1]))) embed[/** @type {keyof Embed} */ (match[1])] = match[2].trim();
	}
	return embed;
}

/** @param {Partial<Embed>} embed */
export function writeEmbed(embed) {
	const lines = [oneLine(embed.url)];
	for (const key of EMBED_FIELDS) {
		const value = oneLine(embed[key]);
		if (value) lines.push(`${key}: ${value}`);
	}
	return lines.join('\n');
}

/** A frame's height in pixels (`480`, `480px`), between 120 and 2000; 0 for anything else (its own: 16:9, or 420). */
export function embedHeight(text) {
	const match = /^(\d+)(?:px)?$/u.exec(String(text ?? '').trim());
	const value = match ? Number(match[1]) : 0;
	return value >= 120 && value <= 2000 ? value : 0;
}

const VIDEO_FILE = /\.(?:mp4|webm|mov|m4v|ogv)$/iu;
const AUDIO_FILE = /\.(?:mp3|m4a|aac|wav|ogg|oga|flac|opus)$/iu;

/**
 * Whether `host` is this machine or the network it is on: such an address is never put in a frame. The RetainNote is
 * served from there (and, to other devices, from a Tailscale address): a page of its own in a frame that may run its
 * scripts as its own site would be the RetainNote, with all it can do.
 */
export function privateHost(host) {
	const name = String(host ?? '').toLowerCase().replace(/^\[|\]$/gu, '').replace(/\.$/u, '');
	if (!name || name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.local') || name.endsWith('.internal') || name.endsWith('.ts.net')) return true;
	if (!name.includes('.') && !name.includes(':')) return true;
	const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(name);
	if (ip) {
		const [a, b] = [Number(ip[1]), Number(ip[2])];
		return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
	}
	if (name.includes(':')) return name === '::' || name === '::1' || /^f[cd]/u.test(name) || /^fe[89ab]/u.test(name) || name.startsWith('::ffff:');
	return false;
}

/** The address as a URL, if it is one a page may show: http(s), not of this machine or its network. */
function publicUrl(text) {
	let url;
	try {
		url = new URL(String(text ?? '').trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	if (url.username || url.password || privateHost(url.hostname)) return null;
	return url;
}

// From Ramet: packages/web/src/editor/embed-url.ts (AGPL; `toEmbed`, its sites), B 站 and YouTube by the video block's
// own reading (../video/video.mjs).
/**
 * What an address shows as: a frame of a site's player or page (its address as a frame takes it: a Figma file's
 * embed), or the browser's player for an audio or video file. Null for what is no http(s) address, or one of this
 * machine or its network.
 * @returns {EmbedTarget | null}
 */
export function embedTarget(text) {
	const url = publicUrl(text);
	if (!url) return null;
	if (VIDEO_FILE.test(url.pathname)) return { kind: 'video', src: url.href, provider: 'file', ratio: false };
	if (AUDIO_FILE.test(url.pathname)) return { kind: 'audio', src: url.href, provider: 'file', ratio: false };
	const video = onlineVideo(url.href);
	if (video) return { kind: 'iframe', src: video.embed, provider: video.provider, ratio: true };
	const host = url.hostname.toLowerCase().replace(/^www\./u, '');
	if (host === 'vimeo.com') {
		const id = /^\/(\d+)/u.exec(url.pathname)?.[1];
		if (id) return { kind: 'iframe', src: `https://player.vimeo.com/video/${id}`, provider: 'vimeo', ratio: true };
	}
	if (host === 'loom.com') {
		const id = /^\/share\/([\w-]+)/u.exec(url.pathname)?.[1];
		if (id) return { kind: 'iframe', src: `https://www.loom.com/embed/${id}`, provider: 'loom', ratio: true };
	}
	if (host === 'figma.com' && /^\/(?:file|design|proto|board|slides)\//u.test(url.pathname)) {
		return { kind: 'iframe', src: `https://www.figma.com/embed?embed_host=retainnote&url=${encodeURIComponent(url.href)}`, provider: 'figma', ratio: false };
	}
	if (host === 'codepen.io') {
		const pen = /^\/([^/]+)\/(?:pen|full|details)\/([^/?#]+)/u.exec(url.pathname);
		if (pen) return { kind: 'iframe', src: `https://codepen.io/${pen[1]}/embed/${pen[2]}?default-tab=result`, provider: 'codepen', ratio: false };
	}
	return { kind: 'iframe', src: url.href, provider: 'page', ratio: false };
}

/**
 * Whether an address is one only this block shows well (a file to play, a site's embed), not just any page (nor B 站
 * or YouTube, the video block's): offered when it is pasted alone on its line.
 */
export function embedsWell(text) {
	const target = embedTarget(text);
	return Boolean(target && target.provider !== 'page' && target.provider !== 'youtube' && target.provider !== 'bilibili');
}

/** What is wrong with a fence's address, said to the author; '' when nothing is. */
export function embedProblem(embed) {
	if (!embed.url) return t('嵌入还没有填链接');
	if (embedTarget(embed.url)) return '';
	if (publicUrl(embed.url) === null && /^https?:\/\//iu.test(embed.url)) return t('不嵌入本机和内网的地址：{url}', { url: embed.url });
	return t('嵌入只认 http(s) 开头的链接：{url}', { url: embed.url });
}

// From Ramet: packages/web/src/editor/embed.ts (`SANDBOX`, `ALLOW`), less `allow-top-navigation`'s kind.
/**
 * What a frame of another site may do: run its scripts as its own site (a Figma file, a player need that), open a
 * window (its links), go full screen and send its forms; not take the page it is in elsewhere, nor run as the
 * RetainNote (an address of this machine is never put in one: `privateHost`).
 */
export const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation';
export const EMBED_ALLOW = 'fullscreen; picture-in-picture; clipboard-write; encrypted-media';
/** A page's frame, unless its height is written. */
export const DEFAULT_HEIGHT = 420;

const text = (value) => ({ type: 'text', value });
const element = (tagName, properties, children = []) => ({ type: 'element', tagName, properties, children });

/**
 * The embed, as a HAST tree: the build puts it in the page, the RetainNote draws it in the editor.
 * @param {Embed} embed
 */
export function embedFigure(embed) {
	const target = embedTarget(embed.url);
	const height = embedHeight(embed.height);
	const caption = embed.caption ? [element('figcaption', {}, [text(embed.caption)])] : [];
	const width = target && target.kind !== 'audio' ? shownWidth(embed.width) : 0;
	const properties = { className: ['note-embed', `is-${target?.kind ?? 'missing'}`], ...(target ? { dataProvider: target.provider } : {}), ...(width ? { style: `width: ${width}%` } : {}) };
	let inside;
	if (!target) {
		inside = element('div', { className: ['note-embed-missing'] }, [text(embedProblem(embed))]);
	} else if (target.kind === 'video') {
		inside = element('video', { src: target.src, controls: true, preload: 'metadata', playsInline: true });
	} else if (target.kind === 'audio') {
		inside = element('audio', { src: target.src, controls: true, preload: 'metadata' });
	} else {
		inside = element('iframe', {
			src: target.src,
			title: embed.caption || t('嵌入的网页'),
			loading: 'lazy',
			allow: EMBED_ALLOW,
			referrerPolicy: 'strict-origin-when-cross-origin',
			allowFullScreen: true,
			sandbox: EMBED_SANDBOX,
		});
	}
	const frameStyle = target?.kind === 'iframe' ? (height ? `height: ${height}px` : target.ratio ? 'aspect-ratio: 16 / 9' : `height: ${DEFAULT_HEIGHT}px`) : '';
	return element('figure', properties, [element('div', { className: ['note-embed-frame'], ...(frameStyle ? { style: frameStyle } : {}) }, [inside]), ...caption]);
}
