import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const launcher = fileURLToPath(new URL('../../../../bin/retainnote-codex-catalog', import.meta.url));
const catalogOverride = (file) => `model_catalog_json=${JSON.stringify(file)}`;
const bundledEntry = () => createRequire(require.resolve('@agentclientprotocol/codex-acp')).resolve('@openai/codex/bin/codex.js');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const visible = (model) => model.visibility === 'list' && model.supported_in_api !== false;
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 256 && id.trim() === id && !/[\x00-\x1f\x7f]/u.test(id);

function entriesOf(doc) {
	if (!Array.isArray(doc?.models) || !doc.models.length ||
		!doc.models.every((model) => validId(model?.slug)) ||
		new Set(doc.models.map(({ slug }) => slug)).size !== doc.models.length) throw new Error('Invalid Codex catalog');
	return doc.models;
}

async function codex(args, { home, cwd, codexPath } = {}) {
	const command = codexPath || process.execPath;
	const { stdout } = await exec(command, codexPath ? args : [bundledEntry(), ...args], {
		cwd,
		env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, CODEX_HOME: home },
		timeout: 5000,
		maxBuffer: 8 * 1024 * 1024,
		windowsHide: true,
	});
	return stdout;
}

async function withHome(use) {
	const home = await mkdtemp(join(tmpdir(), 'retainnote-codex-catalog-'));
	try {
		return await use(home);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
}

function ranked(models) {
	return models.filter(visible).sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
}

function summarize(model, from, like) {
	return { slug: model.slug, name: model.display_name || model.slug, from, ...(like ? { like } : {}) };
}

export function synthesizeCodexCatalog(official, entries, format, key) {
	const templates = ranked(official);
	const fallback = templates.find((model) => model.slug === 'gpt-5.5') ?? templates[0];
	if (!fallback) throw new Error('No compatible official model template');
	const models = [];
	const summaries = [];
	for (const { id, contextWindow, name, hidden, native } of entries) {
		if (!validId(id) || id === key || (key && key.length >= 8 && id.includes(key))) throw new Error('Invalid provider model id');
		const unqualified = id.split('/').at(-1);
		const exact = templates.find((model) => model.slug === id);
		const family = templates.filter((model) => unqualified === model.slug || unqualified.startsWith(`${model.slug}-`))
			.sort((a, b) => b.slug.length - a.slug.length)[0];
		const base = exact ?? family ?? fallback;
		const compatible = exact || family ? {} : {
			tool_mode: null,
			multi_agent_version: null,
			use_responses_lite: false,
			apply_patch_tool_type: null,
			supports_image_detail_original: false,
		};
		const model = {
			...base,
			...compatible,
			slug: id,
			display_name: name && (!key || !name.includes(key)) ? name : exact?.display_name || id,
			visibility: hidden ? 'hide' : 'list',
			supported_in_api: true,
			priority: models.length,
			upgrade: null,
		};
		if (positive(contextWindow)) {
			model.context_window = contextWindow;
			model.max_context_window = contextWindow;
		}
		models.push(model);
		if (visible(model)) summaries.push(summarize(model, native && format === 'native' ? 'native' : exact ? 'official' : 'cloned', exact ? null : base.slug));
	}
	return { models: entriesOf({ models }), summaries };
}

export class CodexServiceCatalog {
	#runtime;

	constructor(folder, { run = codex, codexPath = process.env.CODEX_PATH } = {}) {
		this.folder = resolve(folder);
		this.run = run;
		this.codexPath = codexPath;
	}

	official() {
		if (!this.#runtime) {
			this.#runtime = withHome(async (home) => {
				const options = { home, cwd: home, codexPath: this.codexPath };
				const [versionOutput, catalog] = await Promise.all([
					this.run(['--version'], options), this.run(['debug', 'models', '--bundled'], options),
				]);
				const version = /\b(\d+\.\d+\.\d+(?:-[\w.-]+)?)\b/u.exec(versionOutput)?.[1];
				if (!version) throw new Error('Codex version unavailable');
				return { version, models: entriesOf(JSON.parse(catalog)) };
			}).catch((error) => {
				this.#runtime = undefined;
				throw error;
			});
		}
		return this.#runtime;
	}

	async builtins() {
		return ranked((await this.official()).models).map(({ slug, display_name }) => ({ slug, name: display_name || slug }));
	}

	/** codex-acp uses CODEX_CONFIG for threads, but model/list reads app-server startup config. */
	launchEnv(file) {
		return {
			CODEX_PATH: launcher,
			RETAINNOTE_CODEX_CATALOG_OVERRIDE: catalogOverride(file),
			RETAINNOTE_CODEX_EXECUTABLE: this.codexPath ?? '',
			...(this.codexPath ? {} : { RETAINNOTE_CODEX_NODE: process.execPath, RETAINNOTE_CODEX_ENTRY: bundledEntry() }),
		};
	}

	async publish(entries, format, key) {
		const official = await this.official();
		const { models, summaries } = synthesizeCodexCatalog(official.models, entries, format, key);
		if (!summaries.length) throw new Error('No visible models in provider catalog');
		const { digest } = await this.#publishModels(models);
		return { digest, models: summaries, format, publishedAt: new Date().toISOString() };
	}

	async extend(digest, ids, key) {
		const file = await this.verifiedPath(digest);
		if (!file) throw new Error('Codex catalog is missing');
		const models = entriesOf(JSON.parse(await readFile(file, 'utf8')));
		const all = new Map(models.map((model) => [model.slug, model]));
		const extra = synthesizeCodexCatalog((await this.official()).models, ids.map((id) => ({ id })), 'openai', key);
		for (const model of extra.models) all.set(model.slug, { ...model, priority: all.size });
		return (await this.#publishModels([...all.values()])).file;
	}

	async #publishModels(models) {
		const bytes = JSON.stringify({ models });
		const digest = hash(bytes);
		const file = this.file(digest);
		if (await this.verifiedPath(digest)) return { digest, file };
		await mkdir(this.folder, { recursive: true, mode: 0o700 });
		const scratch = join(this.folder, `.${randomUUID()}.tmp`);
		try {
			await writeFile(scratch, bytes, { flag: 'wx', mode: 0o600 });
			await withHome(async (home) => {
				const result = await this.run(['debug', 'models', '-c', catalogOverride(scratch)], { home, cwd: home, codexPath: this.codexPath });
				const actual = new Set(entriesOf(JSON.parse(result)).map(({ slug }) => slug));
				if (actual.size !== models.length || models.some(({ slug }) => !actual.has(slug))) throw new Error('Codex did not load the generated catalog');
			});
			await rename(scratch, file);
		} finally {
			await rm(scratch, { force: true });
		}
		return { digest, file };
	}

	file(digest) {
		return join(this.folder, `${digest}.json`);
	}

	async verifiedPath(digest) {
		if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/u.test(digest)) return null;
		const file = this.file(digest);
		try {
			return hash(await readFile(file)) === digest ? file : null;
		} catch {
			return null;
		}
	}
}
