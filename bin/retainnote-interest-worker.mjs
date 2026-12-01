#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { monitorInterests, qqInterestSender, runInterestWorker } from '../src/retainnote/server/notify/interest-worker.mjs';

const usage = 'node bin/retainnote-interest-worker.mjs --config PATH [--preview | --watch]';

try {
	const { values } = parseArgs({ options: {
		config: { type: 'string' },
		preview: { type: 'boolean' },
		watch: { type: 'boolean' },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		console.log(usage);
	} else {
		if (!values.config || (values.preview && values.watch)) throw new Error(usage);
		const path = await realpath(resolve(values.config));
		const {
			RETAINNOTE_INTEREST_MODEL_URL: baseUrl, RETAINNOTE_INTEREST_MODEL_KEY: apiKey, RETAINNOTE_INTEREST_MODEL: model,
			RETAINNOTE_INTEREST_QQ_APP_ID: appId, RETAINNOTE_INTEREST_QQ_SECRET: secret, RETAINNOTE_INTEREST_QQ_OWNER: owner,
		} = process.env;
		const url = baseUrl && new URL(baseUrl);
		if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !apiKey || !model) {
			throw new Error('Set RETAINNOTE_INTEREST_MODEL_URL (HTTPS base URL), RETAINNOTE_INTEREST_MODEL_KEY and RETAINNOTE_INTEREST_MODEL.');
		}
		if (!values.preview && (!appId || !secret || !owner)) {
			throw new Error('Set RETAINNOTE_INTEREST_QQ_APP_ID, RETAINNOTE_INTEREST_QQ_SECRET and RETAINNOTE_INTEREST_QQ_OWNER.');
		}
		const send = values.preview ? undefined : qqInterestSender({ appId, secret, owner });
		const recipient = values.preview ? null : createHash('sha256').update(JSON.stringify([appId, owner])).digest('hex');
		const tick = async () => runInterestWorker({
			config: { ...JSON.parse(await readFile(path, 'utf8')), ...(values.watch ? { mode: 'discovery' } : {}) },
			directory: `${path}.state`,
			model: { name: 'interest model', api: 'openai', baseUrl, apiKey, model },
			send,
			recipient,
			preview: values.preview,
		});
		const report = (result) => console.log(JSON.stringify(result));
		if (values.watch) {
			await monitorInterests(path, tick, report);
		} else {
			const result = await tick();
			report(result);
			if (result.status === 'search-failed' || result.status === 'unconfirmed' || result.error) process.exitCode = 1;
		}
	}
} catch (error) {
	// Provider errors can contain private material. Only emit errors generated here or a stable code.
	if (error instanceof SyntaxError) console.error('Invalid JSON in the configuration, state, or provider response.');
	else if (error.code) console.error(String(error.code));
	else console.error(error.message.startsWith('Set RETAINNOTE_') || error.message === usage ? error.message : 'Interest worker failed. Check configuration and provider availability.');
	process.exitCode = 1;
}
