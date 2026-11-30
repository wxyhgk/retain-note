import { t } from '@blog/i18n/index.mjs';
import { join } from 'node:path';
import { AcpAgentInstaller, binaryDistribution, platformId } from './acp-agent-installer.mjs';
import { acpCatalogProfile, customAgentDistribution } from './agent-settings.mjs';

const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';
const MAX_BYTES = 4 * 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const QUERY_MAX = 100;
const RESULTS_MAX = 50;

function jsonText(value, limit) {
	return typeof value === 'string' ? [...value].slice(0, limit).join('') : '';
}

async function readBounded(response) {
	const declared = Number(response.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_BYTES) throw Object.assign(new Error(t('ACP Agent 目录响应过大')), { statusCode: 413 });
	const reader = response.body?.getReader();
	if (!reader) throw Object.assign(new Error(t('ACP Agent 目录响应为空')), { statusCode: 502 });
	const chunks = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_BYTES) {
				await reader.cancel();
				throw Object.assign(new Error(t('ACP Agent 目录响应过大')), { statusCode: 413 });
			}
			chunks.push(Buffer.from(value));
		}
	} finally {
		reader.releaseLock();
	}
	return Buffer.concat(chunks).toString('utf8');
}

function packageOf(distribution, kind) {
	const value = distribution?.[kind];
	if (!value || typeof value !== 'object' || typeof value.package !== 'string') return null;
	const packageName = value.package.trim();
	if (!pinnedPackage(packageName, kind)) return null;
	if (value.args !== undefined && (!Array.isArray(value.args) || value.args.length > 32
		|| value.args.some((arg) => typeof arg !== 'string' || arg.length > 500))) return null;
	const args = value.args ?? [];
	return packageName ? { package: packageName, args } : null;
}

function pinnedPackage(value, kind) {
	if (kind === 'uvx') return /==\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(value);
	const marker = value.startsWith('@') ? value.indexOf('@', value.indexOf('/') + 1) : value.lastIndexOf('@');
	return marker > 0 && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(value.slice(marker + 1));
}

function versionOfPackage(value, kind) {
	if (kind === 'uvx') return value.slice(value.lastIndexOf('==') + 2);
	const marker = value.startsWith('@') ? value.indexOf('@', value.indexOf('/') + 1) : value.lastIndexOf('@');
	return value.slice(marker + 1);
}

function manifestVersion(value) {
	return typeof value === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/u.test(value);
}

function safeEntry(entry) {
	if (!entry || typeof entry !== 'object' || !ID.test(entry.id ?? '') || !entry.distribution || typeof entry.distribution !== 'object') return null;
	const distributions = {};
	for (const kind of ['npx', 'uvx']) {
		const item = packageOf(entry.distribution, kind);
		if (item) distributions[kind] = item;
	}
	for (const [platform, value] of Object.entries(entry.distribution.binary ?? {})) {
		if (!/^(?:darwin|linux|windows)-(?:aarch64|x86_64)$/u.test(platform)) continue;
		// A catalog binary is code that RetainNote will execute locally. Do not
		// expose it for approval unless its archive identity can be verified.
		if (typeof value?.sha256 !== 'string' || !/^[a-f0-9]{64}$/iu.test(value.sha256)) continue;
		const item = binaryDistribution({ archive: value?.archive, command: value?.cmd, sha256: value?.sha256, args: value?.args });
		if (item) (distributions.binary ??= {})[platform] = item;
	}
	if (!Object.keys(distributions).length) return null;
	return {
		id: entry.id,
		name: jsonText(entry.name, 100) || entry.id,
		version: jsonText(entry.version, 40),
		description: jsonText(entry.description, 500),
		repository: typeof entry.repository === 'string' && /^https:\/\//u.test(entry.repository) ? entry.repository.slice(0, 500) : null,
		distributions,
	};
}
async function catalog(fetchImpl, signal) {
	let response;
	try {
		response = await fetchImpl(REGISTRY_URL, {
			headers: { accept: 'application/json' },
			signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
		});
	} catch (error) {
		if (error instanceof DOMException && error.name === 'AbortError') throw error;
		throw Object.assign(new Error(t('暂时无法读取 ACP Agent 目录')), { statusCode: 503 });
	}
	if (!response.ok) throw Object.assign(new Error(t('ACP Agent 目录返回 HTTP {status}', { status: response.status })), { statusCode: 502 });
	let data;
	try { data = JSON.parse(await readBounded(response)); }
	catch (error) {
		if (Number.isInteger(error?.statusCode)) throw error;
		throw Object.assign(new Error(t('ACP Agent 目录格式无效')), { statusCode: 502 });
	}
	if (!Array.isArray(data?.agents) || data.agents.length > 10_000) throw Object.assign(new Error(t('ACP Agent 目录格式无效')), { statusCode: 502 });
	return data.agents.map(safeEntry).filter(Boolean);
}

function quoteArg(value) {
	return `"${String(value).replace(/[\\"$`]/gu, '\\$&')}"`;
}

function commandFor(entry, kind) {
	const selected = entry.distributions[kind];
	if (!selected) throw Object.assign(new Error(t('这个 Agent 没有 {kind} 安装包', { kind })), { statusCode: 400 });
	if (kind === 'npx') return ['npx', '--yes', selected.package, ...selected.args];
	const packageName = selected.package.split(/[<>=!~[]/u, 1)[0].split('@').filter(Boolean).at(-1) ?? '';
	if (!packageName) throw Object.assign(new Error(t('uvx 安装包名称无效')), { statusCode: 400 });
	return ['uvx', '--from', selected.package, packageName, ...selected.args];
}

function commandLine(argv) {
	return argv.map(quoteArg).join(' ');
}

/** ACP registry discovery and explicitly approved runtime registration for the AI panel. */
export function createAcpAgentCatalogCapability({ agentSettings, fetchImpl = fetch, installer, cacheFolder = join(process.cwd(), '.retainnote-cache', 'acp-agents'), platform = platformId() }) {
	const binaryInstaller = installer ?? new AcpAgentInstaller(cacheFolder, { fetchImpl });
	return {
		id: 'acp-agents',
		version: 2,
		nodes: {
			'/agents/acp-registry/search': { action: 'search' },
			'/agents/acp-registry/connect': { action: 'connect' },
		},
		operations: {
			search: {
				access: 'read',
				description: 'Search the official ACP Agent catalog. Results include whether RetainNote MCP tools are verified to work with each Agent.',
				inputSchema: {
					type: 'object', properties: { query: { type: 'string', maxLength: QUERY_MAX } },
					additionalProperties: false,
				},
				async execute({ query = '' }, context) {
					if (typeof query !== 'string' || query.length > QUERY_MAX) throw Object.assign(new Error(t('搜索内容无效')), { statusCode: 400 });
					const words = query.toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
					const entries = await catalog(fetchImpl, context?.signal);
					return entries.filter((entry) => (entry.distributions.npx || entry.distributions.uvx || entry.distributions.binary?.[platform]))
						.filter((entry) => {
						const haystack = `${entry.id} ${entry.name} ${entry.description}`.toLocaleLowerCase();
						return words.every((word) => haystack.includes(word));
					}).slice(0, RESULTS_MAX).map((entry) => {
						const { binary = {}, ...other } = entry.distributions;
						const compatibility = acpCatalogProfile(entry.id);
						return {
							...entry,
							retainnoteMcp: compatibility.supportsMcpServers,
							compatibilityVerified: compatibility.verified,
							mcpServersAccepted: compatibility.acceptsMcpServers,
							mcpServersDelivered: compatibility.deliversMcpServers,
							distributions: {
								...other,
								...(binary[platform] ? { binary: { [platform]: binary[platform] } } : {}),
							},
						};
					});
				},
			},
			connect: {
				access: 'write',
				permission: 'confirm',
				description: 'Connect an ACP Agent from the official catalog, or register a pinned custom npx/uvx ACP package. For custom packages set source="custom", name, version, distribution, package, and optional args/runtime requirements. The user must approve the exact package. MCP compatibility comes only from trusted host metadata; unknown agents do not receive RetainNote MCP tools.',
				inputSchema: {
					type: 'object',
					properties: {
						id: { type: 'string', pattern: ID.source, maxLength: 64 },
						version: { type: 'string', maxLength: 40 },
						distribution: { type: 'string', enum: ['npx', 'uvx', 'binary'] },
						source: { type: 'string', enum: ['official', 'custom'] },
						name: { type: 'string', minLength: 1, maxLength: 100 },
						description: { type: 'string', maxLength: 500 },
						repository: { type: 'string', maxLength: 500, pattern: '^https://' },
						package: { type: 'string', maxLength: 300 },
						args: { type: 'array', maxItems: 32, items: { type: 'string', maxLength: 500 } },
						nodeRequired: { type: 'string', maxLength: 40 },
						uvRequired: { type: 'string', maxLength: 40 },
						platform: { type: 'string', maxLength: 40 },
						archive: { type: 'string', maxLength: 1000 },
						command: { type: 'string', maxLength: 500 },
						sha256: { type: 'string', pattern: '^[a-f0-9]{64}$', maxLength: 64 },
					},
					required: ['id', 'version', 'distribution'], additionalProperties: false,
				},
				async execute({ id, version, distribution, source = 'official', name, description = '', repository, package: approvedPackage, args = [], nodeRequired, uvRequired, platform: approvedPlatform, archive, command, sha256 }, context) {
					if (context?.desktop !== true || context?.remote === true || context?.readOnly === true || context?.canWrite?.() === false) {
						throw Object.assign(new Error(t('只能在 RetainNote.app 桌面 AI 对话中接入 Agent')), { statusCode: 403 });
					}
					if (source === 'custom') {
						if (!ID.test(id ?? '') || typeof name !== 'string' || !name.trim() || name.length > 100
							|| !manifestVersion(version) || !['npx', 'uvx'].includes(distribution)
							|| !pinnedPackage(approvedPackage, distribution) || versionOfPackage(approvedPackage, distribution) !== version
							|| !Array.isArray(args) || args.length > 32 || args.some((arg) => typeof arg !== 'string' || arg.length > 500)
							|| (description && (typeof description !== 'string' || description.length > 500))
							|| (repository !== undefined && (typeof repository !== 'string' || repository.length > 500 || !/^https:\/\//u.test(repository)))) {
							throw Object.assign(new Error(t('自定义 ACP Agent 清单无效')), { statusCode: 400 });
						}
						if (acpCatalogProfile(id).verified) throw Object.assign(new Error(t('官方 ACP Agent ID 不能通过自定义清单覆盖')), { statusCode: 409 });
						const metadata = customAgentDistribution({
							kind: distribution,
							package: approvedPackage,
							version,
							args,
							source: 'custom',
							...(nodeRequired !== undefined ? { nodeRequired } : {}),
							...(uvRequired !== undefined ? { uvRequired } : {}),
						});
						if (!metadata) throw Object.assign(new Error(t('自定义 ACP Agent 运行时要求无效')), { statusCode: 400 });
						const entry = { id, name: name.trim(), version, distributions: { [distribution]: { package: approvedPackage, args } } };
						const agent = await agentSettings.addCustom({
							id,
							name: name.trim(),
							acp: commandLine(commandFor(entry, distribution)),
							service: 'native',
							distribution: metadata,
							...(description ? { description } : {}),
							...(repository ? { repository } : {}),
						});
						return { agent, package: `${distribution}:${approvedPackage}`, requiresFirstLaunchDownload: true, retainnoteMcp: acpCatalogProfile(id).supportsMcpServers };
					}
					if (source !== 'official') throw Object.assign(new Error(t('ACP Agent 来源无效')), { statusCode: 400 });
					const entries = await catalog(fetchImpl, context?.signal);
					const entry = entries.find((candidate) => candidate.id === id);
					if (!entry) throw Object.assign(new Error(t('ACP Agent 目录里没有这个 ID')), { statusCode: 404 });
					if (entry.version !== version) {
						throw Object.assign(new Error(t('ACP Agent 目录中的版本或安装包已变化，请重新搜索')), { statusCode: 409 });
					}
					let argv;
					if (distribution === 'binary') {
						const selected = entry.distributions.binary?.[platform];
						if (!selected || approvedPlatform !== platform || selected.archive !== archive || selected.command !== command || selected.sha256 !== sha256) {
							throw Object.assign(new Error(t('ACP Agent 目录中的版本或安装包已变化，请重新搜索')), { statusCode: 409 });
						}
						const installed = await binaryInstaller.install(entry, platform, context?.signal);
						argv = [installed, ...selected.args];
					} else {
						if (entry.distributions[distribution]?.package !== approvedPackage) {
							throw Object.assign(new Error(t('ACP Agent 目录中的版本或安装包已变化，请重新搜索')), { statusCode: 409 });
						}
						argv = commandFor(entry, distribution);
					}
					const agent = await agentSettings.addCustom({
						id: entry.id,
						name: entry.name,
						acp: commandLine(argv),
						service: 'native',
						...(distribution !== 'binary' ? {
							distribution: customAgentDistribution({
								kind: distribution,
								package: entry.distributions[distribution].package,
								version: entry.version,
								args: entry.distributions[distribution].args,
								source: 'official',
							}),
						} : {}),
						...(entry.description ? { description: entry.description } : {}),
						...(entry.repository ? { repository: entry.repository } : {}),
					});
					return {
						agent,
						package: distribution === 'binary' ? `${platform}:${archive}` : `${distribution}:${approvedPackage}`,
						requiresFirstLaunchDownload: distribution !== 'binary',
						retainnoteMcp: acpCatalogProfile(entry.id).supportsMcpServers,
					};
				},
			},
		},
	};
}
