const MAX_BYTES = 16 * 1024 * 1024;
const MAX_ENTRIES = 64;

// RFC 9110 §8.8.3. Only echo a single, bounded entity tag. In particular,
// If-None-Match: * could suppress all later changes.
function validator(response) {
	const tag = response.headers.get('etag');
	return tag && tag.length <= 1024 && /^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"$/u.test(tag) ? tag : null;
}

// Also bound decompressed or chunked responses, even without Content-Length.
async function entries(response) {
	if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
	if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Feed too large');
	const chunks = [];
	let size = 0;
	for await (const chunk of response.body) {
		size += chunk.byteLength;
		if (size > MAX_BYTES) throw new Error('Feed too large');
		chunks.push(chunk);
	}
	const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
	if (!Array.isArray(parsed) || parsed.length > MAX_ENTRIES) throw new Error('Invalid module feed');
	return parsed;
}

/** A trusted configuration supplies the HTTPS address. The receiver must install
 * each untrusted envelope through the signature-verifying store before using it. */
export function followFeed({ url, receive, warn = console.warn, intervalMs = 300_000, timeoutMs = 20_000, fetchImpl = fetch }) {
	const target = new URL(url);
	if (target.protocol !== 'https:' || target.username || target.password || target.hash) {
		throw new Error('A module feed requires HTTPS without credentials or a fragment');
	}
	if (typeof receive !== 'function' || typeof warn !== 'function') throw new Error('Missing feed handlers');
	for (const ms of [intervalMs, timeoutMs]) {
		if (!Number.isSafeInteger(ms) || ms < 1 || ms > 2_147_483_647) throw new Error('Invalid feed timer');
	}
	let stopped = false;
	let next;
	let request;
	let etag = null;
	async function poll() {
		request = new AbortController();
		const deadline = setTimeout(() => request.abort(), timeoutMs);
		deadline.unref();
		try {
			const response = await fetchImpl(target.href, {
				redirect: 'error',
				credentials: 'omit',
				cache: 'no-store',
				headers: { accept: 'application/json', ...(etag ? { 'if-none-match': etag } : {}) },
				signal: request.signal,
			});
			if (response.status === 304 && etag) return;
			etag = null;
			const batch = await entries(response);
			clearTimeout(deadline);
			let complete = true;
			for (const envelope of batch) {
				if (stopped || request.signal.aborted) return;
				try {
					await receive(envelope);
				} catch (error) {
					if (error?.code === 'UPDATE_STALE') continue;
					complete = false;
					if (!stopped) warn('Module update rejected');
				}
			}
			// A transient failure during installation must not turn into a permanent
			// 304. The next poll retries the batch and can skip already staged items.
			if (complete) etag = validator(response);
		} catch {
			etag = null;
			// Do not log credentials in URLs, network diagnostics or downloaded text.
			if (!stopped) warn('Unable to download module updates');
		} finally {
			clearTimeout(deadline);
			request.abort();
			if (!stopped) {
				next = setTimeout(poll, intervalMs);
				next.unref();
			}
		}
	}
	void poll();
	return () => {
		stopped = true;
		clearTimeout(next);
		request?.abort();
	};
}
