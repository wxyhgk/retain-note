import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, Ellipsis, FlaskConical, Pencil, Plus, RefreshCw, Search, Trash2 } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { Switch } from '@retainnote/ui/switch';
import { addAiServiceTo, aiServices, configureAiService, deleteAiService, listAiServiceModels, refreshAiServiceCatalog, testAiServiceModel, updateAiService, useAiService, type AiService, type AiServicesShown, type CodexCatalog, type ServiceCatalog, type ServiceKind, type ServiceModelTest, type ServicePreset, type ServiceProtocol } from '../../api/client';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { LOGOS, type Vendor } from '../../ai/logos/logos';
import { Field, KeyLink, Result, failure, quiet, type Said } from './models-parts';
import { Fold, StateIcon, StateLine } from './settings-parts';
import type { ModelsHost } from './ModelsSettings';
import { CodexCatalogError, CodexSourceChoice, codexDefaultSource, codexFailureReason, codexModelNote, codexPublished, codexSourceName, codexSummary, type CodexSource } from './codex-catalog-parts';
import { askConfirm } from './Confirm';

// The services of 设置 › AI, on each AI's own page (2026-12-03: an AI first, then what it runs on — 「Claude Code ·
// DeepSeek」 — not one page of keys for all): Claude Code's, Codex's, pi's, OpenCode's own setting and the services added
// for it (server/ai/ai-services.mjs keeps them in one list: a key saved for one AI is offered to the next, 「用已存的
// key」). 「加一家」: the kinds this AI can drive, as a gallery; then the key (the address filled in), 检查, 保存. One list
// (2026-12-03 again): the AI's own setting its first row, a radio dot for the one new conversations begin on, ⋯ for the rest.

const PROTOCOLS: ServiceProtocol[] = ['chat', 'responses', 'anthropic'];
const KINDS: ServiceKind[] = ['pi', 'claude', 'codex', 'opencode'];

/** The three as the page names them. */
export const protocolName = (name: ServiceProtocol): string => ({ chat: 'Chat Completions', responses: 'Responses', anthropic: 'Anthropic Messages' })[name];
/** The three as a tag names them. */
const protocolTag = (name: ServiceProtocol): string => ({ chat: 'Chat', responses: 'Responses', anthropic: 'Anthropic' })[name];
/** The AIs as the page names them. */
export const kindName = (kind: ServiceKind): string => ({ claude: 'Claude Code', codex: 'Codex', pi: 'pi', opencode: 'OpenCode' })[kind];
/** What each AI speaks, in a line. */
const speaksSaid = (kind: ServiceKind): string => ({ claude: t('要 Anthropic Messages 接口'), codex: t('要 Responses 接口'), pi: t('三种接口都行'), opencode: t('要 Chat Completions 或 Anthropic Messages 接口') })[kind];
/** The kinds offered first while an AI has none: the most used, those it can drive. */
const COMMON = ['deepseek', 'moonshot', 'zhipu', 'qwen', 'volcengine', 'openrouter', 'openai', 'anthropic'];

/** The groups the kinds are listed in (model-presets.json's `group`), in this order. */
function groupNames(): Array<[string, string]> {
	return [
		['cn', t('国内')],
		['global', t('国外')],
		['relay', t('中转')],
		['local', t('本机和其他')],
	];
}

/** Whether `kind` can drive a kind of service (what it is known to speak; another address: tried to find out). */
/** Whether this server keeps Codex's own lists (it read Codex's catalog): only then has Codex a 「模型列表来源」. */
const codexLists = (kind: ServiceKind, shown: AiServicesShown | null | undefined): boolean => kind === 'codex' && Boolean(shown?.codexBuiltin?.length);
const drives = (kind: ServiceKind, preset: ServicePreset, speaks: AiServicesShown['speaks']) => preset.id === 'custom' || preset.protocols.some((name) => speaks[kind].includes(name));

/** A service's logo (its maker's, in its own colours: logos.ts, lobe-icons'); one with none, its first letter. */
export function ServiceLogo({ logo, name, className }: { logo?: string; name: string; className?: string }) {
	const box = cn('grid size-7 flex-none place-items-center rounded-md border border-border bg-background text-(length:--retainnote-fs-title) text-foreground', className);
	if (!logo || !(logo in LOGOS)) {
		return (
			<span className={cn(box, 'text-(length:--retainnote-fs-caption) font-semibold text-muted-foreground')} aria-hidden="true">
				{[...name.trim()][0]?.toUpperCase() ?? '?'}
			</span>
		);
	}
	// Our own copies of their SVGs (logos.ts), nothing of the page's.
	return <span className={cn(box, '[&_svg]:block [&_svg]:size-4')} aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGOS[logo as Vendor].color }} />;
}

/** A kind of service as a tile: its logo, its name, where it is (one line each, cut short with … rather than spilled). */
function PresetTile({ entry, onChoose }: { entry: ServicePreset; onChoose(id: string): void }) {
	return (
		<button
			type="button"
			role="listitem"
			aria-label={entry.name}
			title={entry.name}
			data-provider={entry.id}
			className="flex h-12 min-w-0 items-center gap-2.5 rounded-md border border-border bg-background px-2.5 text-left transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover) focus-visible:outline-2 focus-visible:outline-ring/40"
			onClick={() => onChoose(entry.id)}
		>
			<ServiceLogo logo={entry.logo} name={entry.name} />
			<span className="grid min-w-0 flex-1 leading-[18px]" data-tile-text>
				<span className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{entry.short ?? entry.name}</span>
				<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{entry.site || t('填一个地址')}</span>
			</span>
		</button>
	);
}

/**
 * The kinds an AI can drive, as a gallery (the idea of Vibex's 新建供应商: logos in a grid, in groups, searched; drawn
 * here anew): grouped 国内, 国外, 中转, 本机; found by name, pinyin or English.
 */
function PresetGallery({ presets, onChoose }: { presets: ServicePreset[]; onChoose(id: string): void }) {
	const [query, setQuery] = useState('');
	const found = useMemo(() => new Set(fuzzyFilter(presets, query, { title: (entry) => entry.name, also: (entry) => `${entry.id} ${entry.site} ${entry.words}` }).map((entry) => entry.id)), [presets, query]);
	const groups = groupNames()
		.map(([id, name]) => ({ id, name, entries: presets.filter((entry) => entry.group === id && found.has(entry.id)) }))
		.filter((group) => group.entries.length);
	return (
		<div className="grid gap-3" data-testid="service-gallery">
			<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
				<Search aria-hidden className="size-3.5 flex-none" />
				<input className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" aria-label={t('搜索模型服务商')} placeholder={t('搜索：名字、拼音或英文')} value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} autoFocus />
			</label>
			<div className="grid gap-3" role="list" aria-label={t('哪一家')}>
				{groups.map((group) => (
					<section key={group.id} className="grid gap-1.5" data-provider-group={group.id}>
						<h4 className="m-0 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{group.name}</h4>
						<div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-1.5">
							{group.entries.map((entry) => (
								<PresetTile key={entry.id} entry={entry} onChoose={onChoose} />
							))}
						</div>
					</section>
				))}
				{!groups.length && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
			</div>
		</div>
	);
}

/** The API `kind` talks to a service by, as the server picks it (ai-services.mjs protocolFor): its first that it speaks. */
export function protocolOf(kind: ServiceKind, service: { preset: string; protocols: Record<ServiceProtocol, boolean> }, speaks: AiServicesShown['speaks']): ServiceProtocol | null {
	const order = kind === 'pi' && service.preset === 'anthropic' ? (['anthropic', 'chat', 'responses'] as ServiceProtocol[]) : kind === 'pi' && service.preset === 'openai' ? (['responses', 'chat', 'anthropic'] as ServiceProtocol[]) : speaks[kind];
	return order.find((name) => speaks[kind].includes(name) && service.protocols[name]) ?? null;
}

/** The AIs that speak `protocol` (the one chosen for a service): those it could be given to. */
const speakersOf = (protocol: ServiceProtocol, speaks: AiServicesShown['speaks']) => KINDS.filter((each) => speaks[each].includes(protocol));

/** A test of one model, said: it answered, or why not (the server's words, its code kept for the page). */
function TestLine({ test, stale }: { test: ServiceModelTest; stale: boolean }) {
	return (
		<p data-test-result={test.ok ? 'ok' : test.code} data-stale={stale ? 'true' : undefined} className={cn('flex min-w-0 items-start gap-1.5 text-(length:--retainnote-fs-caption)', stale ? 'text-muted-foreground line-through decoration-muted-foreground/50' : test.ok ? 'text-foreground' : 'text-destructive')}>
			<StateIcon tone={stale ? 'off' : test.ok ? 'ok' : 'error'} className="mt-0.5" />
			<span className="min-w-0 [overflow-wrap:anywhere]">{test.ok ? t('{model} 能用：回答了「{answer}」', { model: test.model, answer: test.answered.slice(0, 30) }) : test.code === 'model_unavailable' ? t('{model} 用不了：这家没有这个模型（{why}）', { model: test.model, why: test.why }) : t('{model} 没测通：{why}', { model: test.model, why: test.why })}</span>
		</p>
	);
}

/** What is typed of a service: a new one (`id` empty) or one saved; `protocol` the API this AI talks to it by. */
type Draft = { id: string; preset: string; name: string; baseUrl: string; anthropicUrl: string; apiKey: string; keyStyle: '' | 'bearer' | 'x-api-key'; model: string; fast: string; extraModels: string; protocol: ServiceProtocol; codexCatalog: CodexSource };

/** The step of adding or changing one: the gallery, or the form. */
type Step = { at: 'gallery' } | { at: 'form'; draft: Draft };

/** The models typed by hand, as a list. */
const typed = (text: string) => [...new Set(text.split(/[\n,，]/u).map((entry) => entry.trim()).filter(Boolean))];

/**
 * One service added for `kind`, or changed, in three parts kept apart: which API (and so which AIs could drive it: 协议兼容的
 * Agent), its models (目录, listed by it; 手填, typed), and whether the model chosen answers (实测, stale once anything is
 * changed after it). Its key first (the address filled in from its kind; the rest under 更多). 「保存」 saves what is
 * typed (configure), then lists its models into it. A key of the same kind saved for another AI: 「用已存的 key」.
 */
function ServiceForm({ kind, shown, draft, setDraft, onDone, onShown, onCancel }: { kind: ServiceKind; shown: AiServicesShown; draft: Draft; setDraft(next: Draft): void; onDone(said: Said, saved?: string): void; onShown(next: AiServicesShown): void; onCancel(): void }) {
	const [busy, setBusy] = useState(false);
	const [said, say] = useState(quiet);
	const [catalog, setCatalog] = useState<ServiceCatalog | null>(null);
	const [tested, setTested] = useState<{ result: ServiceModelTest; with: string } | null>(null);
	const preset = shown.presets.find((entry) => entry.id === draft.preset) ?? shown.presets.at(-1)!;
	const custom = preset.id === 'custom';
	/** Codex's page, the server saying Codex's list (模型列表来源: codex-catalog-parts.tsx). */
	const codex = codexLists(kind, shown);
	const editing = draft.id ? shown.services.find((entry) => entry.id === draft.id) : undefined;
	/** One of this kind saved for other AIs, its key there: offered instead of typing it again. */
	const kept = !editing && !custom ? shown.services.find((entry) => entry.preset === preset.id && entry.hasKey && !entry.usedBy.includes(kind)) : undefined;
	/** The APIs this AI could talk to it by: those it speaks and this kind of service is known to (another address: any). */
	const choices = shown.speaks[kind].filter((name) => custom || preset.protocols.includes(name) || editing?.protocols[name]);
	const field = (key: Exclude<keyof Draft, 'protocol' | 'keyStyle'>) => ({ value: draft[key], onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value }), spellCheck: false, disabled: busy });
	const change = () => ({
		kind,
		...(draft.id ? { id: draft.id } : {}),
		preset: draft.preset,
		// Another address not named: named by its host (relay.example.com), as its row says it.
		name: draft.name.trim() || (custom && draft.baseUrl.trim() ? hostOf(draft.baseUrl.trim()) : draft.name),
		baseUrl: draft.baseUrl,
		anthropicUrl: draft.anthropicUrl,
		model: draft.model,
		fast: draft.fast,
		extraModels: typed(draft.extraModels),
		...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
		...(draft.keyStyle ? { keyStyle: draft.keyStyle } : {}),
		...(codex ? { codexCatalog: draft.codexCatalog } : {}),
	});
	// What the test asked with: where Codex's list comes from is not part of it.
	const now = JSON.stringify({ ...change(), codexCatalog: undefined, protocol: draft.protocol });
	/** Codex's list of it: Codex's own (内置), or the service's (as listed here, or as saved). */
	const builtin = codex && draft.codexCatalog === 'builtin';
	const listed = builtin ? (shown.codexBuiltin ?? []).map((entry) => entry.slug) : catalog?.ok ? catalog.models : codex && editing?.codexCatalog?.source === 'provider' ? editing.codexCatalog.models.map((entry) => entry.slug) : (editing?.models ?? []);
	const toTest = draft.model.trim() || listed[0] || typed(draft.extraModels)[0] || '';
	const stale = Boolean(tested && tested.with !== now);

	async function list(): Promise<void> {
		setBusy(true);
		say(quiet);
		try {
			setCatalog(await listAiServiceModels({ ...change(), protocol: draft.protocol }));
		} catch (error) {
			say(failure(error, t('没能列出模型')));
		} finally {
			setBusy(false);
		}
	}

	async function test(): Promise<void> {
		setBusy(true);
		say(quiet);
		try {
			const result = await testAiServiceModel({ ...change(), protocol: draft.protocol, model: toTest });
			// Anthropic's: how it took the key, saved with it (and the test still of what is typed).
			const keyStyle = result.ok && result.keyStyle && result.keyStyle !== draft.keyStyle ? result.keyStyle : null;
			if (keyStyle) setDraft({ ...draft, keyStyle });
			setTested({ result, with: keyStyle ? JSON.stringify({ ...change(), keyStyle, protocol: draft.protocol }) : now });
		} catch (error) {
			say(failure(error, t('没能测')));
		} finally {
			setBusy(false);
		}
	}

	async function keep(): Promise<void> {
		setBusy(true);
		say({ text: t('正在保存…'), tone: '' });
		try {
			// Another address, or an API this kind is not known to speak: the APIs said (with those it had).
			const protocols = custom || editing || !preset.protocols.includes(draft.protocol) ? { ...(editing?.protocols ?? { chat: false, responses: false, anthropic: false }), [draft.protocol]: true } : undefined;
			const saved = await configureAiService({ ...change(), ...(protocols ? { protocols } : {}) });
			onShown(saved);
			const name = saved.services.find((entry) => entry.id === saved.saved)?.name ?? draft.name;
			const refreshed = await refreshAiServiceCatalog(saved.saved, draft.protocol, codex ? kind : undefined).catch((error: unknown) => ({ ok: false as const, code: undefined, why: error instanceof Error ? error.message : '' }));
			if ('services' in refreshed) onShown(refreshed);
			const done = t('已保存「{name}」：{ai} 的模型菜单里就有它。', { name, ai: kindName(kind) });
			const list = codex && refreshed.ok ? refreshed.services.find((entry) => entry.id === saved.saved)?.codexCatalog : undefined;
			// Codex's list not published: the failure kept with the service, shown in its row.
			if (!refreshed.ok && codex) void aiServices().then(onShown, () => undefined);
			if (refreshed.ok) onDone({ text: list ? `${done}${t('模型列表：{summary}', { summary: codexSummary(list) })}` : done, tone: 'ok' }, saved.saved);
			else if (codex && refreshed.code) onDone({ text: `${done}${t('没能更新 Codex 的模型列表（{reason}）：{why}', { reason: codexFailureReason(refreshed.code), why: refreshed.why })}`, tone: 'error' }, saved.saved);
			else onDone({ text: `${done}${t('没能列出它的模型：{why}', { why: refreshed.why })}`, tone: 'error' }, saved.saved);
		} catch (error) {
			say(failure(error, t('没能保存')));
			setBusy(false);
		}
	}

	async function reuse(service: AiService): Promise<void> {
		setBusy(true);
		say({ text: t('用已存的 key…'), tone: '' });
		try {
			onShown(await addAiServiceTo(service.id, kind));
			onDone({ text: t('{ai} 也用「{name}」了：它的模型菜单里就有它。', { ai: kindName(kind), name: service.name }), tone: 'ok' });
		} catch (error) {
			say(failure(error, t('没能保存')));
			setBusy(false);
		}
	}

	const nameField = (
		<Field label={t('名字')}>
			<input placeholder={custom ? (draft.baseUrl.trim() ? hostOf(draft.baseUrl.trim()) : t('不填就用地址里的域名')) : preset.name} {...field('name')} />
		</Field>
	);
	const addressField = (
		<Field label={t('接口地址')} hint={custom ? <span className="ai-sheet-link">{t('OpenAI 兼容的地址，一般以 /v1 结尾')}</span> : undefined}>
			<input type="url" autoFocus={custom && !editing} placeholder={preset.openai || 'https://…/v1'} {...field('baseUrl')} />
		</Field>
	);
	const others = speakersOf(draft.protocol, shown.speaks).filter((each) => each !== kind);
	return (
		<div className="ai-sheet is-in-settings grid gap-0" data-testid="service-form">
			{kept && (
				<div className="mb-1 flex flex-wrap items-center gap-2 rounded-md border border-border bg-(--retainnote-card) px-2.5 py-2 text-(length:--retainnote-fs-caption)" data-kept-key={kept.id}>
					<span className="min-w-0 flex-1 text-muted-foreground">{t('{name} 的 key 已经存过（{ais} 在用）', { name: kept.name, ais: kept.usedBy.map(kindName).join('、') || t('没有 AI') })}</span>
					<button type="button" disabled={busy} onClick={() => void reuse(kept)}>
						{t('用已存的 key')}
					</button>
				</div>
			)}
			{/* Another address (a relay): where first, then its key; its name may be left to its host. */}
			{custom && addressField}
			<Field label="API key" hint={<KeyLink url={preset.keyUrl} />}>
				<input type="password" autoComplete="off" autoFocus={!custom} placeholder={editing?.hasKey ? t('已保存（不改就留空）') : preset.noKey ? t('不用填') : t('粘贴 API key')} {...field('apiKey')} />
			</Field>
			{custom && nameField}

			<div className="mt-3 grid gap-1.5" data-service-protocol>
				<span className="ai-sheet-label">{t('接口')}</span>
				{choices.length > 1 ? (
					<div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('接口')}>
						{choices.map((name) => (
							<Button key={name} type="button" size="xs" variant={name === draft.protocol ? 'secondary' : 'ghost'} role="radio" aria-checked={name === draft.protocol} disabled={busy} className={cn('border border-border', name === draft.protocol && 'border-foreground/40')} onClick={() => setDraft({ ...draft, protocol: name })}>
								{protocolName(name)}
							</Button>
						))}
					</div>
				) : (
					<span className="text-(length:--retainnote-fs-caption) text-foreground">{protocolName(draft.protocol)}</span>
				)}
				<span className="text-(length:--retainnote-fs-caption) text-muted-foreground" data-compatible>
					{others.length ? t('这个接口 {names} 也能用', { names: others.map(kindName).join('、') }) : t('这个接口只有 {ai} 用', { ai: kindName(kind) })}
				</span>
			</div>

			<div className="mt-3 grid gap-2 rounded-md border border-border px-2.5 py-2" data-service-models-part>
				{codex && <CodexSourceChoice value={draft.codexCatalog} fallback={editing?.codexCatalog?.defaultSource ?? codexDefaultSource(draft.preset)} disabled={busy} onChange={(next) => setDraft({ ...draft, codexCatalog: next })} />}
				{builtin ? (
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						<span className="ai-sheet-label m-0">{t('目录')}</span>
						<span className="min-w-0 flex-1 text-(length:--retainnote-fs-caption) text-muted-foreground [overflow-wrap:anywhere]" data-catalog="builtin">
							{listed.length ? t('Codex 自带 {count} 个：{names}', { count: listed.length, names: listed.slice(0, 4).join('、') + (listed.length > 4 ? '…' : '') }) : t('Codex 自带的模型')}
						</span>
					</div>
				) : (
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						<span className="ai-sheet-label m-0">{t('目录')}</span>
						<span className="min-w-0 flex-1 text-(length:--retainnote-fs-caption) text-muted-foreground" data-catalog={catalog ? (catalog.ok ? 'ok' : catalog.code) : editing ? 'saved' : undefined}>
							{catalog ? (catalog.ok ? t('它列出了 {count} 个模型', { count: catalog.models.length }) : t('没列出来：{why}', { why: catalog.why })) : codex && editing?.codexCatalog?.source === 'provider' ? codexSummary(editing.codexCatalog) : editing ? t('上次列出 {count} 个', { count: editing.models.length }) : t('还没列')}
						</span>
						<button type="button" disabled={busy} onClick={() => void list()}>
							{t('列出模型')}
						</button>
					</div>
				)}
				{codex && !builtin && catalog?.ok && <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('保存后整理成 Codex 的列表。')}</span>}
				{codex && editing?.codexCatalog && editing.codexCatalog.source === draft.codexCatalog && <CodexCatalogError catalog={editing.codexCatalog} />}
				<Field label={t('手填的模型（目录里没有的，多个用逗号隔开）')}>
					<input placeholder={t('比如：my-model-1, my-model-2')} {...field('extraModels')} />
				</Field>
				<Field label={t('默认模型')}>
					<input list={`service-models-${kind}`} placeholder={listed[0] || preset.model || t('留空：用目录里的第一个')} {...field('model')} />
				</Field>
				<datalist id={`service-models-${kind}`}>
					{[...new Set([...listed, ...typed(draft.extraModels)])].map((model) => (
						<option key={model} value={model} />
					))}
				</datalist>
				<div className="flex min-w-0 flex-wrap items-center gap-2 pt-1">
					<span className="ai-sheet-label m-0">{t('实测')}</span>
					<span className="min-w-0 flex-1">
						{tested ? <TestLine test={tested.result} stale={stale} /> : <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{toTest ? t('还没测 {model}', { model: toTest }) : t('先列出模型或填一个')}</span>}
						{stale && <span className="block text-(length:--retainnote-fs-caption) text-muted-foreground">{t('设置改过了，再测一下')}</span>}
					</span>
					<button type="button" disabled={busy || !toTest} title={t('用这个接口问 {model} 一句很短的话；不保存。', { model: toTest })} onClick={() => void test()}>
						{t('测一下')}
					</button>
				</div>
			</div>

			<Fold id="service-more" label={t('更多')} className="mt-2">
				<div className="grid gap-0">
					{!custom && nameField}
					{!custom && addressField}
					<Field label={t('Anthropic 接口地址（Claude Code 用）')}>
						<input type="url" placeholder={preset.anthropic || t('没有就留空')} {...field('anthropicUrl')} />
					</Field>
					<Field label={t('快速模型（Claude Code 的小事和子任务）')}>
						<input placeholder={preset.fast || t('留空：和主模型一样')} {...field('fast')} />
					</Field>
				</div>
			</Fold>
			{/* Held at the foot of the page while the form is scrolled: 保存 always in reach. */}
			<div className="ai-sheet-actions sticky bottom-0 z-[1] border-t border-border bg-background py-2">
				<button type="button" disabled={busy} onClick={onCancel}>
					{t('取消')}
				</button>
				<button type="button" className="is-primary" disabled={busy} onClick={() => void keep()}>
					{t('保存')}
				</button>
			</div>
			<Result said={said} />
		</div>
	);
}

/** Models as the menu shows them or not (the default always), in a list of their own; `note`: a word after each (Codex's: what it is). */
function ModelSwitches({ service, models, label, note, onShown }: { service: AiService; models: string[]; label: string; note?(model: string): string; onShown(next: AiServicesShown): void }) {
	const hidden = new Set(service.hidden);
	return (
		<ul className="grid max-h-56 gap-1 overflow-auto pr-1" aria-label={label}>
			{models.map((model) => (
				<li key={model} data-model={model} className="flex min-h-6 items-center justify-between gap-3 text-(length:--retainnote-fs-caption)">
					<span className="flex min-w-0 items-baseline gap-1.5">
						<span className="truncate">{model}</span>
						{note && <span className="flex-none text-muted-foreground" data-model-note>{note(model)}</span>}
					</span>
					<Switch
						checked={!hidden.has(model) || model === service.model}
						disabled={model === service.model}
						aria-label={t('在模型菜单里显示 {model}', { model })}
						onCheckedChange={(on) => void updateAiService(service.id, { hidden: on ? service.hidden.filter((entry) => entry !== model) : [...service.hidden, model] }).then(onShown)}
					/>
				</li>
			))}
		</ul>
	);
}

/**
 * A saved service opened: its models, those it lists (目录) and those typed by hand (手填) apart, each shown in the model
 * menu or not; and the model `kind` begins on tried (实测), said as it answered or why not. Codex's (`codexList`): where
 * its list comes from (模型列表来源, changed here: `onSource`), and that list, what Codex lists, in place of the catalog.
 */
function ServiceDetails({ service, codexList, busy, protocol, test, onTest, onSource, onShown }: { service: AiService; codexList: CodexCatalog | null; busy: boolean; protocol: ServiceProtocol | null; test: ServiceModelTest | null; onTest(): void; onSource(next: CodexSource): void; onShown(next: AiServicesShown): void }) {
	// Codex's: the list it is given (what it lists), not the service's catalog.
	const listed = codexList ? [...new Set(codexList.models.map((entry) => entry.slug))] : [...new Set(service.models)];
	const hand = service.extraModels.filter((model) => !listed.includes(model));
	const model = service.model || service.choices[0] || '';
	const shown = [...listed, ...hand].filter((each) => !service.hidden.includes(each) || each === service.model).length;
	const noteOf = codexList
		? (slug: string) => {
				const entry = codexList.models.find((each) => each.slug === slug);
				return entry ? codexModelNote(entry) : '';
			}
		: undefined;
	return (
		<div className="grid gap-2.5" data-service-models={service.id}>
			{codexList && (
				<div className="grid gap-1.5 border-b border-border pb-2" data-codex-catalog={codexList.source}>
					<CodexSourceChoice value={codexList.source} fallback={codexList.defaultSource} disabled={busy} onChange={onSource} />
					<p className="text-(length:--retainnote-fs-caption) text-muted-foreground" data-codex-summary>
						{codexSummary(codexList)} · {codexPublished(codexList)}
					</p>
					<CodexCatalogError catalog={codexList} />
				</div>
			)}
			<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('在模型菜单里显示 {shown}/{all} 个', { shown, all: listed.length + hand.length })}</p>
			<div className="grid gap-1" data-model-part="catalog">
				<span className="text-(length:--retainnote-fs-caption) font-medium text-foreground">{codexList ? t('Codex 的列表 · {count}', { count: listed.length }) : t('目录（它列出的）· {count}', { count: listed.length })}</span>
				{listed.length ? <ModelSwitches service={service} models={listed} note={noteOf} label={codexList ? t('Codex 列出的 {name} 的模型', { name: service.name }) : t('{name} 列出的模型', { name: service.name })} onShown={onShown} /> : <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{codexList ? t('还没有：点「刷新模型」') : t('还没列出来：点「刷新模型」')}</p>}
			</div>
			<div className="grid gap-1" data-model-part="typed">
				<span className="text-(length:--retainnote-fs-caption) font-medium text-foreground">{t('手填 · {count}', { count: hand.length })}</span>
				{hand.length ? <ModelSwitches service={service} models={hand} label={t('{name} 手填的模型', { name: service.name })} onShown={onShown} /> : <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有：目录里没有的，点「改」填')}</p>}
			</div>
			<div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border pt-2" data-model-part="test">
				<span className="text-(length:--retainnote-fs-caption) font-medium text-foreground">{t('实测')}</span>
				<span className="min-w-0 flex-1">{test ? <TestLine test={test} stale={false} /> : <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{model ? t('还没测 {model}', { model }) : t('没有模型可测')}</span>}</span>
				<Button type="button" size="xs" variant="outline" disabled={!model || !protocol} onClick={onTest} aria-label={t('测一下 {name} 的 {model}', { name: service.name, model })}>
					{t('测一下')}
				</Button>
			</div>
		</div>
	);
}


/** Where a service stands for `kind`, in a word: tried here (it answers, or not), no key, not tried yet. */
function standingOf(service: AiService, preset: ServicePreset | undefined, test: ServiceModelTest | null): { tone: 'ok' | 'todo' | 'error'; word: string } {
	if (test) return test.ok ? { tone: 'ok', word: t('测过能用') } : { tone: 'error', word: test.code === 'model_unavailable' ? t('模型用不了') : t('出错') };
	if (!service.hasKey && preset && !preset.noKey && preset.id !== 'custom') return { tone: 'todo', word: t('没有 key') };
	if (!service.checked) return { tone: 'todo', word: t('没测过') };
	return { tone: 'ok', word: t('能用') };
}

/** A service's address as its row says it: the host alone (the whole of it on hover). */
const hostOf = (url: string) => {
	try {
		return new URL(url).host || url;
	} catch {
		return url;
	}
};

/**
 * Which one new conversations begin on, as a radio dot at the head of each row (◉ the one, ○ the others): clicked,
 * that one. Not a button of its own (「新对话用它」 twice, one of them black, read as the page's main action).
 */
function Pick({ chosen, name, disabled, onPick }: { chosen: boolean; name: string; disabled?: boolean; onPick(): void }) {
	return (
		<button
			type="button"
			role="radio"
			aria-checked={chosen}
			aria-label={t('新对话用 {name}', { name })}
			title={chosen ? t('新对话默认用它') : t('新对话改用它')}
			disabled={disabled}
			data-pick
			className="group grid size-5 flex-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring/40 disabled:opacity-50"
			onClick={() => !chosen && onPick()}
		>
			<span className={cn('grid size-3.5 place-items-center rounded-full border border-(--retainnote-line-strong) bg-background transition-colors duration-(--retainnote-dur-fast) group-hover:border-foreground/60', chosen && 'border-foreground group-hover:border-foreground')}>
				{chosen && <span className="size-1.5 rounded-full bg-foreground" />}
			</span>
		</button>
	);
}

/** The head of the rows: the radio, then a logo (`size-7`), then the words; under them, what is indented to the words. */
const ROW = 'grid min-w-0 gap-2 px-3 py-2.5';
const UNDER = 'pl-17';

/**
 * What an AI runs on of its own, as the first row of its list (from ModelsSettings.tsx): its account (Claude Code's,
 * Codex's ChatGPT account, with their login and ↻), ~/.pi, OpenCode's free models (its program under it). `name`: the
 * row's (「ChatGPT 账号」) in place of the server's; `card`, `testId`: what 设置 points at and the tests find it by.
 */
export type OwnRow = { name?: string; said?: ReactNode; actions?: ReactNode; detail?: ReactNode; card?: string; testId?: string };

/**
 * On an AI's page of 设置 › AI, 「用哪个模型来源」: one list — first its own setting (the account: own), then each service
 * added for it, ◉ at the head of the one its new conversations begin on (each conversation's own in the model menu); a
 * service's row its name and host, one line of where it stands, ⋯ for 改, 刷新模型, 测一下, 删掉, opened by a click on it
 * (its models, Codex's 模型列表来源, 实测). 「＋ 加一家」 the last row: the kinds of service the AI can drive as a gallery,
 * then the form, in the list's place. `begin`: opened at the gallery (the welcome's 「我有 API key」).
 */
export function AgentServices({ kind, shown, onShown, host, own, begin = false, failed = '' }: { kind: ServiceKind; shown: AiServicesShown | null; onShown(next: AiServicesShown): void; host: ModelsHost | null; own?: OwnRow; begin?: boolean; failed?: string }) {
	const [said, say] = useState(quiet);
	const [step, setStep] = useState<Step | null>(begin ? { at: 'gallery' } : null);
	const [open, setOpen] = useState<string | null>(null);
	/** Each service's model tried here (实测), by its id: kept while the page is open, not saved. */
	const [tests, setTests] = useState<Record<string, ServiceModelTest>>({});
	/** The service whose Codex list is being changed (模型列表来源), while it is. */
	const [switching, setSwitching] = useState<string | null>(null);
	/** A service just saved: its model tried once it is in the list (its row then says whether it answers, not that it is untried). */
	const [toTry, setToTry] = useState<string | null>(null);
	useEffect(() => {
		if (begin) setStep({ at: 'gallery' });
	}, [begin]);
	const ai = kindName(kind);
	const presetOf = (id: string) => shown?.presets.find((entry) => entry.id === id);
	const offered = useMemo(() => (shown ? shown.presets.filter((entry) => drives(kind, entry, shown.speaks)) : []), [shown, kind]);
	/** The APIs are a choice only for pi and OpenCode: Claude Code and Codex each speak one, a tag of it says nothing. */
	const tagged = kind === 'pi' || kind === 'opencode';

	function start(preset: string, service?: AiService): void {
		say(quiet);
		const kindOf = presetOf(preset);
		if (!shown || !kindOf) return;
		const known = Object.fromEntries((['chat', 'responses', 'anthropic'] as ServiceProtocol[]).map((name) => [name, kindOf.id === 'custom' || kindOf.protocols.includes(name)])) as Record<ServiceProtocol, boolean>;
		const protocol = (service ? protocolOf(kind, service, shown.speaks) : null) ?? protocolOf(kind, { preset, protocols: known }, shown.speaks) ?? shown.speaks[kind][0]!;
		setStep({
			at: 'form',
			draft: service
				? { id: service.id, preset: service.preset, name: service.name, baseUrl: service.baseUrl, anthropicUrl: service.anthropicUrl, apiKey: '', keyStyle: service.keyStyle, model: service.model, fast: service.fast, extraModels: service.extraModels.join(', '), protocol, codexCatalog: service.codexCatalog?.source ?? codexDefaultSource(service.preset) }
				: { id: '', preset, name: '', baseUrl: kindOf.openai ?? '', anthropicUrl: kindOf.anthropic ?? '', apiKey: '', keyStyle: '', model: '', fast: '', extraModels: '', protocol, codexCatalog: codexDefaultSource(preset) },
		});
	}

	/** Its models listed again by the API this AI talks to it by: the list kept as it was when that fails, said why. */
	async function refresh(service: AiService): Promise<void> {
		const protocol = shown && protocolOf(kind, service, shown.speaks);
		if (!protocol) return;
		say({ text: t('正在列出「{name}」的模型…', { name: service.name }), tone: '' });
		const codex = codexLists(kind, shown);
		try {
			const next = await refreshAiServiceCatalog(service.id, protocol, codex ? kind : undefined);
			if (!next.ok && codex) {
				// The failure is kept with the service (its row says it), the list before still Codex's.
				void aiServices().then(onShown, () => undefined);
				return say({ text: t('「{name}」没更新成 Codex 的列表（{reason}），还用原来的：{why}', { name: service.name, reason: codexFailureReason(next.code), why: next.why }), tone: 'error' });
			}
			if (!next.ok) return say({ text: t('「{name}」没列出模型，目录还是原来的：{why}', { name: service.name, why: next.why }), tone: 'error' });
			onShown(next);
			const list = codex ? next.services.find((entry) => entry.id === service.id)?.codexCatalog : undefined;
			if (list) return say({ text: t('「{name}」：{summary}', { name: service.name, summary: codexSummary(list) }), tone: list.error ? 'error' : 'ok' });
			say({ text: t('「{name}」现在列出 {count} 个模型', { name: service.name, count: next.listed }), tone: 'ok' });
		} catch (error) {
			say(failure(error, t('没能列出模型')));
		}
	}

	/** Codex's list of it taken from the other place (模型列表来源): saved, then built and published again (the one before kept when that fails). */
	async function switchSource(service: AiService, source: CodexSource): Promise<void> {
		const protocol = shown && protocolOf(kind, service, shown.speaks);
		if (!protocol) return;
		setSwitching(service.id);
		say({ text: t('正在把「{name}」的模型列表换成{source}…', { name: service.name, source: codexSourceName(source) }), tone: '' });
		try {
			onShown(await configureAiService({ kind, id: service.id, codexCatalog: source }));
			await refresh(service);
		} catch (error) {
			say(failure(error, t('没能保存')));
		} finally {
			setSwitching(null);
		}
	}

	/** The model this AI begins on with it, tried by the API it talks to it by: said in its row (and here, from ⋯). */
	async function test(service: AiService, tell = false): Promise<void> {
		const protocol = shown && protocolOf(kind, service, shown.speaks);
		const model = service.model || service.choices[0];
		if (!protocol || !model) return;
		if (tell) say({ text: t('正在测「{name}」的 {model}…', { name: service.name, model }), tone: '' });
		try {
			const result = await testAiServiceModel({ id: service.id, protocol, model });
			setTests((was) => ({ ...was, [service.id]: result }));
			if (tell) say(result.ok ? { text: t('{model} 能用：回答了「{answer}」', { model, answer: result.answered.slice(0, 30) }), tone: 'ok' } : { text: t('{model} 没测通：{why}', { model, why: result.why }), tone: 'error' });
		} catch (error) {
			say(failure(error, t('没能测')));
		}
	}

	useEffect(() => {
		const service = toTry ? shown?.services.find((entry) => entry.id === toTry) : undefined;
		if (!service) return;
		setToTry(null);
		void test(service);
	}, [toTry, shown]);

	async function act(run: () => Promise<AiServicesShown & { listed?: number; gone?: boolean }>, done: (result: AiServicesShown & { listed?: number; gone?: boolean }) => string): Promise<void> {
		say({ text: t('正在做…'), tone: '' });
		try {
			const next = await run();
			onShown(next);
			say({ text: done(next), tone: 'ok' });
		} catch (error) {
			say(failure(error, t('没能保存')));
		}
	}

	function use(id: string, name: string): void {
		void useAiService(kind, id).then(
			(next) => {
				onShown(next);
				say({ text: t('新开的 {ai} 对话用「{name}」', { ai, name }), tone: 'ok' });
				host?.saved(kind, name);
			},
			(error: unknown) => say(failure(error, t('没能保存'))),
		);
	}

	async function remove(service: AiService): Promise<void> {
		const others = service.usedBy.filter((each) => each !== kind);
		const asked = others.length ? t('不让 {ai} 用「{name}」了？\n{others} 还在用它，key 留着。', { ai, name: service.name, others: others.map(kindName).join('、') }) : t('删掉「{name}」和它的 key？\n用它的对话要在模型菜单里换一个才能接着说。', { name: service.name });
		if (!(await askConfirm(asked, others.length ? t('不用了') : t('删掉')))) return;
		if (open === service.id) setOpen(null);
		void act(() => deleteAiService(service.id, kind), (next) => (next.gone ? t('已删掉「{name}」', { name: service.name }) : t('{ai} 不用「{name}」了', { ai, name: service.name })));
	}

	const back = () => {
		setStep(null);
		say(quiet);
	};
	const adding = step?.at === 'form' && !step.draft.id;
	const stepTitle = !step ? '' : step.at === 'gallery' ? t('给 {ai} 加一家：选一家', { ai }) : step.draft.id ? t('改「{name}」', { name: step.draft.name }) : t('给 {ai} 加：{name}', { ai, name: presetOf(step.draft.preset)?.name ?? '' });

	const services = shown?.services.filter((service) => service.usedBy.includes(kind)) ?? [];
	const ownId = shown?.own[kind].id ?? '';
	const ownName = own?.name ?? shown?.own[kind].name ?? ai;
	const last = shown ? (shown.last[kind]?.service ?? ownId) : '';
	const common = COMMON.map((id) => offered.find((entry) => entry.id === id)).filter((entry): entry is ServicePreset => Boolean(entry)).slice(0, 5);
	const stepping = Boolean(step && shown);

	return (
		<section data-testid={`agent-services-${kind}`} data-settings-card={`agent-services-${kind}`} aria-label={t('{ai} 用哪个模型来源', { ai })} className="grid min-w-0 gap-2 rounded-lg">
			<h4 className="m-0 text-(length:--retainnote-fs-ui) font-medium text-foreground">{t('用哪个模型来源')}</h4>
			{failed && <Result said={{ text: failed, tone: 'error' }} />}
			{step && shown && (
				<div className="grid gap-3 rounded-lg border border-border bg-card p-3" data-service-step={step.at}>
					<div className="flex min-w-0 items-center gap-2">
						<Button type="button" size="icon-xs" variant="ghost" aria-label={t('返回')} title={t('返回')} onClick={() => (adding ? setStep({ at: 'gallery' }) : back())}>
							<ArrowLeft aria-hidden />
						</Button>
						{step.at === 'form' && <ServiceLogo logo={presetOf(step.draft.preset)?.logo} name={presetOf(step.draft.preset)?.name ?? ''} className="size-6" />}
						<span className="min-w-0 truncate text-(length:--retainnote-fs-ui) font-medium text-foreground" data-step-title>
							{stepTitle}
						</span>
					</div>
					{step.at === 'gallery' ? (
						<>
							<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('只列出 {ai} 能用的（{speaks}）。', { ai, speaks: speaksSaid(kind) })}</p>
							<PresetGallery presets={offered} onChoose={(id) => start(id)} />
						</>
					) : (
						<ServiceForm
							kind={kind}
							shown={shown}
							draft={step.draft}
							setDraft={(draft) => setStep({ at: 'form', draft })}
							onShown={onShown}
							onCancel={back}
							onDone={(next, saved) => {
								setStep(null);
								say(next);
								if (saved) setToTry(saved);
							}}
						/>
					)}
				</div>
			)}
			{/* The list stays mounted under the form (hidden): what is in it goes on (OpenCode's download), opened rows stay open. */}
			<div className={cn('grid gap-2', stepping && 'hidden')}>
				<div role="radiogroup" aria-label={t('{ai} 的新对话用哪个', { ai })} className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
					<div data-agent-service={ownId || undefined} data-testid={own?.testId} data-settings-card={own?.card} className={ROW}>
						<div className="flex min-w-0 items-center gap-2.5">
							<Pick chosen={Boolean(shown) && last === ownId} name={ownName} disabled={!shown} onPick={() => use(ownId, ownName)} />
							<span className="grid size-7 flex-none place-items-center rounded-md border border-border bg-background">
								<AgentLogo id={kind} name={ai} />
							</span>
							<span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
								<strong className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{ownName}</strong>
								{own?.said && <span className="min-w-0 text-(length:--retainnote-fs-caption) text-muted-foreground" data-own-said>{own.said}</span>}
							</span>
							{own?.actions && <span className="flex flex-none items-center gap-1">{own.actions}</span>}
						</div>
						{own?.detail && <div className={cn('min-w-0', UNDER)}>{own.detail}</div>}
					</div>
					{services.map((service) => {
						const preset = presetOf(service.preset);
						const standing = standingOf(service, preset, tests[service.id] ?? null);
						const hand = service.extraModels.filter((model) => !service.models.includes(model)).length;
						const others = service.usedBy.filter((each) => each !== kind);
						const expanded = open === service.id;
						const speaks = PROTOCOLS.filter((name) => service.protocols[name]);
						/** Codex's list of it (its page only). */
						const codexList = codexLists(kind, shown) ? (service.codexCatalog ?? null) : null;
						const protocol = shown ? protocolOf(kind, service, shown.speaks) : null;
						const model = service.model || service.choices[0] || '';
						return (
							<div key={service.id} data-agent-service={service.id} data-service={service.id} className={ROW}>
								<div className="flex min-w-0 items-center gap-2.5">
									<Pick chosen={last === service.id} name={service.name} onPick={() => use(service.id, service.name)} />
									<button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-ring/40" aria-expanded={expanded} aria-label={t('展开 {name}', { name: service.name })} onClick={() => setOpen(expanded ? null : service.id)}>
										<ServiceLogo logo={preset?.logo} name={service.name} />
										<span className="grid min-w-0 flex-1 gap-0.5">
											<span className="flex min-w-0 items-baseline gap-2 text-(length:--retainnote-fs-ui)">
												<strong className="truncate font-medium text-foreground">{service.name}</strong>
												<span className="min-w-0 truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={service.baseUrl} data-service-host>
													{hostOf(service.baseUrl)}
												</span>
											</span>
											<span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-(length:--retainnote-fs-caption) text-muted-foreground" data-service-line>
												{tagged &&
													speaks.map((name) => (
														<span key={name} data-speaks={name} title={protocolName(name)} className="rounded-sm border border-border px-1 leading-4">
															{protocolTag(name)}
														</span>
													))}
												{codexList ? (
													<span data-model-count data-codex-summary={codexList.source} title={t('Codex 的模型列表：{summary}', { summary: codexSummary(codexList) })}>
														{codexSummary(codexList)}
													</span>
												) : (
													<span data-model-count title={t('目录里 {listed} 个，手填 {hand} 个', { listed: service.models.length, hand })}>
														{hand ? t('目录 {listed} · 手填 {hand}', { listed: service.models.length, hand }) : t('目录 {listed} 个模型', { listed: service.models.length })}
													</span>
												)}
												<StateLine tone={standing.tone}>{standing.word}</StateLine>
												{codexList?.error && (
													<span className="flex-none" data-codex-list-error={codexList.error.code}>
														<StateLine tone="error">{t('列表没更新成：{reason}', { reason: codexFailureReason(codexList.error.code) })}</StateLine>
													</span>
												)}
												{others.length > 0 && <span data-used-by>{t('{names} 也在用', { names: others.map(kindName).join('、') })}</span>}
											</span>
										</span>
									</button>
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<Button type="button" size="icon-xs" variant="ghost" className="flex-none" data-service-menu aria-label={t('{name} 的更多操作', { name: service.name })} title={t('更多操作')}>
												<Ellipsis aria-hidden />
											</Button>
										</DropdownMenuTrigger>
										<DropdownMenuContent align="end" className="min-w-36">
											<DropdownMenuItem onSelect={() => start(service.preset, service)}>
												<Pencil aria-hidden />
												{t('改')}
											</DropdownMenuItem>
											<DropdownMenuItem onSelect={() => void refresh(service)}>
												<RefreshCw aria-hidden />
												{t('刷新模型')}
											</DropdownMenuItem>
											<DropdownMenuItem disabled={!model || !protocol} onSelect={() => void test(service, true)}>
												<FlaskConical aria-hidden />
												{t('测一下')}
											</DropdownMenuItem>
											<DropdownMenuSeparator />
											<DropdownMenuItem variant="destructive" onSelect={() => window.setTimeout(() => remove(service))}>
												<Trash2 aria-hidden />
												{others.length ? t('{ai} 不用它了', { ai }) : t('删掉')}
											</DropdownMenuItem>
										</DropdownMenuContent>
									</DropdownMenu>
								</div>
								{expanded && (
									<div className="ml-[30px] border-t border-border pt-2">
										<ServiceDetails service={service} codexList={codexList} busy={switching === service.id} protocol={protocol} test={tests[service.id] ?? null} onTest={() => void test(service)} onSource={(source) => void switchSource(service, source)} onShown={onShown} />
									</div>
								)}
							</div>
						);
					})}
					<div className="grid gap-2 px-3 py-2" data-add-service>
						<button type="button" className="-mx-1 flex h-7 w-fit items-center gap-2.5 rounded-md px-1 pr-2 text-(length:--retainnote-fs-ui) text-muted-foreground transition-colors hover:bg-(--retainnote-hover) hover:text-foreground disabled:opacity-50" disabled={!shown} onClick={() => setStep({ at: 'gallery' })}>
							<span className="grid size-5 flex-none place-items-center">
								<Plus aria-hidden className="size-3.5" />
							</span>
							{t('加一家')}
						</button>
						{shown && !services.length && (
							<div className={cn('grid gap-2', 'pl-[30px]')} data-testid="services-empty">
								<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('填一次 key，{ai} 就能用这些家的模型；给别的 AI 加过的 key 不用再填。', { ai })}</p>
								<div className="flex flex-wrap gap-1.5" role="list" aria-label={t('常用的')}>
									{common.map((entry) => (
										<button key={entry.id} type="button" role="listitem" data-quick-pick={entry.id} aria-label={entry.name} className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-background pr-2.5 pl-1 text-(length:--retainnote-fs-caption) text-foreground transition-colors hover:bg-(--retainnote-hover)" onClick={() => start(entry.id)}>
											<ServiceLogo logo={entry.logo} name={entry.name} className="size-5 border-0 [&_svg]:size-3.5" />
											{entry.short ?? entry.name}
										</button>
									))}
								</div>
							</div>
						)}
					</div>
				</div>
				<p className="flex items-center gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground" data-pick-legend>
					<span aria-hidden className="grid size-3.5 place-items-center rounded-full border border-foreground">
						<span className="size-1.5 rounded-full bg-foreground" />
					</span>
					{t('新对话默认用它；每个对话用哪个，在 AI 面板的模型菜单里换。')}
				</p>
			</div>
			<Result said={said} />
		</section>
	);
}

export { KINDS as SERVICE_KINDS };
