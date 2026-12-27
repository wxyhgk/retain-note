import { useEffect, useRef, useState } from 'react';

import { Box, Brain, Check, ChevronDown, Plus, Search, ShieldAlert, ShieldCheck, Star } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import { Switch } from '@retainnote/ui/switch';
import { LOGOS, type Vendor } from '../logos/logos';
import { modelName, routeOf, shortName, vendorOf, VENDORS } from './model-vendors';
import type { ConversationOption } from '@blog/agent-protocol/conversation.ts';
import { levelName, sameChoice, type MenuService, type ModelChoice, type PanelActions, type PanelState } from './panel-state';
import { OWN_SETTING } from './model-choice';

/**
 * Names the adapters give in English, said in Chinese as what they let it do without asking (the rest as they come).
 * Claude Code's "accept edits" lets it change files, but asks before a command that does something (python, rm…).
 */
const OPTION_NAMES: Record<string, string> = {
	default: t('每步都问'),
	acceptEdits: t('自动改文件（命令要问）'),
	plan: t('只做计划'),
	auto: t('自动（只问危险的）'),
	bypassPermissions: t('全部允许（不再问）'),
	'read-only': t('只读（改动都要问）'),
	'workspace-write': t('可改文件夹（联网要问）'),
	agent: t('自动（只问不安全的）'),
	'agent-full-access': t('完全访问（不再问）'),
};

// Keep the explanatory text in the menu and in the accessible label, even when the control is icon-only.
const MODE_LABELS: Record<string, string> = {
	acceptEdits: t('自动改文件'),
	auto: t('自动'),
	bypassPermissions: t('全部允许'),
	'read-only': t('只读'),
	'workspace-write': t('可改文件夹'),
	agent: t('自动'),
	'agent-full-access': t('完全访问'),
};

type Choice = { value: string; name: string; description?: string | null };

const choicesOf = (option: ConversationOption | undefined): Choice[] => (option?.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry]));

/**
 * How hard it thinks (the conversation's thought_level option), as OpenChamber's variant control: its icon and
 * the level (the higher ones in amber and red); a level chosen from a menu, Shift+Tab the next.
 */
// From OpenChamber: packages/ui/src/components/chat/ModelControls.tsx renderVariantSelector (adapted).
export function EffortMenu({ option, onChange }: { option: ConversationOption; onChange(value: string): void }) {
	const choices = choicesOf(option);
	const at = Math.max(0, choices.findIndex((choice) => choice.value === String(option.currentValue)));
	const named = levelName;
	const label = choices[at] ? t('思考：{level}', { level: named(choices[at]) }) : option.name;
	// Its tone: the top level red, the one under it amber, the rest the words' own (getEffortTone).
	const tone = choices.length > 2 && at === choices.length - 1 ? 'max' : choices.length > 2 && at === choices.length - 2 ? 'high' : 'default';
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" className="ai-effort" data-level={tone} title={t('{label}（Shift+Tab 换）', { label })} aria-label={label}>
					<Brain aria-hidden />
					<span className="ai-effort-level" aria-hidden>
						{choices[at] ? named(choices[at]) : ''}
					</span>
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="end" className="ai-menu oc-glass-popover w-40">
				<DropdownMenuLabel className="ai-menu-label">{t('思考强度')}</DropdownMenuLabel>
				<DropdownMenuRadioGroup value={String(option.currentValue)} onValueChange={onChange}>
					{choices.map((choice) => (
						<DropdownMenuRadioItem key={choice.value} value={choice.value} className="ai-menu-item">
							{named(choice)}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				<div className="ai-menu-keys">{t('↑↓ 选 · Shift+Tab 换')}</div>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** A maker's logo, in its own colours (the author's call: logos not made grey); `color={false}`: in the words' one colour. */
export function Logo({ vendor, color = true }: { vendor: Vendor | null; color?: boolean }) {
	if (!vendor) return <Box className="ai-logo is-none" aria-hidden />;
	// Our own copies of their SVGs (logos.ts), nothing of the page's.
	return <span className="ai-logo" aria-hidden="true" dangerouslySetInnerHTML={{ __html: color ? LOGOS[vendor].color : LOGOS[vendor].mono }} />;
}

/** A model as the picker lists it: what choosing it does, whose it is, its names, how it is paid for. */
type Entry = { key: string; choice: ModelChoice; vendor: Vendor | null; name: string; route: string | null; via: 'account' | 'key' | null; group: { key: string; label: string; logo: Vendor | null } | null };

/**
 * The service a model's name says it is had through, shown apart and fainter than the name (which goes without it, so a
 * long one is not cut short by it): `cloudflare-ai-gateway/Muse Spark` → Muse Spark, under Meta, cloudflare-ai-gateway.
 * Not when the service is its maker's own (`deepseek/DeepSeek V4`), or the group it is under (Cloudflare's `Beam`).
 */
function routeShown(name: string, vendor: Vendor | null): string | null {
	const route = routeOf(name);
	const routeVendor = route ? vendorOf([], route) : null;
	return route && !(routeVendor && routeVendor === vendor) ? route : null;
}

/**
 * The model, as Notion's: its maker's logo and its name under the input, after the AI that runs it (AgentMenu); chosen
 * from a picker of the starred ones and each maker's (with whether a subscription account or an API key pays for it),
 * found by typing its name; at its foot, what it may do without asking. Another service's: the conversation gone on
 * with by it.
 */
export function ModelMenu({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { conversation, agents, favorites, switching, picking } = state;
	const [open, setOpen] = useState(false);
	/** What the model chosen is for: switched to, the last turn tried again by it (换个模型重试), or an answer looked at by it (让另一个 AI 看看). */
	const [purpose, setPurpose] = useState<'switch' | 'retry' | 'opinion'>('switch');
	const [query, setQuery] = useState('');
	const [active, setActive] = useState(0);
	const [services, setServices] = useState<MenuService[]>([]);
	/** The source whose models are listed (its tab among the sources): the one the conversation runs on, until another is chosen. */
	const [viewed, setViewed] = useState<string | null>(null);
	const list = useRef<HTMLDivElement>(null);
	const agentId = conversation?.agent.id ?? state.agent;
	const agent = agents.find((entry) => entry.id === agentId);
	const kind = agent?.kind ?? 'other';
	const options = conversation?.configOptions ?? [];
	const model = options.find((option) => option.category === 'model' && option.type === 'select');
	const mode = options.find((option) => option.category === 'mode' && option.type === 'select');
	const choices = choicesOf(model);
	const current = choices.find((choice) => choice.value === String(model?.currentValue));
	const here = conversation ? actions.currentService(conversation) : null;
	// Another AI looking at an answer is asked beside the conversation, whatever it is doing.
	const scheduling = purpose === 'switch' && conversation?.state === 'running' && !conversation.groupChat;
	const busy = purpose !== 'opinion' && ((!scheduling && conversation?.state === 'running') || conversation?.state === 'starting' || !!conversation?.pendingModel?.applying || switching);
	/** Whether its models are had through the services of 设置 › AI › 服务, listed here (Claude Code's, Codex's, pi's, OpenCode's). */
	const serviced = kind === 'claude' || kind === 'codex' || kind === 'pi' || kind === 'opencode';
	const ownId = serviced ? OWN_SETTING[kind] ?? null : null;
	/** How a service is paid for: Claude's account, Codex's own login a subscription; a service's key, by use. */
	const viaOf = (service: string | null): Entry['via'] => (service === 'claude-account' || service === 'codex-own' ? 'account' : service && service !== 'pi-own' && service !== 'opencode-own' ? 'key' : null);
	const onService = serviced && here !== null && here !== ownId;
	/** The service the conversation runs on, as the menu lists it (its logo, its name). */
	const hereService = onService ? services.find((entry) => entry.id === here) : undefined;
	const hereName = hereService?.name ?? conversation?.service ?? null;
	const logoOf = (logo: string | undefined): Vendor | null => (logo && logo in LOGOS ? (logo as Vendor) : null);

	/** The service its models are had through, telling whose they are (pi's say so themselves: `deepseek/…`). */
	const through = kind === 'pi' ? null : hereService?.logo || here;
	// Every model it can choose: the conversation's (pi's by their service), the other services' (each its group), its own
	// setting's.
	const entries: Entry[] = [];
	for (const choice of choices) {
		const named = modelName(choice);
		const provider = kind === 'pi' && !onService && choice.value.includes('/') ? choice.value.split('/')[0]! : here;
		const vendor = vendorOf([choice.value, choice.name, choice.description], through);
		const group = onService ? { key: `service:${here}`, label: hereName ?? '', logo: logoOf(hereService?.logo) } : null;
		entries.push({ key: `here:${choice.value}`, choice: { agent: agentId, provider: serviced ? here : null, value: choice.value, name: named }, vendor, name: named, route: onService ? hereName : routeShown(choice.name, vendor), via: viaOf(provider), group });
	}
	for (const service of services) {
		if (scheduling || !service.usable || service.id === here || !serviced) continue;
		const models = service.models.length ? service.models : [{ value: '', name: t('默认模型') }];
		const group = { key: `service:${service.id}`, label: service.name, logo: service.own ? vendorOf([agentId]) : logoOf(service.logo) };
		for (const choice of models) {
			const named = choice.value ? modelName(choice) : choice.name;
			const vendor = service.own ? vendorOf([agentId]) : vendorOf([choice.value, choice.name], service.logo || service.id);
			entries.push({ key: `${service.id}:${choice.value}`, choice: { agent: agentId, provider: service.id, value: choice.value, name: named }, vendor, name: named, route: service.name, via: viaOf(service.id), group });
		}
	}
	// An answer looked at: by another AI too, with the model it begins with.
	if (purpose === 'opinion') {
		for (const other of agents) {
			if (other.id === agentId) continue;
			entries.push({ key: `agent:${other.id}`, choice: { agent: other.id, provider: null, value: '', name: other.name }, vendor: vendorOf([other.id, other.name]), name: t('{name}（它的默认模型）', { name: other.name }), route: null, via: null, group: null });
		}
	}
	const isCurrent = (choice: ModelChoice) => choice.agent === agentId && choice.value === String(model?.currentValue) && (!serviced || (choice.provider ?? here) === here);

	// What the picker lists: the starred first; then the conversation's service's, its own setting's by their makers, each
	// other service's (its logo and name), its own setting's way back; as typed for, those whose names have it.
	const needle = query.trim().toLowerCase();
	const matches = (entry: Entry) => !needle || [entry.name, VENDORS.find((vendor) => vendor.id === entry.vendor)?.name, entry.choice.value, entry.group?.label].join(' ').toLowerCase().includes(needle);
	const starred: Entry[] = needle || scheduling
		? []
		: favorites.map((choice) => entries.find((entry) => sameChoice(entry.choice, choice)) ?? { key: `star:${choice.agent}:${choice.provider}:${choice.value}`, choice, vendor: vendorOf([choice.value, choice.name], choice.provider), name: choice.name, route: null, via: viaOf(choice.provider), group: null });
	type Group = { key: string; label: string; logo: Vendor | null; service: boolean; entries: Entry[] };
	const byService = [...new Map(entries.filter((entry) => entry.group).map((entry) => [entry.group!.key, entry.group!])).values()].map((group): Group => ({ ...group, service: true, entries: entries.filter((entry) => entry.group?.key === group.key && matches(entry)) }));
	const byMaker = [...VENDORS.map((vendor) => vendor.id), null].map((vendor): Group => ({ key: `vendor:${vendor ?? 'other'}`, label: VENDORS.find((entry) => entry.id === vendor)?.name ?? t('其他'), logo: null, service: false, entries: entries.filter((entry) => !entry.group && entry.vendor === vendor && matches(entry)) }));
	// Where its models come from, a tab each (2026-12-04, 「切换中转不顺」: every service's models in one long list, the
	// same model under each): its own setting and the services added for it, in the order of 设置; the models of the one
	// chosen listed (all of them, as typed for, when searching). Not while another AI is asked to look (its own list).
	const sources = serviced && purpose !== 'opinion' && !scheduling ? services.filter((service) => service.usable) : [];
	const tabbed = sources.length > 0 && !needle;
	const shownSource = viewed && sources.some((service) => service.id === viewed) ? viewed : here;
	const ofShown = (group: { key: string; service: boolean }) => (!tabbed ? true : shownSource === here ? !group.service || group.key === `service:${here}` : group.key === `service:${shownSource}`);
	const groups = [...byService.filter((group) => group.key === `service:${here}`), ...byMaker, ...byService.filter((group) => group.key !== `service:${here}`)].filter((group) => group.entries.length && ofShown(group));
	const rows = [...starred, ...groups.flatMap((group) => group.entries)];
	const at = Math.min(active, Math.max(0, rows.length - 1));

	const shownVendor = current ? vendorOf([current.value, current.name, current.description], through) : null;
	// No model said (an AI that does not tell its models): its own, as the AI chooses (its name is beside it, AgentMenu).
	const label = switching || conversation?.pendingModel?.applying ? t('正在换…') : conversation?.pendingModel ? t('下轮使用 {name}', { name: conversation.pendingModel.name }) : current ? shortName(modelName(current), shownVendor) : t('默认模型');

	function choose(entry: Entry): void {
		if (busy) return;
		setOpen(false);
		if (purpose === 'retry') actions.retryWith(entry.choice);
		else if (purpose === 'opinion') {
			if (picking.item) actions.secondOpinion(picking.item, entry.choice);
		} else actions.switchTo(entry.choice);
	}

	/**
	 * A source's tab: its models listed; to switch (the conversation not at work), the conversation gone on with on it at
	 * once — the model it is on now if that one has it, else its first — the menu left open on its models.
	 */
	function pickSource(service: MenuService): void {
		setViewed(service.id);
		setActive(0);
		if (purpose !== 'switch' || busy || service.id === here) return;
		const same = current && service.models.find((model) => model.value === current.value);
		const model = same ?? service.models[0];
		actions.switchTo({ agent: agentId, provider: service.id, value: model?.value ?? '', name: model ? modelName(model) : service.name });
	}

	function opened(next: boolean, why: 'switch' | 'retry' | 'opinion' = 'switch'): void {
		setOpen(next);
		if (!next) return;
		setPurpose(why);
		setQuery('');
		setActive(0);
		setViewed(null);
		actions.services(agentId).then(setServices, () => setServices([]));
	}

	// Asked open (⌘/, 换个模型重试).
	useEffect(() => {
		if (picking.at) opened(true, picking.purpose);
	}, [picking.at]);

	function keyDown(event: React.KeyboardEvent): void {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const next = (at + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % Math.max(1, rows.length);
			setActive(next);
			list.current?.querySelector(`[data-row="${next}"]`)?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter' && rows[at]) {
			event.preventDefault();
			choose(rows[at]!);
		}
	}

	let index = 0;
	/** One model's row; `short`, under its maker's name (the name without the maker's). */
	const row = (entry: Entry, short = false) => {
		const position = index++;
		const name = short ? shortName(entry.name, entry.vendor) : entry.name;
		const starredNow = favorites.some((choice) => sameChoice(choice, entry.choice));
		return (
			<div
				key={`${position}:${entry.key}`}
				data-row={position}
				role="option"
				aria-selected={position === at}
				aria-disabled={busy}
				className={cn('ai-pick', entry.route && 'has-route', position === at && 'is-active', isCurrent(entry.choice) && 'is-current')}
				onPointerMove={() => setActive(position)}
				onClick={() => choose(entry)}
			>
				<Logo vendor={entry.vendor} color />
				<span className="ai-pick-name" title={entry.route ? `${entry.route}/${entry.name}` : entry.name}>
					{name}
				</span>
				{entry.route && <span className="ai-pick-route">{entry.route}</span>}
				{entry.via && <span className="ai-pick-via">{entry.via === 'account' ? t('账号') : 'key'}</span>}
				<Check className="ai-pick-check" aria-hidden />
				<button
					type="button"
					className={cn('ai-pick-star', starredNow && 'is-starred')}
					aria-label={starredNow ? t('取消常用') : t('设为常用')}
					title={starredNow ? t('取消常用') : t('设为常用')}
					onClick={(event) => {
						event.stopPropagation();
						actions.toggleFavorite(entry.choice);
					}}
				>
					<Star aria-hidden />
				</button>
			</div>
		);
	};

	return (
		<Popover open={open} onOpenChange={(next) => opened(next)}>
			<PopoverTrigger asChild>
				<button type="button" className="ai-model" aria-label={t('模型：{name}', { name: label })} title={agent ? (conversation?.service ? t('{model} · {service}（{agent} 运行）', { model: current ? modelName(current) : label, agent: agent.name, service: conversation.service }) : t('{model}（{agent} 运行）', { model: current ? modelName(current) : label, agent: agent.name })) : label}>
					<Logo vendor={shownVendor} />
					<span className="ai-model-label">{label}</span>
					<ChevronDown className="ai-model-chevron" aria-hidden />
				</button>
			</PopoverTrigger>
			{/* Gone at once when closed (no fading out): while it faded it still took Esc, which then did not stop the AI. */}
			<PopoverContent side="top" align="end" className="ai-picker oc-glass-popover" style={open ? undefined : { animation: 'none' }} onOpenAutoFocus={(event) => event.preventDefault()}>
				{purpose === 'retry' && <p className="ai-picker-purpose">{t('换个模型重试：选一个模型，从断的地方接着做')}</p>}
				{scheduling && <p className="ai-picker-purpose">{t('本轮继续使用当前模型。选其他模型下轮生效，选回当前模型可取消预约。')}</p>}
				{purpose === 'opinion' && <p className="ai-picker-purpose">{t('让另一个 AI 看看：选谁来看这条回答（只看不改）。换个模型更能看出问题')}</p>}
				<div className="ai-picker-search">
					<Search aria-hidden />
					<input
						autoFocus
						value={query}
						placeholder={t('搜索模型（⌘/ 打开，⌥⌘↑↓ 换常用的）')}
						aria-label={t('搜索模型')}
						onChange={(event) => {
							setQuery(event.target.value);
							setActive(0);
						}}
						onKeyDown={keyDown}
					/>
				</div>
				{sources.length > 0 && !needle && (
					<div className="ai-picker-sources" role="tablist" aria-label={t('模型从哪来')}>
						{sources.map((service) => (
							<button
								key={service.id}
								type="button"
								role="tab"
								aria-selected={service.id === shownSource}
								data-source={service.id}
								className={cn('ai-picker-source', service.id === here && 'is-current')}
								title={service.id === here ? t('{name}（这个对话在用）', { name: service.name }) : purpose === 'switch' && !busy ? t('换到 {name}', { name: service.name }) : service.name}
								onClick={() => pickSource(service)}
							>
								<Logo vendor={service.own ? vendorOf([agentId]) : logoOf(service.logo)} />
								<span className="ai-picker-source-name">{service.own ? ownShort(kind, service.name) : service.name}</span>
							</button>
						))}
						{purpose === 'switch' && (
							<button
								type="button"
								className="ai-picker-source is-add"
								aria-label={t('加一家（中转或厂商的 key）')}
								title={t('加一家（中转或厂商的 key）')}
								onClick={() => {
									setOpen(false);
									actions.openModels(`agent-services-${kind}`, true);
								}}
							>
								<Plus aria-hidden />
							</button>
						)}
					</div>
				)}
				<div ref={list} className="ai-picker-list" role="listbox" aria-label={t('模型')}>
					{starred.length > 0 && (
						<>
							<p className="ai-picker-label">{t('常用')}</p>
							{starred.map((entry) => row(entry))}
						</>
					)}
					{groups.map((group) => (
						<div key={group.key} role="group" aria-label={group.label} data-service-group={group.service ? group.key.slice('service:'.length) : undefined}>
							<p className={cn('ai-picker-label', group.service && 'is-service')}>
								{group.service && <Logo vendor={group.logo} />}
								{group.label}
							</p>
							{group.entries.map((entry) => row(entry, !group.service))}
						</div>
					))}
					{!rows.length && <p className="ai-picker-empty">{t('没有匹配的模型')}</p>}
				</div>
				{/* Which AI runs it is a menu of its own beside this one (AgentMenu); here what else it is run with. */}
				<div className="ai-picker-foot" hidden={purpose === 'opinion' || (!mode && kind !== 'pi')}>
					{kind === 'pi' && <label className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 text-xs text-muted-foreground">
						<span>{t('新对话使用 OS 命令沙盒')}</span>
						<Switch checked={state.shellSandbox} onCheckedChange={actions.setShellSandbox} aria-label={t('新对话使用 OS 命令沙盒')} />
					</label>}
					{mode && <PermissionMenu mode={mode} actions={actions} closePicker={() => setOpen(false)} />}
				</div>
			</PopoverContent>
		</Popover>
	);
}

/** An AI's own setting as its tab says it, short: Claude's account, what Codex, pi are set up with, OpenCode's free models. */
const ownShort = (kind: string, name: string): string => ({ claude: t('Claude 账号'), codex: t('Codex 自带'), pi: t('pi 自带'), opencode: t('OpenCode 免费') })[kind] ?? name;

/** Both entry points use the current conversation's advertised modes and the same change action. */
export function PermissionMenu({ mode, actions, closePicker }: { mode: ConversationOption; actions: PanelActions; closePicker?(): void }) {
	const choices = choicesOf(mode);
	const current = String(mode.currentValue);
	const value = OPTION_NAMES[current] ?? choices.find((choice) => choice.value === current)?.name ?? current;
	const label = t('权限：{value}', { value });
	const full = current === 'bypassPermissions' || current === 'agent-full-access';
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				{closePicker ? (
					<button type="button" className="ai-picker-foot-item" aria-label={label}>
						<span className="ai-picker-foot-label">{t('权限')}</span>
						<span className="ai-picker-foot-value">{value}</span>
						<ChevronDown aria-hidden />
					</button>
				) : (
					<button type="button" className="ai-mode" aria-label={label} title={label} data-unrestricted={full || undefined}>
						{full ? <ShieldAlert aria-hidden /> : <ShieldCheck aria-hidden />}
						<span>{MODE_LABELS[current] ?? value}</span>
					</button>
				)}
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align={closePicker ? 'start' : 'end'} className="ai-menu w-56">
				<DropdownMenuLabel>{t('权限')}</DropdownMenuLabel>
				<DropdownMenuRadioGroup value={current} onValueChange={(value) => {
					closePicker?.();
					actions.setOption(mode.id, value);
				}}>
					{choices.map((choice) => (
						<DropdownMenuRadioItem key={choice.value} value={choice.value} className="ai-menu-item">
							{OPTION_NAMES[choice.value] ?? choice.name}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
