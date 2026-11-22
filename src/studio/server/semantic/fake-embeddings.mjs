import { createServer } from 'node:http';

/**
 * A stand-in for an embeddings service, for the tests (never a real one): OpenAI's `POST /v1/embeddings` over HTTP on
 * this machine, each input's vector made from its words' hashes (each Latin word, each pair of Chinese characters
 * side by side, a dimension apiece), so that texts sharing words come out near each other and the same text always
 * comes out the same. It keeps what it was asked (`inputs`), to count what an edit cost.
 */

export const FAKE_DIMS = 64;

/** The words a text is counted by: Latin words lowercased, and each two Chinese characters side by side. */
function words(text) {
	const found = [];
	for (const run of String(text).toLowerCase().match(/[a-z0-9]+|[㐀-鿿]+/gu) ?? []) {
		if (/^[a-z0-9]/u.test(run)) found.push(run);
		else if (run.length === 1) found.push(run);
		else for (let index = 0; index + 1 < run.length; index += 1) found.push(run.slice(index, index + 2));
	}
	return found;
}

/** FNV-1a, 32 bits. */
function hash(word) {
	let value = 0x811c9dc5;
	for (const char of word) {
		value ^= char.codePointAt(0);
		value = Math.imul(value, 0x01000193) >>> 0;
	}
	return value;
}

/** A text's vector: its words counted into FAKE_DIMS dimensions, the length made 1. */
export function fakeVector(text, dims = FAKE_DIMS) {
	const vector = new Array(dims).fill(0);
	for (const word of words(text)) vector[hash(word) % dims] += 1;
	const norm = Math.hypot(...vector) || 1;
	// Never all zeros (a text of marks only): one dimension of its own.
	if (!vector.some(Boolean)) vector[dims - 1] = 1;
	return vector.map((value) => value / norm);
}

/**
 * The stand-in, listening on a port of the system's (`baseUrl` once started). `key`: the key it takes (none: any).
 */
export class FakeEmbeddings {
	constructor({ key = '', dims = FAKE_DIMS } = {}) {
		this.key = key;
		this.dims = dims;
		/** Every input it was asked for, in order. */
		this.inputs = [];
		/** Each request's model. */
		this.models = [];
		this.server = createServer((request, response) => void this.#answer(request, response));
		this.baseUrl = '';
	}

	async start() {
		await new Promise((done) => this.server.listen(0, '127.0.0.1', done));
		this.baseUrl = `http://127.0.0.1:${this.server.address().port}/v1`;
		return this;
	}

	stop() {
		return new Promise((done) => this.server.close(() => done()));
	}

	async #answer(request, response) {
		const send = (status, body) => {
			response.writeHead(status, { 'content-type': 'application/json' });
			response.end(JSON.stringify(body));
		};
		if (request.method !== 'POST' || request.url !== '/v1/embeddings') return send(404, { error: { message: 'no such route' } });
		if (this.key && request.headers.authorization !== `Bearer ${this.key}`) return send(401, { error: { message: 'invalid api key' } });
		const chunks = [];
		for await (const chunk of request) chunks.push(chunk);
		let asked;
		try {
			asked = JSON.parse(Buffer.concat(chunks).toString('utf8'));
		} catch {
			return send(400, { error: { message: 'not JSON' } });
		}
		const inputs = Array.isArray(asked.input) ? asked.input : [asked.input];
		this.inputs.push(...inputs);
		this.models.push(asked.model);
		send(200, { object: 'list', model: asked.model, data: inputs.map((input, index) => ({ object: 'embedding', index, embedding: fakeVector(input, this.dims) })) });
	}
}
