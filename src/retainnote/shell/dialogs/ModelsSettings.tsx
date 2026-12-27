import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChartColumnBig, Plus, RotateCw, ScanSearch, ScanText, Search } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Switch } from '@retainnote/ui/switch';
import type { AiSettingsShown } from '../../api/client';
import { aiServices, listAgents, panelAccounts, saveAgents, type AgentsShown, type AiServicesShown, type DeepSeekAccountShown, type OpenCodeShown, type PanelAccounts, type ServiceKind } from '../../api/client';
import { aiAway } from '../../api/http';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { AgentCatalog } from './AgentCatalog';
import { AiSettings } from './AiSettings';
import { AgentPanelCard } from './agent-panel-layout';
import { DeepSeekAccountSettings } from './DeepSeekAccountSettings';
import { errorText, Status } from './Frame';
import { OpenCodeSettings } from './OpenCodeSettings';
import { AgentServices, type OwnRow } from './ServicesSettings';
import { SemanticSettings } from './SemanticSettings';
import { StateIcon, usePointed } from './settings-parts';
import { USAGE_COUNTED, UsageSettings } from './UsageSettings';
import { CLAUDE_LOGIN, CODEX_LOGIN, Result, quiet, type Line } from './models-parts';

/** What 设置 › AI asks of the AI panel (ai/panel/panel-state.ts makes it, wiring/ai-chat.ts gives it, ask.ts keeps it). */
export type ModelsHost = {
	/** Runs a command in the 终端 tab (an account's login, which asks in the browser and the terminal). */
	runInTerminal(command: string): void;
	/** The service `agent` (claude, pi, codex, opencode) begins on was chosen: a conversation begun with it from now on uses it. */
	saved(agent: string, name: string): void;
	/** Signed in to an account (DeepSeek), or one ready to use (OpenCode): its AI is now among the panel's, and the panel goes on with it; `said` in the toast (else 「已登录…」). */
	connected(agent: string, name: string, said?: string): void;
};

/** An AI as the page lists it: `key` is what it is chosen by (and its `data-settings-card`), `agent` its id among the AIs. */
type Entry = { key: string; agent: string; name: string; about: string; badge?: string; switchable: boolean; repository?: string };

/**
 * Where an AI stands, in a word anyone follows: ok (能用), off (没打开), todo (something to do first: 要登录, or what it
 * is when it is not a login: 要下载, 服务已删掉…), busy (going on).
 */
type Standing = { word: string; tone: 'ok' | 'todo' | 'busy' | 'off' };

/**
 * Not AIs: the registry's AIs to connect (under the AIs, one more of them), then at the foot of the list the AI settings
 * that are not the panel's (识别图片, 按意思搜, 用量: each its old part's name, `#settings-<it>` as it was). What is the
 * same for every AI (新对话默认用, 重启后接着做) is on 设置 › 通用 (AiGeneralSettings.tsx), not a second 通用 here.
 */
const CATALOG = 'catalog';
const VISION = 'ai-vision';
const SEMANTIC = 'ai-search';
const USAGE = 'ai-usage';
const FOOT = [VISION, SEMANTIC, USAGE, CATALOG];

/** RetainNote's own AIs, the easiest first: free with no login, an account in the browser, a key, a subscription's accounts. */
function builtIns(): Entry[] {
	return [
		{ key: 'opencode', agent: 'opencode', name: 'OpenCode', about: t('内置 AI，启用后自动下载，换版后继续使用。免费模型无需登录或填写 key。'), switchable: true },
		{ key: 'deepseek', agent: 'deepseek-harness', name: 'DeepSeek', badge: t('推荐'), about: t('用 DeepSeek 账号登录就能用，不用填 API key；按用量从账号余额里扣钱。'), switchable: true },
		{ key: 'pi', agent: 'pi', name: 'pi', about: t('RetainNote 自带的 AI，AI 面板默认用它：哪一家的 key 都能用，或者用它在这台电脑上自己的设置。'), switchable: false },
		{ key: 'claude', agent: 'claude', name: 'Claude Code', about: t('用 Claude 账号，或者加一家说 Anthropic 接口的（DeepSeek、Kimi、智谱……）。'), switchable: true },
		{ key: 'codex', agent: 'codex', name: 'Codex', about: t('用 ChatGPT 账号，或者加一家说 OpenAI Responses 接口的。'), switchable: true },
	];
}

/**
 * The card asked for (`openSettings('ai', card)`, or found by 设置's search) as what it chooses in the list: an AI's id is
 * taken for its card too.
 */
const keyOf = (card: string | undefined) => (card === 'deepseek-harness' ? 'deepseek' : card === 'ai-services' ? 'pi' : card?.startsWith('agent-services-') ? card.slice('agent-services-'.length) : card || '');

/**
 * The head of what is shown at the right: its logo, its name, what it is in a muted line under it (the whole of it on
 * hover); at the right, where it stands and its switch (whether the AI panel offers it), the one place for both.
 */
function PaneHead({ icon, name, badge, about, standing, control }: { icon: ReactNode; name: string; badge?: string; about: string; standing?: Standing | null; control?: ReactNode }) {
	return (
		<header className="flex items-center gap-3">
			<span className="grid size-9 flex-none place-items-center rounded-md border border-border bg-background text-muted-foreground">{icon}</span>
			<div className="grid min-w-0 flex-1 gap-0.5">
				<h3 className="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--retainnote-fs-title) font-semibold text-accent-foreground">
					{name}
					{badge && <span className="rounded-full border border-border px-1.5 text-(length:--retainnote-fs-caption) font-medium leading-[18px] text-muted-foreground">{badge}</span>}
				</h3>
				<p className="line-clamp-2 text-(length:--retainnote-fs-caption) text-muted-foreground" title={about} data-about>
					{about}
				</p>
			</div>
			{standing && (
				<span className={cn('flex flex-none items-center gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground', standing.tone === 'ok' && 'text-foreground')} data-standing={standing.tone}>
					<StateIcon tone={standing.tone} />
					{standing.word}
				</span>
			)}
			{control}
		</header>
	);
}

/**
 * 设置 › AI (the AI panel's 设置 › AI opens it): the AIs set up in one place, in two columns (the idea of Vibex's
 * 配置中心: the AIs listed at the left, the one chosen set up at the right; drawn here anew). At the left, one line each:
 * RetainNote's AIs (OpenCode, DeepSeek, pi, Claude Code, Codex) and those connected from the ACP registry, each its logo,
 * its name and a small mark of where it stands (能用, 没打开, 要登录…, the word on hover); 接入更多 AI (the registry); at the
 * foot 识别图片 (`vision`: 设置 opened for want of it, and told when it is saved), 按意思搜, 用量. At the right, the one
 * chosen: its name, where it stands and its switch (the AI panel offers it or not; pi always), then one list of what it
 * runs on (ServicesSettings.tsx AgentServices): its own account or setting first, the services added for it under it.
 * The columns go one above the other where the dialog is narrow.
 *
 * `card`: what is chosen as it opens (`data-settings-card`: opencode, deepseek, pi, claude, codex, a connected AI's id,
 * ai-vision, ai-search, ai-usage, catalog), its card pointed at by 设置 (another pointed at later: chosen too); `begin`:
 * what that card is for begun at once (OpenCode's download, DeepSeek's sign-in). Every AI's settings stay mounted, the
 * others hidden: a download or a sign-in going on is followed (and its AI taken up once done) whichever is shown. Keys go
 * to this machine's settings only; the page never gets them.
 */
export function ModelsSettings(props: ModelsProps) {
	const [selected, select] = useState(() => keyOf(props.card) || 'opencode');
	// The AI's part away as it opened, back since: every part of it read afresh, the same AI chosen.
	const [round, setRound] = useState(0);
	return <Models key={round} {...props} selected={selected} select={select} onAiBack={() => setRound((now) => now + 1)} />;
}

type ModelsProps = { host: ModelsHost | null; card?: string; begin?: string; vision?: { why: string; onSaved(settings: AiSettingsShown): void } };

function Models({ host, begin, vision, selected, select, onAiBack }: ModelsProps & { selected: string; select(key: string): void; onAiBack(): void }) {
	const [query, setQuery] = useState('');
	/**
	 * What is not an AI is read only once it is chosen (the registry from the network, the usage of every conversation),
	 * and kept then: what was typed in it stays while another is looked at.
	 */
	const [seen, setSeen] = useState<Set<string>>(() => new Set());

	const [agents, setAgents] = useState<AgentsShown | null>(null);
	const [agentsSaid, setAgentsSaid] = useState({ text: '', error: false });
	const [opencode, setOpenCode] = useState<OpenCodeShown | null>(null);
	const [deepseek, setDeepSeek] = useState<DeepSeekAccountShown | null>(null);
	const [services, setServices] = useState<AiServicesShown | null>(null);
	const [servicesFailed, setServicesFailed] = useState('');
	const [accounts, setAccounts] = useState<PanelAccounts | null>(null);
	const [claudeLine, setClaudeLine] = useState<Line>('');
	const [codexLine, setCodexLine] = useState<Line>('');
	const [accountSaid, sayOfAccount] = useState(quiet);

	const [away, setAway] = useState(false);
	const loadAgents = () => listAgents().then(setAgents, (error: unknown) => {
		setAgentsSaid({ text: errorText(error, t('读不到设置')), error: true });
		if (aiAway(error)) setAway(true);
	});
	useEffect(() => {
		if (!away) return;
		let asking = false;
		const timer = setInterval(() => {
			if (asking) return;
			asking = true;
			listAgents().then(onAiBack, () => (asking = false));
		}, 3000);
		return () => clearInterval(timer);
	}, [away]);

	/** The Claude and ChatGPT accounts, each in a few words (the row's name says which), with its login: 登录, or 换账号. */
	async function lookAtAccounts(): Promise<void> {
		setClaudeLine(t('正在看是否登录了…'));
		setCodexLine(t('正在看是否登录了…'));
		try {
			const found = await panelAccounts();
			const { claude: ofClaude, codex } = found;
			setAccounts(found);
			const plan = ofClaude.plan === 'max' ? 'Max' : ofClaude.plan === 'pro' ? 'Pro' : ofClaude.plan;
			setClaudeLine({ text: ofClaude.missing ? t('没有装好 Claude Code（npm install）') : ofClaude.loggedIn ? (plan ? t('已登录（{plan} 订阅）', { plan }) : t('已登录')) : t('还没有登录'), button: ofClaude.loggedIn ? t('换账号') : t('登录'), command: CLAUDE_LOGIN, missing: ofClaude.missing });
			setCodexLine({ text: codex.missing ? t('没有装好 Codex（npm install）') : codex.loggedIn ? (codex.how && codex.how !== 'ChatGPT' ? t('已登录（{how}）', { how: codex.how }) : t('已登录')) : t('还没有登录'), button: codex.loggedIn ? t('换账号') : t('登录'), command: CODEX_LOGIN, missing: codex.missing });
		} catch (error) {
			setClaudeLine(error instanceof Error ? error.message : t('看不了是否登录'));
			setCodexLine('');
		}
	}
	const login = (command: string) => {
		host?.runInTerminal(command);
		sayOfAccount({ text: t('在右边「终端」里按提示登录（会打开浏览器）；登好了回来点 ↻。'), tone: '' });
	};
	const look = () => void lookAtAccounts();

	// Opened: what is saved, the AIs on, whether the accounts are logged in; the AIs again on coming back to the window.
	useEffect(() => {
		void loadAgents();
		aiServices().then(setServices, (error: unknown) => setServicesFailed(errorText(error, t('读不到设置'))));
		void lookAtAccounts();
		const back = () => document.visibilityState === 'visible' && void loadAgents();
		window.addEventListener('focus', back);
		return () => window.removeEventListener('focus', back);
	}, []);
	// Another card pointed at while open (设置 asked again, its search): that one chosen.
	const pointed = usePointed();
	useEffect(() => {
		if (keyOf(pointed?.card)) select(keyOf(pointed?.card));
	}, [pointed]);
	useEffect(() => {
		if (FOOT.includes(selected) && !seen.has(selected)) setSeen(new Set([...seen, selected]));
	}, [selected]);

	const isOn = (agent: string) => agent === 'pi' || Boolean(agents?.agents.find((each) => each.id === agent)?.on);

	/** Turned on or off in the AI panel (pi is always there). */
	async function turn(agent: string, on: boolean): Promise<void> {
		if (!agents) return;
		const wanted = agents.agents.filter((each) => (each.id === agent ? on : each.on)).map((each) => each.id);
		if (on && !wanted.includes(agent)) wanted.push(agent);
		try {
			setAgents(await saveAgents(wanted));
			setAgentsSaid({ text: t('已保存；AI 面板下一次读 AI 列表时就是这样（重新打开 RetainNote 也行）。'), error: false });
		} catch (error) {
			setAgentsSaid({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	/** Where an AI stands, from what the server said of it (… while that is not known yet). Off says so first. */
	function standingOf(entry: Entry): Standing {
		return standingKnown(entry) ?? { word: t('正在看…'), tone: 'busy' };
	}
	function standingKnown(entry: Entry): Standing | null {
		const off: Standing = { word: t('没打开'), tone: 'off' };
		const downloading: Standing = { word: t('正在下载'), tone: 'busy' };
		const ok: Standing = { word: t('能用'), tone: 'ok' };
		const signIn: Standing = { word: t('要登录'), tone: 'todo' };
		const on = isOn(entry.agent);
		switch (entry.key) {
			case 'opencode':
				if (!opencode || !agents) return null;
				if (opencode.installing?.phase === 'downloading' || (on && opencode.scheduled && !opencode.installed)) return downloading;
				if (!on) return off;
				return opencode.installed ? ok : { word: opencode.downloadable ? t('要下载') : t('要安装'), tone: 'todo' };
			case 'deepseek': {
				if (!deepseek || !agents) return null;
				if (deepseek.installing?.phase === 'downloading') return downloading;
				if (!on) return off;
				if (!deepseek.nodeOk) return { word: t('要新的 Node.js'), tone: 'todo' };
				const signing = deepseek.signingIn && !['succeeded', 'cancelled', 'expired', 'failed'].includes(deepseek.signingIn.phase);
				if (signing) return { word: t('正在登录'), tone: 'busy' };
				return deepseek.signedIn ? ok : signIn;
			}
			case 'pi': {
				// Its own settings or a service there: it can answer either way.
				if (!services) return null;
				const last = services.last.pi.service;
				return last === services.own.pi.id || services.services.some((each) => each.id === last) ? ok : { word: t('服务已删掉'), tone: 'todo' };
			}
			case 'claude': {
				if (!agents || !services) return null;
				if (!on) return off;
				if (services.last.claude.service === services.own.claude.id) {
					if (!accounts) return null;
					return accounts.claude.missing ? { word: t('没装好'), tone: 'todo' } : accounts.claude.loggedIn ? ok : signIn;
				}
				return services.services.some((each) => each.id === services.last.claude.service) ? ok : { word: t('服务已删掉'), tone: 'todo' };
			}
			case 'codex':
				if (!agents || !services) return null;
				if (!on) return off;
				// On a service (tried before it was saved): it can answer, logged in or not.
				if (services.last.codex.service !== services.own.codex.id) return services.services.some((each) => each.id === services.last.codex.service) ? ok : { word: t('服务已删掉'), tone: 'todo' };
				if (!accounts) return null;
				return accounts.codex.missing ? { word: t('没装好'), tone: 'todo' } : accounts.codex.loggedIn ? ok : signIn;
			default:
				// One connected from the registry: on, it can be asked (its account is its own program's).
				if (!agents) return null;
				return on ? ok : off;
		}
	}

	const ours = builtIns();
	const ourOwn = (key: string) => ours.find((entry) => entry.key === key)!;
	const connected: Entry[] = (agents?.agents ?? [])
		.filter((agent) => !ours.some((entry) => entry.agent === agent.id))
		.map((agent) => ({ key: agent.id, agent: agent.id, name: agent.name, about: agent.description || t('从 ACP 目录接入。确认后首次使用时，会在本机下载并运行。'), switchable: true, ...(agent.repository ? { repository: agent.repository } : {}) }));
	const entries = [...ours, ...connected];
	const listed = fuzzyFilter(entries, query, { title: (entry) => entry.name, also: (entry) => `${entry.agent} ${entry.about}` });
	// One asked for that is not there (any more): the first instead.
	const here = !agents || [...entries.map((entry) => entry.key), ...FOOT].includes(selected) ? selected : 'opencode';
	const pane = (key: string) => cn('grid min-w-0 content-start gap-5', key !== here && 'hidden');

	const list = useRef<HTMLElement>(null);
	const details = useRef<HTMLDivElement>(null);
	/**
	 * Another chosen: what was said of a save before is about the one left. In a narrow dialog its settings are under the
	 * list, out of sight: scrolled to.
	 */
	const choose = (key: string) => {
		select(key);
		setAgentsSaid((said) => (said.error ? said : { text: '', error: false }));
		const below = list.current && details.current && details.current.getBoundingClientRect().top >= list.current.getBoundingClientRect().bottom;
		if (below) requestAnimationFrame(() => details.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
	};

	/** A row of the list, one line: its icon, its name, a small mark of where it stands (the word on hover, and read aloud). */
	const row = (key: string, icon: ReactNode, name: string, standing: Standing | null, agent?: string) => (
		<li key={key} data-agent={agent} data-config-row={key} className={cn('min-w-0 rounded-sm transition-colors hover:bg-(--retainnote-hover)', key === here && 'bg-accent hover:bg-accent')}>
			<button type="button" data-config-key={key} aria-current={key === here ? 'true' : undefined} aria-label={name} aria-describedby={standing ? `config-standing-${key}` : undefined} className="flex h-8 w-full min-w-0 items-center gap-2.5 px-2 text-left" onClick={() => choose(key)}>
				{icon}
				<strong className={cn('min-w-0 flex-1 truncate text-(length:--retainnote-fs-ui) font-medium text-foreground', standing?.tone === 'off' && 'font-normal text-muted-foreground')}>{name}</strong>
				{standing && (
					<span id={`config-standing-${key}`} className="flex flex-none items-center" data-standing={standing.tone} title={standing.word}>
						<StateIcon tone={standing.tone} />
						<span className="sr-only">{standing.word}</span>
					</span>
				)}
			</button>
		</li>
	);
	/** An account as the first row of what an AI runs on: logged in or not in a few words, 登录 or 换账号, ↻ to look again. */
	const accountRow = (line: Line, name: string, card: string, testId: string): OwnRow => ({
		name,
		card,
		testId,
		said: typeof line === 'string' ? line : line.text,
		actions:
			typeof line === 'string' ? undefined : (
				<>
					<Button type="button" size="xs" variant="outline" disabled={line.missing} onClick={() => login(line.command)}>
						{line.button}
					</Button>
					<Button type="button" size="icon-xs" variant="ghost" aria-label={t('重新看是否登录了')} title={t('重新看是否登录了')} onClick={look}>
						<RotateCw aria-hidden />
					</Button>
				</>
			),
		detail: accountSaid.text ? <Result said={accountSaid} /> : undefined,
	});
	/** In an AI's settings, what it runs on: its own setting first, then the services added for it, which one new conversations use. */
	const agentServices = (kind: ServiceKind, own: OwnRow) => <AgentServices kind={kind} shown={services} onShown={setServices} host={host} own={own} begin={begin === `agent-services-${kind}`} failed={servicesFailed} />;
	const footIcon = (Icon: typeof Plus) => (
		<span className="grid size-4 flex-none place-items-center text-muted-foreground">
			<Icon className="size-4" aria-hidden />
		</span>
	);
	/** An AI's head: its logo and name, where it stands, its switch (pi has none: it is always there). */
	const head = (entry: Entry) => (
		<PaneHead
			icon={<AgentLogo id={entry.agent} name={entry.name} />}
			name={entry.name}
			badge={entry.badge}
			about={entry.about}
			standing={standingOf(entry)}
			control={entry.switchable ? <Switch checked={isOn(entry.agent)} disabled={!agents} aria-label={t('在 AI 面板里用 {name}', { name: entry.name })} onCheckedChange={(on) => void turn(entry.agent, on)} /> : undefined}
		/>
	);

	return (
		<div className="@container" id="config-center">
			<div className="grid gap-5 @xl:grid-cols-[184px_minmax(0,1fr)]">
				<aside ref={list} className="grid min-w-0 content-start gap-2 self-start @xl:sticky @xl:top-0" aria-label={t('AI 列表')}>
					{entries.length > 6 && (
						<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
							<Search aria-hidden className="size-3.5 flex-none" />
							<input className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" aria-label={t('搜索 AI')} placeholder={t('搜索 AI')} value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} />
						</label>
					)}
					<ul id="agents-list" className="grid gap-0.5">
						{listed.map((entry) => row(entry.key, <AgentLogo id={entry.agent} name={entry.name} />, entry.name, standingOf(entry), entry.agent))}
					</ul>
					{!listed.length && <p className="px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
					<ul id="config-more-agents" className="grid gap-0.5">
						{row(CATALOG, footIcon(Plus), t('接入更多 AI'), null)}
					</ul>
					<ul id="config-foot" className="grid gap-0.5 border-t border-border pt-2">
						{row(VISION, footIcon(ScanText), t('识别图片'), null)}
						{row(SEMANTIC, footIcon(ScanSearch), t('按意思搜'), null)}
						{row(USAGE, footIcon(ChartColumnBig), t('用量'), null)}
					</ul>
				</aside>

				<div ref={details} className="grid min-w-0 content-start gap-4">
					{agentsSaid.text && <Status id="agents-status" {...agentsSaid} />}

					<section className={pane('opencode')} data-config-pane="opencode" aria-label="OpenCode">
						{head(ourOwn('opencode'))}
						{agentServices('opencode', {
							detail: (
								<OpenCodeSettings
									enabled={isOn('opencode')}
									connected={(agent, name, said) => {
										host?.connected(agent, name, said);
										void loadAgents();
									}}
									begin={begin === 'opencode'}
									onShown={setOpenCode}
								/>
							),
						})}
					</section>

					<section className={pane('deepseek')} data-config-pane="deepseek" aria-label="DeepSeek">
						{head(ourOwn('deepseek'))}
						<div className="ai-sheet is-in-settings">
							<DeepSeekAccountSettings
								connected={(agent, name) => {
									host?.connected(agent, name);
									void loadAgents();
								}}
								begin={begin === 'deepseek'}
								onShown={setDeepSeek}
							/>
						</div>
					</section>

					<section className={pane('pi')} data-config-pane="pi" aria-label="pi">
						{head(ourOwn('pi'))}
						{agentServices('pi', { card: 'pi', testId: 'models-pi', said: t('这台电脑上 pi 自己的配置') })}
					</section>

					<section className={pane('claude')} data-config-pane="claude" aria-label="Claude Code">
						{head(ourOwn('claude'))}
						{agentServices('claude', accountRow(claudeLine, t('Claude 账号'), 'claude', 'models-claude'))}
					</section>

					<section className={pane('codex')} data-config-pane="codex" aria-label="Codex">
						{head(ourOwn('codex'))}
						{agentServices('codex', accountRow(codexLine, t('ChatGPT 账号'), 'codex', 'models-codex'))}
					</section>

					{connected.map((entry) => (
						<section key={entry.key} className={pane(entry.key)} data-config-pane={entry.key} aria-label={entry.name}>
							{head(entry)}
							<AgentPanelCard data-settings-card={entry.key} title={t('从 ACP 官方目录接入')}>
								<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('它的账号和模型在它自己的程序里设。第一次用它时，会在这台电脑上下载并运行它。')}</p>
								{entry.repository && (
									<a className="text-(length:--retainnote-fs-caption) text-muted-foreground underline underline-offset-2 hover:text-foreground" href={entry.repository} target="_blank" rel="noopener noreferrer">
										{entry.repository}
									</a>
								)}
							</AgentPanelCard>
						</section>
					))}

					<section className={pane(CATALOG)} data-config-pane={CATALOG} aria-label={t('接入更多 AI')}>
						<PaneHead icon={<Plus className="size-4" aria-hidden />} name={t('接入更多 AI')} about={t('从 ACP 官方目录接入别的编程 AI。点「接入」并确认后，第一次用它时会在这台电脑上下载并运行它；接入后它在左边的列表里。')} />
						{seen.has(CATALOG) && agents && <AgentCatalog connected={new Set(agents.agents.map((agent) => agent.id))} onConnected={() => void loadAgents()} />}
					</section>

					<section className={pane(VISION)} data-config-pane={VISION} aria-label={t('识别图片')}>
						<PaneHead icon={<ScanText className="size-4" aria-hidden />} name={t('识别图片')} about={t('密钥仅存本机。')} />
						{seen.has(VISION) && (
							<section id="settings-ai-vision" data-settings-card={VISION} className="rounded-lg">
								<AiSettings why={vision?.why ?? ''} onSaved={(settings) => vision?.onSaved(settings)} />
							</section>
						)}
					</section>

					<section className={pane(SEMANTIC)} data-config-pane={SEMANTIC} aria-label={t('按意思搜')}>
						<PaneHead icon={<ScanSearch className="size-4" aria-hidden />} name={t('按意思搜')} about={t('向量服务处理笔记、资料库和对话。索引与密钥保存在本机，默认不搜索对话。')} />
						{seen.has(SEMANTIC) && (
							<section id="settings-ai-search" data-settings-card={SEMANTIC} className="rounded-lg">
								<SemanticSettings />
							</section>
						)}
					</section>

					<section className={pane(USAGE)} data-config-pane={USAGE} aria-label={t('用量')}>
						<PaneHead icon={<ChartColumnBig className="size-4" aria-hidden />} name={t('用量')} about={`${t('仅统计 AI 上报的用量，支持导出。')} ${USAGE_COUNTED()}`} />
						{seen.has(USAGE) && (
							<section id="settings-ai-usage" data-settings-card={USAGE} className="rounded-lg">
								<UsageSettings />
							</section>
						)}
					</section>
				</div>
			</div>
		</div>
	);
}
