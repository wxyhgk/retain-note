import { useMemo, useState } from 'react';
import { KeyRound, Plus, Search, Server } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Switch } from '@retainnote/ui/switch';
import { checkAiService, deleteAiService, refreshAiService, saveAiService, updateAiService, useAiService, type AiService, type AiServicesShown, type ServiceChecked, type ServiceKind, type ServicePreset, type ServiceProtocol } from '../../api/client';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { LOGOS, type Vendor } from '../../ai/logos/logos';
import { AgentPanelCard } from './agent-panel-layout';
import { Field, KeyLink, Result, failure, quiet, type Said } from './models-parts';
import { Fold } from './settings-parts';
import type { ModelsHost } from './ModelsSettings';

// 设置 › AI › 服务 (server/ai/ai-services.mjs): the services every AI that speaks what they speak uses, added once — its
// name, its address, its key (kept on this machine, never shown again) — tried by the three APIs (Chat Completions,
// Responses, Anthropic Messages) and its models listed; and, in each AI's settings, which of them (or its own setting)
// its new conversations begin on.

const PROTOCOLS: ServiceProtocol[] = ['chat', 'responses', 'anthropic'];
const KINDS: ServiceKind[] = ['pi', 'claude', 'codex', 'opencode'];

/** The three as the page names them. */
export const protocolName = (name: ServiceProtocol): string => ({ chat: 'Chat Completions', responses: 'Responses', anthropic: 'Anthropic Messages' })[name];
/** The AIs as the page names them. */
export const kindName = (kind: ServiceKind): string => ({ claude: 'Claude Code', codex: 'Codex', pi: 'pi', opencode: 'OpenCode' })[kind];
/** What each AI speaks, in a line. */
const speaksSaid = (kind: ServiceKind): string => ({ claude: t('要 Anthropic Messages 接口'), codex: t('要 Responses 接口'), pi: t('三种接口都行'), opencode: t('要 Chat Completions 或 Anthropic Messages 接口') })[kind];

/** The groups the kinds are listed in (model-presets.json's `group`), in this order. */
function groupNames(): Array<[string, string]> {
	return [
		['cn', t('国内')],
		['global', t('国外')],
		['relay', t('中转')],
		['local', t('本机和其他')],
	];
}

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

/**
 * The kinds of service offered, as a gallery (the idea of Vibex's 新建供应商: logos in a grid, in groups, searched; drawn
 * here anew): grouped 国内, 国外, 中转, 本机; each its logo, its name, where it is; found by name, pinyin or English.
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
				<input data-bare className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" aria-label={t('搜索模型服务商')} placeholder={t('搜索：名字、拼音或英文')} value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} autoFocus />
			</label>
			<div className="grid gap-3" role="list" aria-label={t('哪一家')}>
				{groups.map((group) => (
					<section key={group.id} className="grid gap-1.5" data-provider-group={group.id}>
						<h4 className="text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{group.name}</h4>
						<div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-1.5">
							{group.entries.map((entry) => (
								<button key={entry.id} type="button" role="listitem" aria-label={entry.name} title={entry.name} data-provider={entry.id} className="flex min-w-0 items-center gap-2 rounded-md border border-input px-2 py-1.5 text-left transition-colors hover:bg-(--retainnote-hover)" onClick={() => onChoose(entry.id)}>
									<ServiceLogo logo={entry.logo} name={entry.name} />
									<span className="grid min-w-0 flex-1 gap-0.5">
										<span className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{entry.short ?? entry.name}</span>
										<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{entry.site || t('填一个地址')}</span>
									</span>
								</button>
							))}
						</div>
					</section>
				))}
				{!groups.length && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
			</div>
		</div>
	);
}

/** What a check found, line by line: each API (works, or why not), the AIs that can use it, the models it lists. */
export function CheckedLines({ checked }: { checked: ServiceChecked }) {
	const some = checked.models.slice(0, 6).join('、') + (checked.models.length > 6 ? '…' : '');
	return (
		<ul className="grid gap-1 text-(length:--retainnote-fs-caption)" data-testid="service-checked">
			{PROTOCOLS.map((name) => {
				const tried = checked.protocols[name];
				return (
					<li key={name} data-protocol={name} data-ok={tried.ok ? 'true' : 'false'} className={cn('flex gap-1.5', tried.ok ? 'text-foreground' : 'text-muted-foreground')}>
						<span aria-hidden>{tried.ok ? '✓' : '✗'}</span>
						<span>{tried.ok ? t('{api}：能用（{model} 回答了「{answer}」）', { api: protocolName(name), model: checked.model, answer: tried.answered.slice(0, 30) }) : t('{api}：{why}', { api: protocolName(name), why: tried.why })}</span>
					</li>
				);
			})}
			<li data-used-by className="text-foreground">{checked.usedBy.length ? t('能用它的 AI：{names}', { names: checked.usedBy.map(kindName).join('、') }) : t('没有 AI 能用它')}</li>
			<li data-models className="text-muted-foreground">{checked.models.length ? t('它列出了 {count} 个模型：{some}', { count: checked.models.length, some }) : t('它没有列出模型：用填的那个')}</li>
		</ul>
	);
}

/** What is typed of a service: a new one (`id` empty) or one saved. */
type Draft = { id: string; preset: string; name: string; baseUrl: string; anthropicUrl: string; apiKey: string; model: string; fast: string; extraModels: string; protocols: Record<ServiceProtocol, boolean> | null };

/**
 * One service added or changed: its name, address, key, models typed by hand (for one that lists none); under 更多, its
 * Anthropic address, the fast model, and the APIs it speaks (found by 检查, changed by hand if need be). 「检查」 tries it
 * and says what works; 「保存」 tries it too and saves it if one of the three works.
 */
function ServiceForm({ shown, draft, setDraft, onDone, onShown }: { shown: AiServicesShown; draft: Draft; setDraft(next: Draft | null): void; onDone(said: Said, checked: ServiceChecked | null): void; onShown(next: AiServicesShown): void }) {
	const [busy, setBusy] = useState(false);
	const [said, say] = useState(quiet);
	const [checked, setChecked] = useState<ServiceChecked | null>(null);
	const preset = shown.presets.find((entry) => entry.id === draft.preset) ?? shown.presets.at(-1)!;
	const editing = draft.id ? shown.services.find((entry) => entry.id === draft.id) : undefined;
	const field = (key: Exclude<keyof Draft, 'protocols'>) => ({ value: draft[key], onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value }), spellCheck: false, disabled: busy });
	const change = () => ({
		...(draft.id ? { id: draft.id } : {}),
		preset: draft.preset,
		name: draft.name,
		baseUrl: draft.baseUrl,
		anthropicUrl: draft.anthropicUrl,
		model: draft.model,
		fast: draft.fast,
		extraModels: draft.extraModels.split(/[\n,，]/u).map((entry) => entry.trim()).filter(Boolean),
		...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
		...(draft.protocols ? { protocols: draft.protocols } : {}),
	});

	async function tryIt(): Promise<void> {
		setBusy(true);
		say({ text: t('正在列出它的模型，用三种接口各问它一句…'), tone: '' });
		setChecked(null);
		try {
			const found = await checkAiService(change());
			setChecked(found);
			say(quiet);
		} catch (error) {
			say(failure(error, t('没能检查')));
		} finally {
			setBusy(false);
		}
	}

	async function keep(): Promise<void> {
		setBusy(true);
		say({ text: t('先试一下它说哪几种接口…'), tone: '' });
		try {
			const saved = await saveAiService(change());
			onShown(saved);
			const name = saved.services.find((entry) => entry.id === saved.saved)?.name ?? '';
			onDone({ text: t('已保存「{name}」：能用它的 AI 在模型菜单里就有它。', { name }), tone: 'ok' }, saved.checked);
			setDraft(null);
		} catch (error) {
			say(failure(error, t('没能保存')));
			setBusy(false);
		}
	}

	const protocols = draft.protocols ?? (checked ? Object.fromEntries(PROTOCOLS.map((name) => [name, checked.protocols[name].ok])) as Record<ServiceProtocol, boolean> : editing?.protocols ?? null);
	return (
		<div className="ai-sheet is-in-settings mt-1 grid gap-0 border-t border-border pt-2" data-testid="service-form">
			<div className="flex items-center gap-2">
				<ServiceLogo logo={preset.logo} name={preset.name} />
				<strong className="text-(length:--retainnote-fs-ui) font-medium">{editing ? t('改「{name}」', { name: editing.name }) : preset.name}</strong>
			</div>
			<Field label={t('名字')}>
				<input placeholder={preset.id === 'custom' ? t('比如：公司的网关') : preset.name} {...field('name')} />
			</Field>
			<Field label={t('接口地址')} hint={preset.id === 'custom' ? <span className="ai-sheet-link">{t('OpenAI 兼容的地址，一般以 /v1 结尾')}</span> : undefined}>
				<input type="url" placeholder={preset.openai || 'https://…/v1'} {...field('baseUrl')} />
			</Field>
			<Field label="API key" hint={<KeyLink url={preset.keyUrl} />}>
				<input type="password" autoComplete="off" placeholder={editing?.hasKey ? t('已保存（不改就留空）') : preset.noKey ? t('不用填') : t('粘贴 API key')} {...field('apiKey')} />
			</Field>
			<Field label={t('手填的模型（它不列出模型时才要）')}>
				<input placeholder={t('多个用逗号隔开')} {...field('extraModels')} />
			</Field>
			<Fold id="service-more" label={t('更多')} className="mt-2">
				<div className="grid gap-0">
					<Field label={t('Anthropic 接口地址（Claude Code 用）')}>
						<input type="url" placeholder={preset.anthropic || t('没有就留空')} {...field('anthropicUrl')} />
					</Field>
					<Field label={t('默认模型')}>
						<input placeholder={preset.model || t('留空：用它列出的第一个')} {...field('model')} />
					</Field>
					<Field label={t('快速模型（Claude Code 的小事和子任务）')}>
						<input placeholder={preset.fast || t('留空：和主模型一样')} {...field('fast')} />
					</Field>
					<div className="mt-2.5 grid gap-1.5" role="group" aria-label={t('它说哪几种接口')}>
						<span className="ai-sheet-label">{t('它说哪几种接口（「检查」会自己找出来；不对再改）')}</span>
						{PROTOCOLS.map((name) => (
							<label key={name} className="flex items-center justify-between gap-3 text-(length:--retainnote-fs-caption)">
								<span>{protocolName(name)}</span>
								<Switch checked={Boolean(protocols?.[name])} disabled={busy} aria-label={protocolName(name)} onCheckedChange={(on) => setDraft({ ...draft, protocols: { ...(protocols ?? { chat: false, responses: false, anthropic: false }), [name]: on } })} />
							</label>
						))}
					</div>
				</div>
			</Fold>
			<div className="ai-sheet-actions">
				<button type="button" disabled={busy} onClick={() => setDraft(null)}>
					{t('取消')}
				</button>
				<button type="button" disabled={busy} title={t('列出它的模型，用三种接口各问一句；不保存。')} onClick={() => void tryIt()}>
					{t('检查')}
				</button>
				<button type="button" className="is-primary" disabled={busy} onClick={() => void keep()}>
					{t('保存')}
				</button>
			</div>
			<Result said={said} />
			{checked && <CheckedLines checked={checked} />}
		</div>
	);
}

/** A saved service's models: each shown in the model menu or not (the default always). */
function ModelsShown({ service, onShown }: { service: AiService; onShown(next: AiServicesShown): void }) {
	const all = [...new Set([service.model, ...service.models, ...service.extraModels].filter(Boolean))];
	const hidden = new Set(service.hidden);
	if (!all.length) return null;
	return (
		<Fold id={`service-models-${service.id}`} label={t('在模型菜单里显示哪些（{shown}/{all}）', { shown: all.filter((model) => !hidden.has(model) || model === service.model).length, all: all.length })}>
			<ul className="grid max-h-56 gap-1 overflow-auto pr-1" aria-label={t('{name} 的模型', { name: service.name })}>
				{all.map((model) => (
					<li key={model} className="flex items-center justify-between gap-3 text-(length:--retainnote-fs-caption)">
						<span className="truncate">{model}</span>
						<Switch
							checked={!hidden.has(model) || model === service.model}
							disabled={model === service.model}
							aria-label={t('在模型菜单里显示 {model}', { model })}
							onCheckedChange={(on) => void updateAiService(service.id, { hidden: on ? service.hidden.filter((entry) => entry !== model) : [...service.hidden, model] }).then(onShown)}
						/>
					</li>
				))}
			</ul>
		</Fold>
	);
}

/**
 * 设置 › AI › 服务: the services saved, each with what it speaks and the AIs that can use it, its models (refreshed, some
 * hidden from the menu); 「加一个服务」: the kinds offered as a gallery, then the form.
 */
export function ServicesSettings({ shown, onShown, readFailed }: { shown: AiServicesShown | null; onShown(next: AiServicesShown): void; readFailed: string }) {
	const [draft, setDraft] = useState<Draft | null>(null);
	const [picking, setPicking] = useState(false);
	const [said, say] = useState(quiet);
	const [checked, setChecked] = useState<ServiceChecked | null>(null);

	function begin(preset: string, service?: AiService): void {
		setPicking(false);
		setChecked(null);
		say(quiet);
		setDraft(service
			? { id: service.id, preset: service.preset, name: service.name, baseUrl: service.baseUrl, anthropicUrl: service.anthropicUrl, apiKey: '', model: service.model, fast: service.fast, extraModels: service.extraModels.join(', '), protocols: null }
			: { id: '', preset, name: '', baseUrl: '', anthropicUrl: shown?.presets.find((entry) => entry.id === preset)?.anthropic ?? '', apiKey: '', model: '', fast: '', extraModels: '', protocols: null });
	}

	async function act(run: () => Promise<AiServicesShown & { listed?: number }>, done: (result: AiServicesShown & { listed?: number }) => string): Promise<void> {
		try {
			const next = await run();
			onShown(next);
			say({ text: done(next), tone: 'ok' });
		} catch (error) {
			say(failure(error, t('没能保存')));
		}
	}

	const logoOf = (preset: string) => shown?.presets.find((entry) => entry.id === preset)?.logo;
	return (
		<AgentPanelCard
			data-testid="ai-services"
			data-settings-card="ai-services"
			icon={Server}
			title={t('服务')}
			description={t('加一次，所有能用它的 AI 都能用：RetainNote 先问它说哪几种接口（Chat Completions、Responses、Anthropic Messages），pi 三种都行，Claude Code 要 Anthropic，Codex 要 Responses，OpenCode 要 Chat 或 Anthropic。模型从它那里列出来，不用手填。key 只存在这台电脑上。')}
		>
			<div className="ai-sheet is-in-settings">
				<ul className="grid gap-1.5" aria-label={t('服务')}>
					{shown?.services.map((service) => (
						<li key={service.id} data-service={service.id} className="grid gap-1.5 rounded-md border border-border px-2.5 py-2">
							<div className="flex min-w-0 flex-wrap items-center gap-2">
								<ServiceLogo logo={logoOf(service.preset)} name={service.name} />
								<span className="grid min-w-0 flex-1 gap-0.5">
									<strong className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{service.name}</strong>
									<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={service.baseUrl}>
										{service.baseUrl}
									</span>
								</span>
								<button type="button" aria-label={t('改 {name}', { name: service.name })} onClick={() => begin(service.preset, service)}>
									{t('改')}
								</button>
								<button type="button" aria-label={t('刷新 {name} 的模型', { name: service.name })} onClick={() => void act(() => refreshAiService(service.id), (next) => t('「{name}」现在列出 {count} 个模型', { name: service.name, count: next.listed ?? 0 }))}>
									{t('刷新模型')}
								</button>
								<button
									type="button"
									aria-label={t('删掉 {name}', { name: service.name })}
									onClick={() => {
										if (!window.confirm(t('删掉服务「{name}」和它的 key？用它的对话要在模型菜单里换一个才能接着说。', { name: service.name }))) return;
										if (draft?.id === service.id) setDraft(null);
										void act(() => deleteAiService(service.id), () => t('已删掉「{name}」', { name: service.name }));
									}}
								>
									{t('删掉')}
								</button>
							</div>
							<div className="flex flex-wrap items-center gap-1.5 text-(length:--retainnote-fs-caption)">
								{PROTOCOLS.filter((name) => service.protocols[name]).map((name) => (
									<span key={name} data-speaks={name} className="rounded-sm border border-border px-1.5 leading-5 text-muted-foreground">
										{protocolName(name)}
									</span>
								))}
								<span className="text-muted-foreground" data-used-by>
									{service.usedBy.length ? t('· {names} 能用', { names: service.usedBy.map(kindName).join('、') }) : t('· 没有 AI 能用它')}
								</span>
								<span className="text-muted-foreground">{t('· {count} 个模型', { count: service.choices.length })}</span>
								{!service.hasKey && <span className="text-muted-foreground">{t('· 没有 key')}</span>}
								{!service.checked && <span className="text-muted-foreground">{t('· 还没检查')}</span>}
							</div>
							<ModelsShown service={service} onShown={onShown} />
						</li>
					))}
				</ul>
				{shown && !shown.services.length && !draft && !picking && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有服务。加一个：选一家，粘贴 key，RetainNote 会自己找出它说哪几种接口、有哪些模型。')}</p>}
				{!draft && !picking && (
					<div className="ai-sheet-actions">
						<button type="button" className="is-primary" disabled={!shown} onClick={() => setPicking(true)}>
							<Plus className="-ml-0.5 mr-1 inline size-3.5 align-[-2px]" aria-hidden />
							{t('加一个服务')}
						</button>
					</div>
				)}
				{picking && shown && (
					<div className="mt-2 grid gap-2 border-t border-border pt-2">
						<PresetGallery presets={shown.presets} onChoose={(id) => begin(id)} />
						<div className="ai-sheet-actions">
							<button type="button" onClick={() => setPicking(false)}>
								{t('取消')}
							</button>
						</div>
					</div>
				)}
				{draft && shown && <ServiceForm shown={shown} draft={draft} setDraft={setDraft} onShown={onShown} onDone={(next, found) => { say(next); setChecked(found); }} />}
				<Result said={said.text ? said : readFailed ? { text: readFailed, tone: 'error' } : quiet} />
				{!draft && checked && <CheckedLines checked={checked} />}
			</div>
		</AgentPanelCard>
	);
}

/**
 * In an AI's settings: which service its new conversations begin on — its own setting first (the Claude account,
 * Codex's own, ~/.pi, OpenCode's free models), then each service of 服务 it can use; 「新对话用它」 on any. Each
 * conversation can be put on another in the model menu.
 */
export function AgentServices({ kind, shown, onShown, onAdd, host }: { kind: ServiceKind; shown: AiServicesShown | null; onShown(next: AiServicesShown): void; onAdd(): void; host: ModelsHost | null }) {
	const [said, say] = useState(quiet);
	if (!shown) return null;
	const own = shown.own[kind];
	const usable = shown.services.filter((service) => service.usedBy.includes(kind));
	const last = shown.last[kind]?.service ?? own.id;
	const rows = [{ id: own.id, name: own.name, about: t('{ai} 自己的设置', { ai: kindName(kind) }), logo: undefined as string | undefined }, ...usable.map((service) => ({ id: service.id, name: service.name, about: `${service.baseUrl} · ${t('{count} 个模型', { count: service.choices.length })}`, logo: shown.presets.find((entry) => entry.id === service.preset)?.logo }))];
	return (
		<AgentPanelCard data-testid={`agent-services-${kind}`} data-settings-card={`agent-services-${kind}`} icon={KeyRound} title={t('用哪家服务')} description={t('{ai}{speaks}。新对话用下面选的那家；每个对话用哪家、哪个模型，在 AI 面板的模型菜单里换。', { ai: kindName(kind), speaks: t('（{speaks}）', { speaks: speaksSaid(kind) }) })}>
			<div className="ai-sheet is-in-settings">
				<ul className="grid gap-1" aria-label={t('{ai} 能用的服务', { ai: kindName(kind) })}>
					{rows.map((row) => {
						const chosen = row.id === last;
						return (
							<li key={row.id} data-agent-service={row.id} className={cn('flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-1.5', chosen && 'border-foreground')}>
								{row.id !== own.id && <ServiceLogo logo={row.logo} name={row.name} className="size-6" />}
								<span className="grid min-w-0 flex-1 gap-0.5">
									<strong className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{row.name}</strong>
									<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={row.about}>
										{row.about}
									</span>
								</span>
								{chosen ? (
									<span className="ai-sheet-badge">{t('新对话用它')}</span>
								) : (
									<button
										type="button"
										onClick={() =>
											void useAiService(kind, row.id).then(
												(next) => {
													onShown(next);
													say({ text: t('新开的 {ai} 对话用「{name}」', { ai: kindName(kind), name: row.name }), tone: 'ok' });
													host?.saved(kind, row.name);
												},
												(error: unknown) => say(failure(error, t('没能保存'))),
											)
										}
									>
										{t('新对话用它')}
									</button>
								)}
							</li>
						);
					})}
				</ul>
				{!usable.length && <p className="ai-sheet-note">{t('「服务」里还没有 {ai} 能用的服务。', { ai: kindName(kind) })}</p>}
				<div className="ai-sheet-actions">
					<button type="button" onClick={onAdd}>
						{t('去「服务」加一个')}
					</button>
				</div>
				<Result said={said} />
			</div>
		</AgentPanelCard>
	);
}

export { KINDS as SERVICE_KINDS };
