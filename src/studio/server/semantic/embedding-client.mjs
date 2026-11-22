// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/knowledge/embeddingClient.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors.
import { t } from '@blog/i18n/index.mjs';

/**
 * Vectors from any service that speaks OpenAI's `POST {baseUrl}/embeddings` (a local Ollama's bge-m3, SiliconFlow,
 * OpenAI…): inputs sent EMBED_BATCH_SIZE at a time, in order. How long a vector is, is never assumed: the first answer
 * says, and every other must agree. `fetchImpl` is the tests' stand-in.
 */

export const EMBED_BATCH_SIZE = 16;
export const EMBED_TIMEOUT_MS = 60_000;

/**
 * An error of the service as the author can act on it: the service's own words when it gave some, which kind (key,
 * model or address) when that is clear. `connection`: the service could not be asked at all (or turned the key or
 * model down), so asking it again for the next source would fail the same way.
 */
export class EmbeddingError extends Error {
	constructor(message, { connection = false } = {}) {
		super(message);
		this.name = 'EmbeddingError';
		this.connection = connection;
	}
}

/** What went wrong, from the status and the body of an answer that is not OK. */
export function formatEmbeddingHttpError(status, statusText, bodyText) {
	let message = `HTTP ${status} ${statusText}`.trim();
	try {
		const said = JSON.parse(bodyText);
		if (said?.error?.message) message = said.error.message;
		else if (typeof said?.error === 'string' && said.error) message = said.error;
		else if (typeof said?.message === 'string' && said.message) message = said.message;
	} catch {
		// Not JSON: the status line as it is.
	}
	if (status === 401 || status === 403) return t('向量模型的服务不认这个 key（{status}）：{message}', { status, message });
	if (status === 404) return t('向量模型的服务没有这个模型或地址（404）：{message}', { status, message });
	return message;
}

/** The address of `/embeddings` from what the author wrote: `…/v1`, `…/v1/`, or the whole `…/v1/embeddings`. */
export function embeddingsUrl(baseUrl) {
	return `${String(baseUrl).trim().replace(/\/+$/u, '').replace(/\/embeddings$/u, '')}/embeddings`;
}

function parseEmbeddingResponse(json, expected) {
	const data = json?.data;
	if (!Array.isArray(data) || data.length !== expected) {
		throw new EmbeddingError(t('向量模型的回答不对：应有 {expected} 个向量，得到 {got}', { expected, got: Array.isArray(data) ? data.length : typeof data }));
	}
	// In the order asked, by `index` when the service gives it (OpenAI's does; it may answer out of order).
	const ordered = data.every((item) => Number.isInteger(item?.index)) ? [...data].sort((a, b) => a.index - b.index) : data;
	return ordered.map((item, index) => {
		const vector = item?.embedding;
		if (!Array.isArray(vector) || !vector.length || !vector.every((value) => typeof value === 'number')) {
			throw new EmbeddingError(t('向量模型的回答不对：第 {index} 个不是一串数', { index }));
		}
		return vector;
	});
}

async function embedBatch(target, inputs, timeoutMs, fetchImpl) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		let answer;
		try {
			answer = await fetchImpl(embeddingsUrl(target.baseUrl), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...(target.apiKey ? { Authorization: `Bearer ${target.apiKey}` } : {}) },
				body: JSON.stringify({ model: target.model, input: inputs }),
				signal: controller.signal,
			});
		} catch (error) {
			if (error?.name === 'AbortError') throw new EmbeddingError(t('向量模型 {seconds} 秒没有回答', { seconds: Math.round(timeoutMs / 1000) }), { connection: true });
			throw new EmbeddingError(t('连不上向量模型的服务（{url}）：{message}', { url: embeddingsUrl(target.baseUrl), message: error?.cause?.message ?? error?.message ?? String(error) }), { connection: true });
		}
		if (!answer.ok) {
			const body = await answer.text().catch(() => '');
			// The key, the model or the address wrong: every other source would be turned down too.
			throw new EmbeddingError(formatEmbeddingHttpError(answer.status, answer.statusText, body), { connection: [401, 403, 404, 429].includes(answer.status) || answer.status >= 500 });
		}
		return parseEmbeddingResponse(await answer.json(), inputs.length);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Each input's vector, in order; all of them or an error.
 * @param {{ baseUrl: string, apiKey?: string, model: string }} target
 * @param {string[]} inputs
 * @param {{ batchSize?: number, timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ vectors: number[][], dims: number }>}
 */
export async function embedInputs(target, inputs, { batchSize = EMBED_BATCH_SIZE, timeoutMs = EMBED_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
	if (!target?.baseUrl) throw new EmbeddingError(t('还没有填向量模型的接口地址'), { connection: true });
	if (!target.model) throw new EmbeddingError(t('还没有填向量模型的名字'), { connection: true });
	if (!Array.isArray(inputs) || !inputs.length) throw new EmbeddingError(t('没有要算向量的文字'));
	if (inputs.some((text) => typeof text !== 'string' || !text.trim())) throw new EmbeddingError(t('要算向量的文字里有空的'));
	const vectors = [];
	let dims = 0;
	for (let start = 0; start < inputs.length; start += batchSize) {
		for (const vector of await embedBatch(target, inputs.slice(start, start + batchSize), timeoutMs, fetchImpl)) {
			dims ||= vector.length;
			if (vector.length !== dims) throw new EmbeddingError(t('向量模型给的向量长短不一（{dims} 和 {got}）', { dims, got: vector.length }));
			vectors.push(vector);
		}
	}
	return { vectors, dims };
}
