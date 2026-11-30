import { useEffect, useMemo, useState } from 'react';
import { KeyRound, Search } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { checkPiModels, savePiModels, type PiProvider } from '../../api/client';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { LOGOS, type Vendor } from '../../ai/logos/logos';
import { AgentPanelCard } from './agent-panel-layout';
import { Field, KeyLink, Result, failure, quiet } from './models-parts';
import type { ModelsHost } from './ModelsSettings';

export type PiShown = { chosen: string; providers: PiProvider[] };

/** Whose logo a service of pi's has (logos.ts, lobe-icons'): by its id in pi's catalog. One not here: its first letter. */
const VENDOR_OF: Record<string, Vendor> = {
	deepseek: 'deepseek',
	'moonshotai-cn': 'kimi',
	'kimi-coding': 'kimi',
	'zai-coding-cn': 'zhipu',
	'minimax-cn': 'minimax',
	'qwen-token-plan-cn': 'qwen',
	'xiaomi-token-plan-cn': 'xiaomi',
	openrouter: 'openrouter',
	openai: 'openai',
	google: 'gemini',
	anthropic: 'claude',
	xai: 'grok',
};

/** The groups the services are listed in (model-presets.json's `group`), in this order; one with none, last. */
function groupNames(): Array<[string, string]> {
	return [
		['cn', t('国内')],
		['global', t('国外')],
		['relay', t('中转')],
		['local', t('本机')],
		['', t('其他')],
	];
}

/** A service's logo, in one colour (the words'): the interface is black, white and gray. */
function ProviderLogo({ provider }: { provider: PiProvider }) {
	const vendor = VENDOR_OF[provider.id];
	const box = 'grid size-7 flex-none place-items-center rounded-md border border-border bg-background text-(length:--retainnote-fs-title) text-foreground';
	if (provider.id === 'pi-own') {
		return (
			<span className={box}>
				<AgentLogo id="pi" name="pi" />
			</span>
		);
	}
	if (!vendor) {
		return (
			<span className={cn(box, 'text-(length:--retainnote-fs-caption) font-semibold text-muted-foreground')} aria-hidden="true">
				{[...provider.name.trim()][0]?.toUpperCase() ?? '?'}
			</span>
		);
	}
	// Our own copies of their SVGs (logos.ts), nothing of the page's.
	return <span className={cn(box, '[&_svg]:block [&_svg]:size-4')} aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGOS[vendor].color }} />;
}

/**
 * The services pi can use, as a gallery (the idea of Vibex's 新建供应商: logos in a grid, in groups, searched; drawn
 * here anew): grouped 国内, 国外, 中转, 本机; each its logo, its name, where it is; found by name, pinyin or English.
 * `chosen`: the one whose key is filled in below; `using`: the one pi uses now (saved).
 */
function ProviderGallery({ providers, chosen, using, onChoose }: { providers: PiProvider[]; chosen: string; using: string; onChoose(id: string): void }) {
	const [query, setQuery] = useState('');
	const found = useMemo(() => new Set(fuzzyFilter(providers, query, { title: (entry) => entry.name, also: (entry) => `${entry.id} ${entry.site ?? ''} ${entry.words ?? ''}` }).map((entry) => entry.id)), [providers, query]);
	const groups = groupNames()
		.map(([id, name]) => ({ id, name, entries: providers.filter((entry) => (entry.group ?? '') === id && found.has(entry.id)) }))
		.filter((group) => group.entries.length);
	return (
		<div className="grid gap-3">
			<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
				<Search aria-hidden className="size-3.5 flex-none" />
				<input className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" aria-label={t('搜索模型服务商')} placeholder={t('搜索：名字、拼音或英文')} value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} />
			</label>
			<div className="grid gap-3" role="radiogroup" aria-label={t('pi 的模型来源')}>
				{groups.map((group) => (
					<section key={group.id} className="grid gap-1.5" data-provider-group={group.id || 'other'}>
						<h4 className="text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{group.name}</h4>
						<div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-1.5">
							{group.entries.map((entry) => {
								const on = entry.id === chosen;
								return (
									<button
										key={entry.id}
										type="button"
										role="radio"
										aria-checked={on}
										aria-label={entry.name}
										title={entry.name}
										data-provider={entry.id}
										className={cn('flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors hover:bg-(--retainnote-hover)', on ? 'border-foreground bg-accent hover:bg-accent' : 'border-input')}
										onClick={() => onChoose(entry.id)}
									>
										<ProviderLogo provider={entry} />
										<span className="grid min-w-0 flex-1 gap-0.5">
											<span className="flex min-w-0 items-center gap-1 text-(length:--retainnote-fs-ui) font-medium text-foreground">
												<span className="truncate">{entry.short ?? entry.name}</span>
												{entry.hasKey && <KeyRound className="size-3 flex-none text-muted-foreground" aria-hidden />}
											</span>
											<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{entry.id === using ? t('pi 现在用它') : entry.site}</span>
										</span>
									</button>
								);
							})}
						</div>
					</section>
				))}
				{!groups.length && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
			</div>
		</div>
	);
}

/**
 * 设置 › AI › 模型和账号 › pi: which service of pi's catalog it uses (the gallery), with that service's key, tried with a
 * word (检查, which lists its models) and saved (保存: new pi conversations use it). The key goes to this machine's
 * settings only; the page is never given it back. `shown`, `onShown`: what is saved, kept by the 模型和账号 page (its
 * list says from it whether pi can answer).
 */
export function PiSettings({ shown, onShown, host }: { shown: PiShown | null; onShown(next: PiShown): void; host: ModelsHost | null }) {
	const [chosen, setChosen] = useState('');
	const [key, setKey] = useState('');
	const [said, say] = useState(quiet);
	const [checking, setChecking] = useState(false);

	// Read: the service saved is the one chosen at first.
	useEffect(() => {
		if (shown && !chosen) setChosen(shown.chosen);
	}, [shown]);

	const current = shown?.providers.find((entry) => entry.id === chosen);
	const own = Boolean(current && !current.env);

	function choose(id: string): void {
		setChosen(id);
		setKey('');
		say(quiet);
	}

	/** Saves the service chosen, with the key typed (left empty, the one saved is kept). */
	async function store(): Promise<boolean> {
		if (!current) return false;
		try {
			onShown(await savePiModels({ provider: current.id, ...(key.trim() ? { apiKey: key.trim() } : {}) }));
			setKey('');
			return true;
		} catch (error) {
			say(failure(error, t('没能保存')));
			return false;
		}
	}

	async function check(): Promise<void> {
		if (!(await store())) return;
		say({ text: t('正在问一句…'), tone: '' });
		setChecking(true);
		try {
			const answer = await checkPiModels();
			say({ text: t('能用：{model} 回答了「{answer}」。这家的模型：{models}', { model: answer.model, answer: answer.answered.slice(0, 40), models: answer.models.map((model) => model.split('/').slice(1).join('/')).join('、') }), tone: 'ok' });
		} catch (error) {
			say(failure(error, t('不能用')));
		} finally {
			setChecking(false);
		}
	}

	async function save(): Promise<void> {
		if (!(await store())) return;
		say({ text: t('已保存；新开的 pi 对话会用它。'), tone: 'ok' });
		host?.saved('pi', current?.name ?? '');
	}

	return (
		<div className="grid gap-3" data-testid="models-pi" data-settings-card="pi">
			<AgentPanelCard title={t('模型从哪家来')} description={t('选一家，下面填上那家的 API key。pi 自带各家的模型列表，只要 key。')}>
				{shown ? <ProviderGallery providers={shown.providers} chosen={chosen} using={shown.chosen} onChoose={choose} /> : <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('正在读设置…')}</p>}
			</AgentPanelCard>
			{current && (
				<AgentPanelCard icon={<ProviderLogo provider={current} />} title={current.name} description={own ? t('用 pi 在这台电脑上自己的设置和登录（~/.pi），模型从输入框下面选。') : current.site}>
					<div className="ai-sheet is-in-settings">
						<div className="ai-sheet-keyed" hidden={own}>
							<Field label="API key" hint={<KeyLink url={current.keyUrl} />}>
								<input type="password" autoComplete="off" spellCheck={false} placeholder={current.hasKey ? t('已保存（不改就留空）') : t('粘贴 API key（pi 从 {env} 读）', { env: current.env })} value={key} onChange={(event) => setKey(event.target.value)} />
							</Field>
							<p className="ai-sheet-note">{t('「检查」用一句话试一下，并列出这家的模型。')}</p>
						</div>
						<div className="ai-sheet-actions">
							<button type="button" hidden={own} disabled={checking} onClick={() => void check()}>
								{t('检查')}
							</button>
							<button type="button" className="is-primary" onClick={() => void save()}>
								{t('保存')}
							</button>
						</div>
						<Result said={said} />
					</div>
				</AgentPanelCard>
			)}
		</div>
	);
}
