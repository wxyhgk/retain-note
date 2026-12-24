// Inspired by Kettu src/agent-host/sends.ts. Use the local ledger for the
// cross-process lock and atomic writes. Only receipt metadata goes to disk.
import { join } from 'node:path';
import { IdempotencyLedger, idempotencyDigest } from '../../ops/idempotency-ledger.mjs';
import { t } from '@blog/i18n/index.mjs';

/** Legacy callers without a request id still issue a new command on every call. */
export function checkSendId(requestId) {
	if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/u.test(requestId))) {
		throw Object.assign(new Error(t('发送请求编号无效')), { statusCode: 400 });
	}
}

export function createSendReceipts(blogRoot, now = Date.now) {
	const pending = new Map();
	// If the disk fills after acceptance, the caller must still receive the real
	// answer. Retain those exceptional receipts in this process, with a bound.
	const unsaved = new Map();
	return async function once(conversation, action, body, accept) {
		const { requestId, ...input } = body;
		checkSendId(requestId);
		if (requestId === undefined) return accept();
		const scope = idempotencyDigest('conversation', [blogRoot, conversation]);
		const key = idempotencyDigest(action, [scope, requestId]);
		const digest = idempotencyDigest(action, input);
		const fallback = unsaved.get(key);
		if (fallback && now() >= fallback.expires) unsaved.delete(key);
		const running = pending.get(key) ?? unsaved.get(key);
		if (running) {
			if (running.digest !== digest) throw Object.assign(new Error(t('同一发送编号对应了不同的消息')), { statusCode: 409 });
			return running.promise;
		}
		// A long wake-up in another chat must not block this chat. Store no text,
		// file paths, or attachments. The command finishes at acceptance, not turn end.
		const ledger = new IdempotencyLedger(join(blogRoot, '..', '.retainnote-cache', 'send-receipts', scope + '.json'), { now, expireOnRead: true });
		let receipt;
		const promise = ledger.run(key, action, input, async () => {
			receipt = { result: await accept() };
			return receipt.result;
		}).catch((error) => {
			if (!receipt) throw error;
			if (unsaved.size >= 1000) unsaved.delete(unsaved.keys().next().value);
			unsaved.set(key, { digest, promise: Promise.resolve(receipt.result), expires: now() + 7 * 86400000 });
			console.warn('[send-receipts] accepted, but could not persist receipt', error.code);
			return receipt.result;
		});
		pending.set(key, { promise, digest });
		try {
			return await promise;
		} finally {
			pending.delete(key);
		}
	};
}
