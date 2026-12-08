import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';

const PROFILE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const HARNESS = new Set(['claude-code', 'codex']);
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/iu;
const MAX_TEXT = 240;

function fail(message, statusCode = 400) {
	return Object.assign(new Error(message), { statusCode });
}

function text(value, field, { required = true, max = MAX_TEXT } = {}) {
	if (typeof value !== 'string') {
		if (!required && value === undefined) return '';
		throw fail(`${field} must be text`);
	}
	const normalized = value.trim();
	if (required && !normalized) throw fail(`${field} is required`);
	if (normalized.length > max || /[\u0000-\u001f\u007f]/u.test(normalized)) throw fail(`${field} is invalid`);
	return normalized;
}

function baseUrl(value) {
	const raw = text(value, 'baseUrl', { max: 2000 });
	let parsed;
	try {
		parsed = new URL(raw);
	} catch {
		throw fail('baseUrl must be a valid HTTP URL');
	}
	const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase());
	if (!['https:', 'http:'].includes(parsed.protocol) || (parsed.protocol === 'http:' && !loopback)
		|| parsed.username || parsed.password || parsed.search || parsed.hash) {
		throw fail('baseUrl must use HTTPS, or HTTP on loopback, without embedded credentials');
	}
	return parsed.toString().replace(/\/$/u, '');
}

function cleanProfile(value) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	if (typeof value.id !== 'string' || !PROFILE_ID.test(value.id) || !HARNESS.has(value.harness)
		|| typeof value.provider !== 'string' || !PROVIDER_ID.test(value.provider)) return null;
	if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100) return null;
	if (typeof value.baseUrl !== 'string' || typeof value.model !== 'string' || !value.model.trim() || value.model.length > MAX_TEXT) return null;
	if (value.fastModel !== undefined && (typeof value.fastModel !== 'string' || value.fastModel.length > MAX_TEXT)) return null;
	if (typeof value.secretRef !== 'string' || !value.secretRef.startsWith(`retainnote:harness:${value.id}:`)
		|| !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/u.test(value.secretRef.split(':').at(-1))) return null;
	if (value.keyStyle !== undefined && !['bearer', 'x-api-key'].includes(value.keyStyle)) return null;
	try {
		return {
			id: value.id,
			harness: value.harness,
			name: text(value.name, 'name', { max: 100 }),
			provider: value.provider,
			baseUrl: baseUrl(value.baseUrl),
			model: text(value.model, 'model'),
			...(value.fastModel ? { fastModel: text(value.fastModel, 'fastModel') } : {}),
			...(value.keyStyle ? { keyStyle: value.keyStyle } : {}),
			secretRef: value.secretRef,
		};
	} catch {
		return null;
	}
}

function publicProfile(profile, hasKey = true) {
	const { secretRef: _secretRef, ...shown } = profile;
	return { ...shown, hasKey };
}

function escapeToml(value) {
	return JSON.stringify(value);
}

function codexConfig(profile) {
	return [
		'model_provider = "retainnote"',
		`model = ${escapeToml(profile.model)}`,
		'',
		'[model_providers.retainnote]',
		`name = ${escapeToml(profile.name)}`,
		`base_url = ${escapeToml(profile.baseUrl)}`,
		'wire_api = "responses"',
		'env_key = "OPENAI_API_KEY"',
		'',
	].join('\n');
}

async function writePrivateFile(path, content) {
	const temporary = `${path}.${randomUUID()}.tmp`;
	const handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
	try {
		await handle.writeFile(content, 'utf8');
		await handle.sync();
	} catch (error) {
		await handle.close();
		await rm(temporary, { force: true });
		throw error;
	}
	await handle.close();
	try {
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}

/**
 * User-owned Harness profiles. Secrets are held by an injected OS-keychain adapter and only resolved into a
 * short-lived environment when a process starts. `secretStore` implements `set(reference, value)`,
 * `get(reference)` and `delete(reference)`.
 */
export class HarnessProfiles {
	/** @param {{ settingsFile: string, runtimeRoot: string, secretStore: { set(ref: string, value: string): Promise<void>, get(ref: string): Promise<string | null>, delete(ref: string): Promise<void> } }} options */
	constructor({ settingsFile, runtimeRoot, secretStore }) {
		if (!settingsFile || !runtimeRoot) throw new TypeError('settingsFile and runtimeRoot are required');
		if (!secretStore || typeof secretStore.set !== 'function' || typeof secretStore.get !== 'function' || typeof secretStore.delete !== 'function') {
			throw new TypeError('secretStore must implement set, get and delete');
		}
		this.settingsFile = settingsFile;
		this.runtimeRoot = resolve(runtimeRoot);
		this.secretStore = secretStore;
	}

	async #profiles() {
		const profiles = (await readSettings(this.settingsFile)).harnessProfiles;
		return Array.isArray(profiles) ? profiles.map(cleanProfile).filter(Boolean) : [];
	}

	/** Creates or updates a profile. The raw key is sent only to `secretStore`, never to RetainNote settings. */
	async save(input) {
		if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Harness profile is invalid');
		const harness = text(input.harness, 'harness', { max: 32 });
		if (!HARNESS.has(harness)) throw fail('Unsupported Harness');
		const id = input.id ?? randomUUID();
		if (typeof id !== 'string' || !PROFILE_ID.test(id)) throw fail('id is invalid');
		const provider = text(input.provider, 'provider', { max: 80 });
		if (!PROVIDER_ID.test(provider)) throw fail('provider is invalid');
		const name = text(input.name, 'name', { max: 100 });
		const endpoint = baseUrl(input.baseUrl);
		const model = text(input.model, 'model');
		const fastModel = text(input.fastModel, 'fastModel', { required: false });
		const keyStyle = harness === 'claude-code' ? input.keyStyle ?? 'x-api-key' : input.keyStyle;
		if (keyStyle !== undefined && (harness !== 'claude-code' || !['bearer', 'x-api-key'].includes(keyStyle))) throw fail('keyStyle is invalid');
		const apiKey = input.apiKey === undefined ? undefined : text(input.apiKey, 'apiKey', { max: 4096 });
		let oldRef;
		let newRef;
		const next = {
			id, harness, name, provider, baseUrl: endpoint, model,
			...(fastModel ? { fastModel } : {}),
			...(keyStyle ? { keyStyle } : {}),
		};

		try {
			await updateSettings(this.settingsFile, async (settings) => {
				const kept = Array.isArray(settings.harnessProfiles) ? settings.harnessProfiles : [];
				const previous = cleanProfile(kept.find((profile) => profile?.id === id));
				if (input.id !== undefined && !previous) throw fail('Harness profile was not found', 404);
				if (previous && (previous.harness !== harness || previous.baseUrl !== endpoint || previous.provider !== provider)) {
					throw fail('Create a separate Harness profile for a different endpoint or provider', 409);
				}
				oldRef = previous?.secretRef;
				if (apiKey) {
					newRef = `retainnote:harness:${id}:${randomUUID()}`;
					await this.#secret('set', newRef, apiKey);
				} else if (!oldRef) throw fail('apiKey is required');
				const withoutThis = kept.filter((profile) => profile?.id !== id);
				return { ...settings, harnessProfiles: [...withoutThis, { ...next, secretRef: newRef ?? oldRef }] };
			});
		} catch (error) {
			if (newRef) await this.#secret('delete', newRef).catch(() => {});
			throw error;
		}
		if (oldRef && newRef) await this.#secret('delete', oldRef).catch(() => {});
		return publicProfile(next, Boolean(newRef || await this.#secret('get', oldRef).catch(() => null)));
	}

	/** Lists profile metadata without returning secret references or secret values. */
	async list() {
		return Promise.all((await this.#profiles()).map(async (profile) => publicProfile(profile, Boolean(await this.#secret('get', profile.secretRef).catch(() => null)))));
	}

	/** Removes a profile record and its keychain value, leaving its conversation history on disk. */
	async remove(id) {
		if (typeof id !== 'string' || !PROFILE_ID.test(id)) throw fail('id is invalid');
		let previous;
		await updateSettings(this.settingsFile, (settings) => {
			const kept = Array.isArray(settings.harnessProfiles) ? settings.harnessProfiles : [];
			previous = cleanProfile(kept.find((profile) => profile?.id === id));
			if (!previous) throw fail('Harness profile was not found', 404);
			return { ...settings, harnessProfiles: kept.filter((profile) => profile?.id !== id) };
		});
		await this.#secret('delete', previous.secretRef);
		return { removed: true, id };
	}

	/** Returns an isolated environment and config directory for one installed Harness profile. */
	async runtime(id) {
		if (typeof id !== 'string' || !PROFILE_ID.test(id)) throw fail('id is invalid');
		const profile = (await this.#profiles()).find((entry) => entry.id === id);
		if (!profile) throw fail('Harness profile was not found', 404);
		const apiKey = await this.#secret('get', profile.secretRef);
		if (!apiKey) throw fail('Harness profile API key is missing from the system keychain', 409);
		const configDir = await this.#runtimeDirectory(id);
		if (profile.harness === 'codex') await writePrivateFile(join(configDir, 'config.toml'), codexConfig(profile));
		const env = profile.harness === 'codex'
			? { CODEX_HOME: configDir, OPENAI_API_KEY: apiKey }
			: {
				CLAUDE_CONFIG_DIR: configDir,
				ANTHROPIC_BASE_URL: profile.baseUrl,
				ANTHROPIC_API_KEY: profile.keyStyle === 'bearer' ? '' : apiKey,
				ANTHROPIC_AUTH_TOKEN: profile.keyStyle === 'bearer' ? apiKey : '',
				ANTHROPIC_MODEL: profile.model,
				ANTHROPIC_DEFAULT_OPUS_MODEL: profile.model,
				ANTHROPIC_DEFAULT_SONNET_MODEL: profile.model,
				ANTHROPIC_DEFAULT_HAIKU_MODEL: profile.fastModel || profile.model,
				CLAUDE_CODE_SUBAGENT_MODEL: profile.fastModel || profile.model,
				API_TIMEOUT_MS: '600000',
				CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
			};
		return { profile: publicProfile(profile), configDir, env };
	}

	async #secret(method, reference, value) {
		try {
			return await this.secretStore[method](reference, value);
		} catch {
			throw fail('Harness credential store is unavailable', 503);
		}
	}

	async #runtimeDirectory(id) {
		const target = join(this.runtimeRoot, id);
		await mkdir(this.runtimeRoot, { recursive: true, mode: 0o700 });
		if (!(await lstat(this.runtimeRoot)).isDirectory()) throw fail('Harness runtime root is unsafe', 500);
		await mkdir(target, { recursive: true, mode: 0o700 });
		if (!(await lstat(target)).isDirectory()) throw fail('Harness runtime directory is unsafe', 500);
		return realpath(target);
	}
}

/** In-memory test/store adapter. Production wiring must provide the OS keychain implementation. */
export function memoryHarnessSecretStore() {
	const values = new Map();
	return {
		async set(reference, value) { values.set(reference, value); },
		async get(reference) { return values.get(reference) ?? null; },
		async delete(reference) { values.delete(reference); },
	};
}
