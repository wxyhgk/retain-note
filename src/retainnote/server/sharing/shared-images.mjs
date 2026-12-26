import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { parseArticle } from '@blog/markdown/syntax.mjs';
import { visit } from 'unist-util-visit';

const MB = 1024 * 1024;
const MAX_INPUT = 8 * MB;
const MAX_OUTPUT = 2 * MB;
const LIMIT = 48;
const formats = new Map([['.png', 'png'], ['.jpg', 'jpeg'], ['.jpeg', 'jpeg'], ['.gif', 'gif'], ['.webp', 'webp']]);

// Only paths the native article viewer publishes. Decode once, reject aliases
// (including Windows device names, alternate streams and encoded separators).
function localImage(src) {
	if (typeof src !== 'string' || src.length > 1024 || /%(?:2f|5c)/iu.test(src)) return;
	let path;
	try { path = decodeURIComponent(src.replace(/^\.\//u, '')); } catch { return; }
	if (path.length > 512 || !/^(?:img|assets)\//u.test(path) || !formats.has(extname(path).toLowerCase())) return;
	const parts = path.split('/');
	if (parts.length > 10 || parts.some(part => !part || part.trim() !== part || part.startsWith('.') ||
		/[\x00-\x1f\x7f\\:*?"<>|#%]|[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/iu.test(part))) return;
	return path;
}

const references = new WeakMap();
function imageReferences(doc) {
	if (references.has(doc)) return references.get(doc);
	const images = new Set();
	const body = doc.toString();
	if (body.includes('![')) {
		try {
			const tree = parseArticle(body);
			const definitions = new Map();
			visit(tree, 'definition', node => {
				if (!definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
			});
			visit(tree, ['image', 'imageReference'], node => {
				const name = localImage(node.type === 'image' ? node.url : definitions.get(node.identifier));
				if (name && images.size < LIMIT) images.add(name);
			});
		} catch { images.clear(); }
	}
	references.set(doc, images);
	return images;
}

const identity = entry => [entry.dev, entry.ino, entry.birthtimeNs].join('-');
const stamp = entry => [identity(entry), entry.size, entry.mtimeNs, entry.ctimeNs, entry.nlink].join('-');
const digest = buffer => createHash('sha256').update(buffer).digest('hex');

async function readImage(room, path, limit) {
	const base = room.directory;
	const dirs = [base];
	const parts = path.split('/');
	const leaf = parts.pop();
	for (const part of parts) dirs.push(join(dirs.at(-1), part));
	const file = join(dirs.at(-1), leaf);
	const inspect = async () => {
		for (const dir of dirs) {
			const info = await lstat(dir, { bigint: true });
			if (!info.isDirectory() || info.isSymbolicLink() || (dir === base && identity(info) !== room.data.identity)) return;
		}
		const info = await lstat(file, { bigint: true });
		if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n || info.size < 12 || info.size > limit) return;
		const expected = join(await realpath(base), path);
		if (relative(expected, await realpath(file)) !== '') return;
		return info;
	};
	const info = await inspect();
	if (!info) return;
	const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		if (stamp(await handle.stat({ bigint: true })) !== stamp(info)) return;
		const data = Buffer.alloc(Number(info.size));
		const { bytesRead } = await handle.read(data, 0, data.length, 0);
		const final = await inspect();
		if (bytesRead !== data.length || !final || stamp(final) !== stamp(info)) return;
		if (!signature(data, formats.get(extname(path).toLowerCase()))) return;
		return data;
	} finally {
		await handle.close();
	}
}

function signature(data, format) {
	switch (format) {
		case 'png': return data.readUInt32BE(0) === 0x89504e47 && data.readUInt32BE(4) === 0x0d0a1a0a;
		case 'jpeg': return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
		case 'gif': return ['GIF87a', 'GIF89a'].includes(data.toString('latin1', 0, 6));
		case 'webp': return data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP';
		default: return false;
	}
}

// Freeze content, not only filenames. Later guest edits, replacements, newly
// created files or role upgrades cannot grant access through an existing link.
export async function captureImages(room) {
	const files = [];
	let remaining = 32 * MB;
	const ceiling = room.data.imageCeiling;
	for (const path of imageReferences(room.doc)) {
		const previous = ceiling?.find(item => item.path === path);
		if (ceiling && !previous) continue;
		const data = await readImage(room, path, Math.min(remaining, MAX_INPUT)).catch(() => null);
		if (!data) continue;
		remaining -= data.length;
		const hash = digest(data);
		if (!ceiling || previous.hash === hash) files.push({ path, hash });
	}
	return files;
}

const usage = new WeakMap();
function quota(subject) {
	let value = usage.get(subject);
	if (!value || Date.now() >= value.until) {
		value = { until: Date.now() + 60_000, count: 0, bytes: 0, perFile: new Map() };
		usage.set(subject, value);
	}
	return value;
}

// Decode only a verified, frozen raster. Re-encode the first frame, omitting
// metadata, GPS coordinates, profiles and any appended non-image bytes.
async function preview(room, item) {
	const data = await readImage(room, item.path, MAX_INPUT);
	if (!data || digest(data) !== item.hash) return;
	const { default: sharp } = await import('sharp');
	const raster = sharp(data, { failOn: 'warning', limitInputPixels: 24_000_000, pages: 1 });
	const { format } = await raster.metadata();
	if (format !== formats.get(extname(item.path).toLowerCase())) return;
	const resized = raster.rotate().resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true });
	// Prefer exact pixels for diagrams, equations and screenshots with fine lines.
	if (format === 'png') {
		const exact = await resized.clone().webp({ lossless: true, effort: 2 }).timeout({ seconds: 5 }).toBuffer();
		if (exact.length <= MAX_OUTPUT) return exact;
	}
	const output = await resized.webp({ quality: 88, effort: 2 }).timeout({ seconds: 5 }).toBuffer();
	if (output.length <= MAX_OUTPUT) return output;
}

const jobs = [];
let running = 0;
function start() {
	if (running >= 3 || !jobs.length) return;
	running++;
	void jobs.shift()().finally(() => { running--; start(); });
}

// Do not block document edits or link revocation while libvips is working.
// Recheck both the capability and the live reference immediately before send.
export function sendImage(room, peer, { id, src }) {
	if (typeof id !== 'string' || !id || id.length > 192) return;
	const reply = (url = '') => {
		if (room.peers.has(peer) && !peer.ended) peer.send({ type: 'image', id, url });
	};
	const link = room.data.links.find(entry => entry.id === peer.linkId);
	if (!link?.images || ++quota(peer).count > 80 || ++quota(link).count > 480 || jobs.length >= 48) return reply();
	const path = localImage(src);
	const item = link.imageFiles?.find(entry => entry.path === path);
	if (!item || !imageReferences(room.doc).has(path)) return reply();
	const files = quota(peer).perFile;
	files.set(path, (files.get(path) ?? 0) + 1);
	if (files.get(path) > 2) return reply();
	const valid = () => room.peers.has(peer) && !peer.ended && link.expires > Date.now()
		&& room.data.links.includes(link) && imageReferences(room.doc).has(path);
	jobs.push(async () => {
		try {
			if (!valid()) return reply();
			const data = await preview(room, item);
			if (!data || (await room.hub.articles.bodyVersion(room.slug)).stamp !== room.stamp || !valid()) return reply();
			const budget = quota(link);
			budget.bytes += data.length;
			if (budget.bytes > 64 * MB) return reply();
			return reply('data:image/webp;base64,' + data.toString('base64'));
		} catch { return reply(); }
	});
	start();
}
