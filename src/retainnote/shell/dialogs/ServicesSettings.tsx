import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, KeyRound, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Switch } from '@retainnote/ui/switch';
import { addAiServiceTo, checkAiService, deleteAiService, refreshAiService, saveAiService, updateAiService, useAiService, type AiService, type AiServicesShown, type ServiceChecked, type ServiceKind, type ServicePreset, type ServiceProtocol } from '../../api/client';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { LOGOS, type Vendor } from '../../ai/logos/logos';
import { AgentPanelCard } from './agent-panel-layout';
import { Field, KeyLink, Result, failure, quiet, type Said } from './models-parts';
import { Fold, StateLine } from './settings-parts';
import type { ModelsHost } from './ModelsSettings';

// The services of 设置 › AI, on each AI's own page (2026-12-03: an AI first, then what it runs on — 「Claude Code ·
// DeepSeek」 — not one page of keys for all): Claude Code's, Codex's, pi's, OpenCode's own setting and the services added
// for it (server/ai/ai-services.mjs keeps them in one list: a key saved for one AI is offered to the next, 「用已存的
// key」). 「加一个」: the kinds this AI can drive, as a gallery; then the key (the address filled in), 检查, 保存.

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

/** What a check found, line by line: whether `kind` can use it, each API (works, or why not), the AIs that could, the models. */
export function CheckedLines({ checked, kind }: { checked: ServiceChecked; kind?: ServiceKind }) {
	const some = checked.models.slice(0, 6).join('、') + (checked.models.length > 6 ? '…' : '');
	const fits = kind ? checked.usedBy.includes(kind) : null;
	return (
		<ul className="mt-2 grid gap-1 text-(length:--retainnote-fs-caption)" data-testid="service-checked">
			{kind && (
				<li data-fits={fits ? 'true' : 'false'} className={cn('font-medium', fits ? 'text-foreground' : 'text-destructive')}>
					{fits ? t('{ai} 能用它', { ai: kindName(kind) }) : t('{ai} 用不了它：{ai} {speaks}', { ai: kindName(kind), speaks: speaksSaid(kind) })}
				</li>
			)}
			{PROTOCOLS.map((name) => {
				const tried = checked.protocols[name];
				return (
					<li key={name} data-protocol={name} data-ok={tried.ok ? 'true' : 'false'} className={cn('flex gap-1.5', tried.ok ? 'text-foreground' : 'text-muted-foreground')}>
						<span aria-hidden>{tried.ok ? '✓' : '✗'}</span>
						<span>{tried.ok ? t('{api}：能用（{model} 回答了「{answer}」）', { api: protocolName(name), model: checked.model, answer: tried.answered.slice(0, 30) }) : t('{api}：{why}', { api: protocolName(name), why: tried.why })}</span>
					</li>
				);
			})}
			<li data-used-by className="text-muted-foreground">{checked.usedBy.length ? t('能用它的 AI：{names}', { names: checked.usedBy.map(kindName).join('、') }) : t('没有 AI 能用它')}</li>
			<li data-models className="text-muted-foreground">{checked.models.length ? t('它列出了 {count} 个模型：{some}', { count: checked.models.length, some }) : t('它没有列出模型：用填的那个')}</li>
		</ul>
	);
}

/** What is typed of a service: a new one (`id` empty) or one saved. */
type Draft = { id: string; preset: string; name: string; baseUrl: string; anthropicUrl: string; apiKey: string; model: string; fast: string; extraModels: string; protocols: Record<ServiceProtocol, boolean> | null };

/** The step of adding or changing one: the gallery, or the form. */
type Step = { at: 'gallery' } | { at: 'form'; draft: Draft };

/**
 * One service added for `kind`, or changed: its key first (the address filled in from its kind), 名字 and the address
 * under 更多 but for another address; the Anthropic address, the default and fast models, the APIs it speaks (found by
 * 检查) under 更多 too. 「检查」 tries it and says what works; 「保存」 tries it too and saves it if `kind` can use it. A
 * key of the same kind saved for another AI: 「用已存的 key」, not typed again.
 */
function ServiceForm({ kind, shown, draft, setDraft, onDone, onShown, onCancel }: { kind: ServiceKind; shown: AiServicesShown; draft: Draft; setDraft(next: Draft): void; onDone(said: Said): void; onShown(next: AiServicesShown): void; onCancel(): void }) {
	const [busy, setBusy] = useState(false);
	const [said, say] = useState(quiet);
	const [checked, setChecked] = useState<ServiceChecked | null>(null);
	const preset = shown.presets.find((entry) => entry.id === draft.preset) ?? shown.presets.at(-1)!;
	const custom = preset.id === 'custom';
	const editing = draft.id ? shown.services.find((entry) => entry.id === draft.id) : undefined;
	/** One of this kind saved for other AIs, its key there: offered instead of typing it again. */
	const kept = !editing && !custom ? shown.services.find((entry) => entry.preset === preset.id && entry.hasKey && !entry.usedBy.includes(kind)) : undefined;
	const field = (key: Exclude<keyof Draft, 'protocols'>) => ({ value: draft[key], onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value }), spellCheck: false, disabled: busy });
	const change = () => ({
		kind,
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
			setChecked(await checkAiService(change()));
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
			onDone({ text: t('已保存「{name}」：{ai} 的模型菜单里就有它。', { name, ai: kindName(kind) }), tone: 'ok' });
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

	const protocols = draft.protocols ?? (checked ? (Object.fromEntries(PROTOCOLS.map((name) => [name, checked.protocols[name].ok])) as Record<ServiceProtocol, boolean>) : (editing?.protocols ?? null));
	const nameField = (
		<Field label={t('名字')}>
			<input placeholder={custom ? t('比如：公司的网关') : preset.name} {...field('name')} />
		</Field>
	);
	const addressField = (
		<Field label={t('接口地址')} hint={custom ? <span className="ai-sheet-link">{t('OpenAI 兼容的地址，一般以 /v1 结尾')}</span> : undefined}>
			<input type="url" placeholder={preset.openai || 'https://…/v1'} {...field('baseUrl')} />
		</Field>
	);
	return (
		<div className="ai-sheet is-in-settings grid gap-0" data-testid="service-form">
			{kept && (
				<div className="mb-1 flex flex-wrap items-center gap-2 rounded-md border border-border bg-(--retainnote-card) px-2.5 py-2 text-(length:--retainnote-fs-caption)" data-kept-key={kept.id}>
					<span className="min-w-0 flex-1 text-muted-foreground">{t('{name} 的 key 已经存过（{ais} 在用）', { name: kept.name, ais: kept.usedBy.map(kindName).join('、') || t('没有 AI') })}</span>
					<button type="button" className="is-primary" disabled={busy} onClick={() => void reuse(kept)}>
						{t('用已存的 key')}
					</button>
				</div>
			)}
			<Field label="API key" hint={<KeyLink url={preset.keyUrl} />}>
				<input type="password" autoComplete="off" autoFocus={!custom} placeholder={editing?.hasKey ? t('已保存（不改就留空）') : preset.noKey ? t('不用填') : t('粘贴 API key')} {...field('apiKey')} />
			</Field>
			{custom && nameField}
			{custom && addressField}
			<Fold id="service-more" label={t('更多')} className="mt-2">
				<div className="grid gap-0">
					{!custom && nameField}
					{!custom && addressField}
					<Field label={t('Anthropic 接口地址（Claude Code 用）')}>
						<input type="url" placeholder={preset.anthropic || t('没有就留空')} {...field('anthropicUrl')} />
					</Field>
					<Field label={t('手填的模型（它不列出模型时才要）')}>
						<input placeholder={t('多个用逗号隔开')} {...field('extraModels')} />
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
				<button type="button" disabled={busy} onClick={onCancel}>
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
			{checked && <CheckedLines checked={checked} kind={kind} />}
		</div>
	);
}

/** A saved service's models: each shown in the model menu or not (the default always). */
function ModelsShown({ service, onShown }: { service: AiService; onShown(next: AiServicesShown): void }) {
	const all = [...new Set([service.model, ...service.models, ...service.extraModels].filter(Boolean))];
	const hidden = new Set(service.hidden);
	if (!all.length) return <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('它没有列出模型：点「改」，在「更多 › 手填的模型」里填')}</p>;
	return (
		<div className="grid gap-1.5" data-service-models={service.id}>
			<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('在模型菜单里显示哪些（{shown}/{all}）', { shown: all.filter((model) => !hidden.has(model) || model === service.model).length, all: all.length })}</p>
			<ul className="grid max-h-56 gap-1 overflow-auto pr-1" aria-label={t('{name} 的模型', { name: service.name })}>
				{all.map((model) => (
					<li key={model} className="flex min-h-6 items-center justify-between gap-3 text-(length:--retainnote-fs-caption)">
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
		</div>
	);
}

/** Where a service stands, in a word: not tried yet, no key where one is wanted, or it works. */
function standingOf(service: AiService, preset: ServicePreset | undefined): { tone: 'ok' | 'todo'; word: string } {
	if (!service.hasKey && preset && !preset.noKey && preset.id !== 'custom') return { tone: 'todo', word: t('没有 key') };
	if (!service.checked) return { tone: 'todo', word: t('还没检查') };
	return { tone: 'ok', word: t('能用') };
}

/** 「新对话用它」: the badge on the one new conversations begin on, a button on the others. */
function UseButton({ chosen, onUse }: { chosen: boolean; onUse(): void }) {
	return chosen ? (
		<span className="ai-sheet-badge flex-none" data-chosen>
			{t('新对话用它')}
		</span>
	) : (
		<Button type="button" size="xs" variant="outline" className="flex-none" onClick={onUse}>
			{t('新对话用它')}
		</Button>
	);
}

/**
 * On an AI's page of 设置 › AI: what it runs on — its own setting (the Claude account, Codex's own, ~/.pi, OpenCode's
 * free models), then each service added for it (「Claude Code · DeepSeek」: the AI runs, the service's API behind it),
 * which one its new conversations begin on (each conversation's own in the model menu); 「加一个」: the kinds of service
 * it can drive as a gallery, then the form. `begin`: opened at the gallery (the welcome's 「我有 API key」).
 */
export function AgentServices({ kind, shown, onShown, host, begin = false, failed = '' }: { kind: ServiceKind; shown: AiServicesShown | null; onShown(next: AiServicesShown): void; host: ModelsHost | null; begin?: boolean; failed?: string }) {
	const [said, say] = useState(quiet);
	const [step, setStep] = useState<Step | null>(begin ? { at: 'gallery' } : null);
	const [open, setOpen] = useState<string | null>(null);
	useEffect(() => {
		if (begin) setStep({ at: 'gallery' });
	}, [begin]);
	const ai = kindName(kind);
	const presetOf = (id: string) => shown?.presets.find((entry) => entry.id === id);
	const offered = useMemo(() => (shown ? shown.presets.filter((entry) => drives(kind, entry, shown.speaks)) : []), [shown, kind]);

	function start(preset: string, service?: AiService): void {
		say(quiet);
		const kindOf = presetOf(preset);
		setStep({
			at: 'form',
			draft: service
				? { id: service.id, preset: service.preset, name: service.name, baseUrl: service.baseUrl, anthropicUrl: service.anthropicUrl, apiKey: '', model: service.model, fast: service.fast, extraModels: service.extraModels.join(', '), protocols: null }
				: { id: '', preset, name: '', baseUrl: kindOf?.openai ?? '', anthropicUrl: kindOf?.anthropic ?? '', apiKey: '', model: '', fast: '', extraModels: '', protocols: null },
		});
	}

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

	function remove(service: AiService): void {
		const others = service.usedBy.filter((each) => each !== kind);
		const asked = others.length ? t('不让 {ai} 用「{name}」了？{others} 还在用它，key 留着。', { ai, name: service.name, others: others.map(kindName).join('、') }) : t('删掉「{name}」和它的 key？用它的对话要在模型菜单里换一个才能接着说。', { name: service.name });
		if (!window.confirm(asked)) return;
		if (open === service.id) setOpen(null);
		void act(() => deleteAiService(service.id, kind), (next) => (next.gone ? t('已删掉「{name}」', { name: service.name }) : t('{ai} 不用「{name}」了', { ai, name: service.name })));
	}

	const back = () => {
		setStep(null);
		say(quiet);
	};
	const adding = step?.at === 'form' && !step.draft.id;
	const stepTitle = !step ? '' : step.at === 'gallery' ? t('给 {ai} 加一个：选一家', { ai }) : step.draft.id ? t('改「{name}」', { name: step.draft.name }) : t('给 {ai} 加：{name}', { ai, name: presetOf(step.draft.preset)?.name ?? '' });

	const services = shown?.services.filter((service) => service.usedBy.includes(kind)) ?? [];
	const last = shown ? (shown.last[kind]?.service ?? shown.own[kind].id) : '';
	const common = COMMON.map((id) => offered.find((entry) => entry.id === id)).filter((entry): entry is ServicePreset => Boolean(entry)).slice(0, 5);

	return (
		<AgentPanelCard
			data-testid={`agent-services-${kind}`}
			data-settings-card={`agent-services-${kind}`}
			icon={KeyRound}
			title={t('用哪家的模型')}
			description={t('{ai}{speaks}。新对话用标着「新对话用它」的那家；每个对话用哪家、哪个模型，在 AI 面板的模型菜单里换。key 只存在这台电脑上，加给一个 AI 的 key，别的 AI 也能直接用。', { ai, speaks: t('（{speaks}）', { speaks: speaksSaid(kind) }) })}
			control={
				!step && (
					<Button type="button" size="sm" disabled={!shown} onClick={() => setStep({ at: 'gallery' })}>
						<Plus aria-hidden className="size-3.5" />
						{t('加一个')}
					</Button>
				)
			}
		>
			{failed && <Result said={{ text: failed, tone: 'error' }} />}
			{step && shown ? (
				<div className="grid gap-3" data-service-step={step.at}>
					<div className="flex min-w-0 items-center gap-2 border-t border-border pt-3">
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
							onDone={(next) => {
								setStep(null);
								say(next);
							}}
						/>
					)}
				</div>
			) : (
				<>
					<ul className="grid gap-1.5" aria-label={t('{ai} 用的服务', { ai })}>
						{shown && (
							<li data-agent-service={shown.own[kind].id} className={cn('flex min-w-0 items-center gap-2.5 rounded-md border border-border px-2.5 py-2', last === shown.own[kind].id && 'border-foreground/40')}>
								<AgentLogo id={kind} name={ai} className="flex-none" />
								<span className="flex min-w-0 flex-1 items-baseline gap-1 text-(length:--retainnote-fs-ui)" title={t('{ai} 自己的设置', { ai })}>
									<span className="flex-none text-muted-foreground">{ai} ·</span>
									<strong className="truncate font-medium text-foreground">{shown.own[kind].name}</strong>
								</span>
								<UseButton chosen={last === shown.own[kind].id} onUse={() => use(shown.own[kind].id, shown.own[kind].name)} />
							</li>
						)}
						{services.map((service) => {
							const preset = presetOf(service.preset);
							const standing = standingOf(service, preset);
							const others = service.usedBy.filter((each) => each !== kind);
							const expanded = open === service.id;
							const speaks = PROTOCOLS.filter((name) => service.protocols[name]);
							return (
								<li key={service.id} data-agent-service={service.id} data-service={service.id} className={cn('grid min-w-0 gap-2 rounded-md border border-border px-2.5 py-2', last === service.id && 'border-foreground/40')}>
									<div className="flex min-w-0 items-center gap-2.5">
										<button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-ring/40" aria-expanded={expanded} aria-label={t('展开 {name}', { name: service.name })} onClick={() => setOpen(expanded ? null : service.id)}>
											<ServiceLogo logo={preset?.logo} name={service.name} />
											<span className="grid min-w-0 flex-1 gap-0.5">
												<span className="flex min-w-0 items-baseline gap-1 text-(length:--retainnote-fs-ui)">
													<span className="flex-none text-muted-foreground">{ai} ·</span>
													<strong className="truncate font-medium text-foreground">{service.name}</strong>
													<ChevronRight aria-hidden className={cn('size-3.5 flex-none self-center text-muted-foreground transition-transform duration-(--retainnote-dur)', expanded && 'rotate-90')} />
												</span>
												<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={service.baseUrl}>
													{service.baseUrl}
												</span>
											</span>
										</button>
										<UseButton chosen={last === service.id} onUse={() => use(service.id, service.name)} />
									</div>
									<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-[38px] text-(length:--retainnote-fs-caption) text-muted-foreground">
										{speaks.map((name) => (
											<span key={name} data-speaks={name} title={protocolName(name)} className="rounded-sm border border-border px-1.5 leading-[18px]">
												{protocolTag(name)}
											</span>
										))}
										<span data-model-count>{t('{count} 个模型', { count: service.choices.length })}</span>
										<StateLine tone={standing.tone}>{standing.word}</StateLine>
										{others.length > 0 && <span data-used-by>{t('{names} 也在用', { names: others.map(kindName).join('、') })}</span>}
										<span className="-my-1 ml-auto flex flex-none items-center">
											<Button type="button" size="icon-xs" variant="ghost" aria-label={t('改 {name}', { name: service.name })} title={t('改')} onClick={() => start(service.preset, service)}>
												<Pencil aria-hidden />
											</Button>
											<Button type="button" size="icon-xs" variant="ghost" aria-label={t('刷新 {name} 的模型', { name: service.name })} title={t('刷新模型')} onClick={() => void act(() => refreshAiService(service.id), (next) => t('「{name}」现在列出 {count} 个模型', { name: service.name, count: next.listed ?? 0 }))}>
												<RefreshCw aria-hidden />
											</Button>
											<Button type="button" size="icon-xs" variant="ghost" aria-label={t('删掉 {name}', { name: service.name })} title={others.length ? t('{ai} 不用它了', { ai }) : t('删掉')} onClick={() => remove(service)}>
												<Trash2 aria-hidden />
											</Button>
										</span>
									</div>
									{expanded && (
										<div className="ml-[38px] border-t border-border pt-2">
											<ModelsShown service={service} onShown={onShown} />
										</div>
									)}
								</li>
							);
						})}
					</ul>
					{shown && !services.length && (
						<div className="grid gap-2 rounded-md border border-dashed border-border px-3 py-2.5" data-testid="services-empty">
							<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('填一次 key，{ai} 就能用这些家的模型；给别的 AI 加过的 key 不用再填。', { ai })}</p>
							<div className="flex flex-wrap gap-1.5" role="list" aria-label={t('常用的')}>
								{common.map((entry) => (
									<button key={entry.id} type="button" role="listitem" data-quick-pick={entry.id} aria-label={entry.name} className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-background pr-2.5 pl-1 text-(length:--retainnote-fs-caption) text-foreground transition-colors hover:bg-(--retainnote-hover)" onClick={() => start(entry.id)}>
										<ServiceLogo logo={entry.logo} name={entry.name} className="size-5 border-0 [&_svg]:size-3.5" />
										{entry.short ?? entry.name}
									</button>
								))}
								<button type="button" className="flex h-7 items-center rounded-md px-2 text-(length:--retainnote-fs-caption) text-muted-foreground transition-colors hover:bg-(--retainnote-hover) hover:text-foreground" onClick={() => setStep({ at: 'gallery' })}>
									{t('全部…')}
								</button>
							</div>
						</div>
					)}
					<Result said={said} />
				</>
			)}
		</AgentPanelCard>
	);
}

export { KINDS as SERVICE_KINDS };
