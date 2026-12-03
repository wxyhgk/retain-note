// A stand-in for a service of OpenAI's Responses API (Codex's services: server/ai/codex-services.mjs), on this machine:
// `GET /v1/models` lists its models, `POST /v1/responses` answers 「好（<model>）」 as events (streamed, as Codex asks),
// or as one JSON body when not asked to stream. `responses: false`: a service without the Responses API (404 there, as
// one that only has chat completions); `stream: false`: one that answers it in one piece even when asked to stream;
// `key`: the key it takes (another refused, 401). What it was asked is kept in `log`.
import { createServer } from 'node:http';

/**
 * @param {{ responses?: boolean, stream?: boolean, key?: string | null, models?: string[] }} [options]
 * @returns {Promise<{ base: string, log: Array<{ method: string, path: string, auth: string | null, model: string | null }>, close(): Promise<void> }>}
 */
export function fakeResponses({ responses = true, stream = true, key = null, models = ['fake-model-1', 'fake-model-2'] } = {}) {
	const log = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		let asked = {};
		try {
			asked = JSON.parse(body || '{}');
		} catch {
			// Not JSON: nothing asked.
		}
		const path = new URL(request.url ?? '/', 'http://localhost').pathname;
		log.push({ method: request.method ?? '', path, auth: request.headers.authorization ?? null, model: typeof asked.model === 'string' ? asked.model : null });
		const json = (status, value) => {
			response.writeHead(status, { 'content-type': 'application/json' });
			response.end(JSON.stringify(value));
		};
		if (key && request.headers.authorization !== `Bearer ${key}`) return json(401, { error: { message: 'Incorrect API key provided' } });
		if (request.method === 'GET' && path === '/v1/models') return json(200, { object: 'list', data: models.map((id) => ({ id, object: 'model' })) });
		if (request.method === 'POST' && path === '/v1/responses' && responses) {
			if (!models.includes(asked.model)) return json(404, { error: { message: `The model \`${asked.model}\` does not exist`, code: 'model_not_found' } });
			const text = `好（${asked.model}）`;
			const usage = { input_tokens: 3, output_tokens: 2, total_tokens: 5, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
			const message = { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
			if (!asked.stream || !stream) return json(200, { id: 'resp_1', object: 'response', status: 'completed', model: asked.model, output: [message], usage });
			response.writeHead(200, { 'content-type': 'text/event-stream' });
			const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
			send('response.created', { response: { id: 'resp_1', object: 'response', status: 'in_progress', model: asked.model, output: [] } });
			send('response.output_item.added', { output_index: 0, item: { ...message, status: 'in_progress', content: [] } });
			send('response.output_text.delta', { output_index: 0, item_id: 'msg_1', content_index: 0, delta: text });
			send('response.output_item.done', { output_index: 0, item: message });
			send('response.completed', { response: { id: 'resp_1', object: 'response', status: 'completed', model: asked.model, output: [message], usage } });
			return response.end();
		}
		json(404, { error: { message: 'Not Found' } });
	});
	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			resolve({ base: `http://127.0.0.1:${port}/v1`, log, close: () => new Promise((done) => server.close(() => done())) });
		});
	});
}
