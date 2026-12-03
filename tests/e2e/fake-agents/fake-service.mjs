// A stand-in for a model service on this machine (设置 › AI › 服务: server/ai/ai-services.mjs), speaking any of the three
// APIs the panel's AIs speak: OpenAI's Chat Completions (`POST /v1/chat/completions`), OpenAI's Responses (`POST
// /v1/responses`, streamed as Codex asks) and Anthropic's Messages (`POST /v1/messages`); its models listed by OpenAI's
// `GET /v1/models` (`list: false`: it lists none) and, asked as Anthropic asks (with `anthropic-version`), Anthropic's.
// Each answers 「好（<model>）」, or, asked 「问服务」 (an AI's stand-in asking it), 「<name> 收到（<model>）」. `key`: the key it
// takes (as a bearer token; asked as Anthropic asks, as `x-api-key` alone where `keyStyle` is it); another refused, 401. What it was asked is kept
// in `log`; `setListing(false)`: it stops listing its models (a catalog that fails later). `base`: its OpenAI address (…/v1); `anthropic`: its Anthropic one (without /v1).
import { createServer } from 'node:http';

/**
 * @param {{ name?: string, chat?: boolean, responses?: boolean, anthropic?: boolean, key?: string | null, keyStyle?: 'bearer' | 'x-api-key', models?: string[], list?: boolean }} [options]
 * @returns {Promise<{ base: string, anthropic: string, log: Array<{ method: string, path: string, auth: string | null, apiKey: string | null, model: string | null, said: string | null }>, setListing(on: boolean): void, close(): Promise<void> }>}
 */
export function fakeService({ name = '假服务', chat = true, responses = false, anthropic = false, key = null, keyStyle = 'bearer', models = ['fake-model-1', 'fake-model-2'], list = true } = {}) {
	const log = [];
	let listing = list;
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
		const lastWords = (messages) => {
			const last = Array.isArray(messages) ? messages.at(-1) : null;
			const content = last?.content;
			return typeof content === 'string' ? content : Array.isArray(content) ? content.map((part) => part?.text ?? '').join('') : '';
		};
		const said = path.endsWith('/responses') ? lastWords(asked.input) : lastWords(asked.messages);
		const bearer = request.headers.authorization ?? null;
		const apiKey = request.headers['x-api-key'] ?? null;
		log.push({ method: request.method ?? '', path, auth: bearer, apiKey: typeof apiKey === 'string' ? apiKey : null, model: typeof asked.model === 'string' ? asked.model : null, said: said || null });
		const json = (status, value) => {
			response.writeHead(status, { 'content-type': 'application/json' });
			response.end(JSON.stringify(value));
		};
		const anthropicAsked = Boolean(request.headers['anthropic-version']);
		const keyed = !key || (anthropicAsked && keyStyle === 'x-api-key' ? apiKey === key : bearer === `Bearer ${key}`);
		if (!keyed) return json(401, anthropicAsked ? { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } : { error: { message: 'Incorrect API key provided' } });
		const answer = (model) => (said.includes('问服务') ? `${name} 收到（${model}）` : `好（${model}）`);
		const unknown = () => json(404, { error: { message: `The model \`${asked.model}\` does not exist`, code: 'model_not_found' } });
		if (request.method === 'GET' && path === '/v1/models') {
			if (!listing) return json(404, { error: { message: 'Not Found' } });
			if (anthropicAsked) return anthropic ? json(200, { data: models.map((id) => ({ type: 'model', id, display_name: id })), has_more: false }) : json(404, { error: { message: 'Not Found' } });
			return json(200, { object: 'list', data: [...models.map((id) => ({ id, object: 'model' })), { id: 'text-embedding-3-small', object: 'model' }] });
		}
		if (request.method === 'POST' && path === '/v1/chat/completions' && chat) {
			if (!models.includes(asked.model)) return unknown();
			const text = answer(asked.model);
			if (asked.stream) {
				response.writeHead(200, { 'content-type': 'text/event-stream' });
				response.write(`data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', model: asked.model, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\n`);
				response.write(`data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', model: asked.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}\n\n`);
				response.write('data: [DONE]\n\n');
				return response.end();
			}
			return json(200, { id: 'c1', object: 'chat.completion', model: asked.model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } });
		}
		if (request.method === 'POST' && path === '/v1/responses' && responses) {
			if (!models.includes(asked.model)) return unknown();
			const text = answer(asked.model);
			const message = { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
			const usage = { input_tokens: 3, output_tokens: 2, total_tokens: 5 };
			if (!asked.stream) return json(200, { id: 'resp_1', object: 'response', status: 'completed', model: asked.model, output: [message], usage });
			response.writeHead(200, { 'content-type': 'text/event-stream' });
			const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
			send('response.created', { response: { id: 'resp_1', object: 'response', status: 'in_progress', model: asked.model, output: [] } });
			send('response.output_text.delta', { output_index: 0, item_id: 'msg_1', content_index: 0, delta: text });
			send('response.completed', { response: { id: 'resp_1', object: 'response', status: 'completed', model: asked.model, output: [message], usage } });
			return response.end();
		}
		if (request.method === 'POST' && path === '/v1/messages' && anthropic) {
			if (!models.includes(asked.model)) return json(404, { type: 'error', error: { type: 'not_found_error', message: `model: ${asked.model}` } });
			return json(200, { id: 'msg_1', type: 'message', role: 'assistant', model: asked.model, content: [{ type: 'text', text: answer(asked.model) }], stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 2 } });
		}
		json(404, { error: { message: 'Not Found' } });
	});
	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			resolve({ base: `http://127.0.0.1:${port}/v1`, anthropic: `http://127.0.0.1:${port}`, log, setListing: (on) => (listing = on), close: () => new Promise((done) => server.close(() => done())) });
		});
	});
}
