import { createServer } from 'node:http';

import { formulaOf, parseQcOutput } from '@blog/compute/parsers/qc/qc.mjs';

import { MAX_OUTPUT_BYTES } from './limits.mjs';

function send(response, status, body) {
	response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
	response.end(JSON.stringify(body));
}

async function parse(request, response) {
	let size = 0;
	const chunks = [];
	for await (const chunk of request) {
		size += chunk.length;
		if (size > MAX_OUTPUT_BYTES) {
			send(response, 413, { error: '输出文件超过 8 MiB' });
			return;
		}
		chunks.push(chunk);
	}

	let output;
	try {
		output = parseQcOutput(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
	} catch {
		send(response, 422, { error: '读不到有效的 UTF-8 量化输出' });
		return;
	}
	if (!output) {
		send(response, 422, { error: '未识别为 Gaussian 或 ORCA 输出' });
		return;
	}

	const { program, version, method, reference, basis, route, jobs, charge, multiplicity, terminated, errors, energy, optimization, atoms, imaginary } = output;
	send(response, 200, {
		program, version, method, reference, basis, route, jobs, charge, multiplicity, terminated,
		error: errors[0]?.slice(0, 160) ?? null,
		energy: Number.isFinite(energy) ? energy : null,
		converged: optimization?.converged ?? null,
		formula: atoms?.length ? formulaOf(atoms) : null,
		imaginary,
	});
}

createServer((request, response) => {
	if (request.method === 'GET' && request.url === '/health') return send(response, 200, { ready: true });
	if (request.method !== 'POST' || request.url !== '/parse') return send(response, 404, { error: '没有这个接口' });
	void parse(request, response).catch(() => {
		if (!response.headersSent && !response.destroyed) send(response, 500, { error: '解析输出失败' });
	});
}).listen(Number(process.env.PORT), process.env.RETAINNOTE_APP_HOST);
