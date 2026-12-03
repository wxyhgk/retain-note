import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChartColumnBig, Coins, EyeOff, Plus, RotateCcw, ScanSearch, ScanText, Search, SlidersHorizontal, Star, UserRound } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { Switch } from '@retainnote/ui/switch';
import type { AiSettingsShown } from '../../api/client';
import { checkPanelModels, codexServices, listAgents, panelAccounts, panelModels, piModels, saveAgents, saveGoOnAfterRestart, savePanelDefault, savePanelModels, type AgentsShown, type CodexServicesShown, type DeepSeekAccountShown, type OpenCodeShown, type PanelAccounts, type PanelModelsShown } from '../../api/client';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { AgentCatalog } from './AgentCatalog';
import { AiSettings } from './AiSettings';
import { CheapModelLine } from './CheapModelSettings';
import { CodexServicesSettings } from './CodexSettings';
import { AgentPanelCard } from './agent-panel-layout';
import { DeepSeekAccountSettings } from './DeepSeekAccountSettings';
import { errorText, Status } from './Frame';
import { OpenCodeSettings } from './OpenCodeSettings';
import { PiSettings, type PiShown } from './PiSettings';
import { SemanticSettings } from './SemanticSettings';
import { Fold, Hint, StateIcon, usePointed } from './settings-parts';
import { USAGE_COUNTED, UsageSettings } from './UsageSettings';
import { Account, CLAUDE_LOGIN, CODEX_LOGIN, Field, KeyLink, Result, failure, quiet, type Line, type Said } from './models-parts';

/** What 设置 › AI asks of the AI panel (ai/panel/panel-state.ts makes it, wiring/ai-chat.ts gives it, ask.ts keeps it). */
export type ModelsHost = {
	/** Runs a command in the 终端 tab (an account's login, which asks in the browser and the terminal). */
	runInTerminal(command: string): void;
	/** A service was saved for `agent` (claude, pi, codex): a conversation begun with it from now on uses it. */
	saved(agent: string, name: string): void;
	/** Signed in to an account (DeepSeek), or one ready to use (OpenCode): its AI is now among the panel's, and the panel goes on with it; `said` in the toast (else 「已登录…」). */
	connected(agent: string, name: string, said?: string): void;
};

/** An AI as the page lists it: `key` is what it is chosen by (and its `data-settings-card`), `agent` its id among the AIs. */
type Entry = { key: string; agent: string; name: string; about: string; badge?: string; switchable: boolean; repository?: string };

/** Where an AI stands, in a word anyone follows: ok (it can answer), todo (something to do first), busy, off. */
type Standing = { word: string; tone: 'ok' | 'todo' | 'busy' | 'off' };

/**
 * Not AIs, at the foot of the list: what is the same for all of them (通用), the AI settings that are not the panel's
 * (识别图片, 按意思搜, 用量: each its old part's name, `#settings-<it>` as it was), the registry's AIs to connect.
 */
const CATALOG = 'catalog';
const GENERAL = 'general';
const VISION = 'ai-vision';
const SEMANTIC = 'ai-search';
const USAGE = 'ai-usage';
const FOOT = [GENERAL, VISION, SEMANTIC, USAGE, CATALOG];

/** RetainNote's own AIs, the easiest first: free with no login, an account in the browser, a key, a subscription's accounts. */
function builtIns(): Entry[] {
	return [
		{ key: 'opencode', agent: 'opencode', name: 'OpenCode', about: t('免费模型：不用登录，不用填 key。RetainNote 自带，第一次用时下载。'), switchable: true },
		{ key: 'deepseek', agent: 'deepseek-harness', name: 'DeepSeek', badge: t('推荐'), about: t('用你的 DeepSeek 账号登录就能用：不用填 API key，按用量从账号余额里扣钱，价格便宜。'), switchable: true },
		{ key: 'pi', agent: 'pi', name: 'pi', about: t('RetainNote 自带的 AI，AI 面板默认用它：选一家模型，填上那家的 API key 就能用。'), switchable: false },
		{ key: 'claude', agent: 'claude', name: 'Claude Code', about: t('用 Claude 账号，或者说 Anthropic 接口的服务（填 key）。'), switchable: true },
		{ key: 'codex', agent: 'codex', name: 'Codex', about: t('用 ChatGPT 账号登录，或者接支持 OpenAI Responses 接口的服务（填 key），可以加好几家。'), switchable: true },
	];
}

/**
 * The card asked for (`openSettings('ai', card)`, or found by 设置's search) as what it chooses in the list: an AI's id is
 * taken for its card too; 新对话默认用 and 重启后接着做 are 通用's.
 */
const keyOf = (card: string | undefined) => (card === 'deepseek-harness' ? 'deepseek' : card === 'agents-default' || card === 'agents-go-on' || card === 'agents-cheap-model' ? GENERAL : card || '');

/** A standing as a small icon: green when it can answer, amber when something is to be done first, turning while busy. */
function Dot({ tone }: { tone: Standing['tone'] }) {
	return <StateIcon tone={tone} />;
}

/** The head of what is shown at the right: its logo, its name, what it is, where it stands. */
function PaneHead({ icon, name, badge, about, standing }: { icon: ReactNode; name: string; badge?: string; about: ReactNode; standing?: Standing | null }) {
	return (
		<header className="flex items-center gap-3">
			<span className="grid size-9 flex-none place-items-center rounded-md border border-border bg-background text-muted-foreground">{icon}</span>
			<h3 className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-(length:--retainnote-fs-title) font-semibold text-accent-foreground">
				{name}
				{badge && <span className="rounded-full bg-foreground px-1.5 text-(length:--retainnote-fs-caption) font-medium leading-[18px] text-background">{badge}</span>}
				<Hint text={about} />
			</h3>
			{standing && (
				<span className={cn('flex flex-none items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-(length:--retainnote-fs-caption) text-muted-foreground', standing.tone === 'ok' && 'text-foreground')} data-standing={standing.tone}>
					<Dot tone={standing.tone} />
					{standing.word}
				</span>
			)}
		</header>
	);
}

/** The other AI of a subscription, one click away (Claude Code's and Codex's accounts: 用 ChatGPT 或 Claude 账号). */
function SeeAlso({ said, label, onGo }: { said: string; label: string; onGo(): void }) {
	return (
		<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">
			{said}{' '}
			<button type="button" className="text-foreground underline underline-offset-2 hover:no-underline" onClick={onGo}>
				{label}
			</button>
		</p>
	);
}

/**
 * Claude Code: the Claude account (with its login), or a service that speaks Anthropic's API (Anthropic with a key,
 * DeepSeek, Kimi, 智谱, 通义千问, MiniMax, another address), its key and models, tried with a word and saved. `shown`,
 * `onShown`: what is saved, kept by the page (its list says from it whether Claude Code can answer).
 */
function ClaudeCodeSettings({ shown, onShown, line, accountSaid, readFailed, onLogin, onLook, host }: { shown: PanelModelsShown | null; onShown(next: PanelModelsShown): void; line: Line; accountSaid: Said; readFailed: string; onLogin(command: string): void; onLook(): void; host: ModelsHost | null }) {
	const [provider, setProvider] = useState('');
	const [fields, setFields] = useState({ baseUrl: '', apiKey: '', main: '', fast: '' });
	const [said, say] = useState(quiet);
	const [checking, setChecking] = useState(false);
	const current = shown?.providers.find((entry) => entry.id === provider);
	const isAccount = current?.id === 'claude-account';

	/** The fields of the service chosen in the list: as saved (the key never), the preset's suggestions as placeholders. */
	function choose(id: string, from = shown): void {
		setProvider(id);
		const entry = from?.providers.find((candidate) => candidate.id === id);
		if (entry && entry.id !== 'claude-account') setFields({ baseUrl: entry.baseUrl, apiKey: '', main: entry.main, fast: entry.fast === entry.main ? '' : entry.fast });
		say(quiet);
	}
	useEffect(() => {
		if (shown && !provider) choose(shown.chosen, shown);
	}, [shown]);
	useEffect(() => {
		if (readFailed) say({ text: readFailed, tone: 'error' });
	}, [readFailed]);

	/** Saves the service chosen, with what was typed (a key left empty is kept). */
	async function store(): Promise<boolean> {
		if (!current) return false;
		try {
			const saved = await savePanelModels({
				provider: current.id,
				...(isAccount ? {} : { baseUrl: fields.baseUrl, main: fields.main, fast: fields.fast }),
				...(fields.apiKey.trim() ? { apiKey: fields.apiKey.trim() } : {}),
			});
			onShown(saved);
			choose(current.id, saved);
			return true;
		} catch (error) {
			say(failure(error, t('没能保存')));
			return false;
		}
	}

	const field = (key: keyof typeof fields) => ({ value: fields[key], onChange: (event: { target: { value: string } }) => setFields({ ...fields, [key]: event.target.value }), spellCheck: false });

	return (
		<AgentPanelCard data-testid="models-claude" data-settings-card="claude" title={t('模型从哪家来')}>
			<div className="ai-sheet is-in-settings">
				<select className="ai-sheet-provider" aria-label={t('模型来源')} value={provider} onChange={(event) => choose(event.target.value)}>
					{shown?.providers.map((entry) => (
						<option key={entry.id} value={entry.id}>
							{entry.name}
						</option>
					))}
				</select>
				<Account line={line} hidden={!isAccount} onLogin={onLogin} onLook={onLook} />
				<div className="ai-sheet-keyed" hidden={isAccount}>
					<Field label={t('接口地址')}>
						<input type="url" placeholder={current?.suggested.baseUrl || 'https://…/anthropic'} {...field('baseUrl')} />
					</Field>
					<Field label="API key" hint={<KeyLink url={current?.keyUrl} />}>
						<input type="password" autoComplete="off" placeholder={current?.hasKey ? t('已保存（不改就留空）') : t('粘贴 API key')} {...field('apiKey')} />
					</Field>
					<Field label={t('主模型')}>
						<input placeholder={current?.suggested.main || (current?.id === 'anthropic' ? t('留空：用 Claude 自己的模型列表') : t('模型名'))} {...field('main')} />
					</Field>
					<Field label={t('快速模型（小事和子任务）')}>
						<input placeholder={t('留空：和主模型一样')} {...field('fast')} />
					</Field>
				</div>
				<div className="ai-sheet-actions">
					<button title={t('模型名各家常改，以它们官网为准；填好点「检查」，用一句话试一下。')}
						type="button"
						hidden={isAccount}
						disabled={checking}
						onClick={async () => {
							if (!(await store())) return;
							say({ text: t('正在问一句…'), tone: '' });
							setChecking(true);
							try {
								const answer = await checkPanelModels();
								say({ text: t('能用：{model} 回答了「{answer}」', { model: answer.model, answer: answer.answered.slice(0, 40) }), tone: 'ok' });
							} catch (error) {
								say(failure(error, t('不能用')));
							} finally {
								setChecking(false);
							}
						}}
					>
						{t('检查')}
					</button>
					<button
						type="button"
						className="is-primary"
						onClick={async () => {
							if (!(await store())) return;
							say({ text: t('已保存；新开的对话会用它。'), tone: 'ok' });
							host?.saved('claude', current?.name ?? '');
						}}
					>
						{t('保存')}
					</button>
				</div>
				<Result said={said.text || !isAccount ? said : accountSaid} />
			</div>
		</AgentPanelCard>
	);
}

/**
 * 设置 › AI (the AI panel's 设置 › AI opens it): the AIs set up in one place, in two columns (the idea of Vibex's
 * 配置中心: the AIs listed at the left, each with its logo, where it stands and its switch, the one chosen set up at the
 * right; drawn here anew). At the left, RetainNote's AIs (OpenCode, DeepSeek, pi, Claude Code, Codex) and those connected
 * from the ACP registry, each with a word for where it stands (能用, 要下载, 要登录, 要填 key, 没打开) and whether the AI
 * panel offers it (pi always); at the foot, 通用 (新对话默认用; 重启后接着做 under 更多), 识别图片 (`vision`: 设置 opened
 * for want of it, and told when it is saved), 按意思搜, 用量, and 接入更多 AI (the registry). The columns go one above the
 * other where the dialog is narrow.
 *
 * `card`: what is chosen as it opens (`data-settings-card`: opencode, deepseek, pi, claude, codex, a connected AI's id,
 * general, ai-vision, ai-search, ai-usage, catalog), its card pointed at by 设置 (another pointed at later: chosen too); `begin`: what that card is for begun at once (OpenCode's download,
 * DeepSeek's sign-in). Every AI's settings stay mounted, the others hidden: a download or a sign-in going on is followed
 * (and its AI taken up once done) whichever is shown. Keys go to this machine's settings only; the page never gets them.
 */
export function ModelsSettings({ host, card, begin, vision, onCheap }: { host: ModelsHost | null; card?: string; begin?: string; vision?: { why: string; onSaved(settings: AiSettingsShown): void }; onCheap?(): void }) {
	const [selected, select] = useState(() => keyOf(card) || 'opencode');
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
	const [pi, setPi] = useState<PiShown | null>(null);
	const [piFailed, setPiFailed] = useState('');
	const [claude, setClaude] = useState<PanelModelsShown | null>(null);
	const [claudeFailed, setClaudeFailed] = useState('');
	const [codex, setCodex] = useState<CodexServicesShown | null>(null);
	const [codexFailed, setCodexFailed] = useState('');
	const [accounts, setAccounts] = useState<PanelAccounts | null>(null);
	const [claudeLine, setClaudeLine] = useState<Line>('');
	const [codexLine, setCodexLine] = useState<Line>('');
	const [accountSaid, sayOfAccount] = useState(quiet);

	const loadAgents = () => listAgents().then(setAgents, (error: unknown) => setAgentsSaid({ text: errorText(error, t('读不到设置')), error: true }));

	async function lookAtAccounts(): Promise<void> {
		setClaudeLine(t('正在看是否登录了…'));
		setCodexLine(t('正在看是否登录了…'));
		try {
			const found = await panelAccounts();
			const { claude: ofClaude, codex } = found;
			setAccounts(found);
			const plan = ofClaude.plan === 'max' ? 'Max' : ofClaude.plan === 'pro' ? 'Pro' : ofClaude.plan;
			setClaudeLine({ text: ofClaude.missing ? t('没有装好 Claude Code（npm install）') : ofClaude.loggedIn ? (plan ? t('已登录（{plan} 订阅）', { plan }) : t('已登录')) : t('还没有登录'), button: ofClaude.loggedIn ? t('换个账号登录') : t('登录 Claude 账号'), command: CLAUDE_LOGIN, missing: ofClaude.missing });
			setCodexLine({ text: codex.missing ? t('没有装好 Codex（npm install）') : codex.loggedIn ? t('已登录（{how}）', { how: codex.how || 'ChatGPT' }) : t('还没有登录'), button: codex.loggedIn ? t('换个账号登录') : t('登录 ChatGPT 账号'), command: CODEX_LOGIN, missing: codex.missing });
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
		panelModels().then(setClaude, (error: unknown) => setClaudeFailed(errorText(error, t('读不到设置'))));
		piModels().then(setPi, (error: unknown) => setPiFailed(errorText(error, t('读不到设置'))));
		codexServices().then(setCodex, (error: unknown) => setCodexFailed(errorText(error, t('读不到设置'))));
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

	/** 通用 › 新对话默认用: saved, and the panel on it now (a conversation begun afresh with it). */
	async function chooseDefault(agent: string): Promise<void> {
		try {
			setAgents(await savePanelDefault(agent));
			const name = agent === 'pi' ? 'pi' : (agents?.agents.find((entry) => entry.id === agent)?.name ?? agent);
			setAgentsSaid({ text: t('已保存：新对话默认用 {name}。', { name }), error: false });
			host?.connected(agent, name, t('新对话默认用 {name}，AI 面板现在用它', { name }));
		} catch (error) {
			setAgentsSaid({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	async function goOn(on: boolean): Promise<void> {
		try {
			setAgents(await saveGoOnAfterRestart(on));
			setAgentsSaid({ text: t('已保存。'), error: false });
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
		const on = isOn(entry.agent);
		switch (entry.key) {
			case 'opencode':
				if (!opencode || !agents) return null;
				if (opencode.installing?.phase === 'downloading') return downloading;
				if (!on) return off;
				return opencode.installed ? ok : { word: opencode.downloadable ? t('要下载') : t('要安装'), tone: 'todo' };
			case 'deepseek': {
				if (!deepseek || !agents) return null;
				if (deepseek.installing?.phase === 'downloading') return downloading;
				if (!on) return off;
				if (!deepseek.nodeOk) return { word: t('要新的 Node.js'), tone: 'todo' };
				const signing = deepseek.signingIn && !['succeeded', 'cancelled', 'expired', 'failed'].includes(deepseek.signingIn.phase);
				if (signing) return { word: t('正在登录'), tone: 'busy' };
				return deepseek.signedIn ? ok : { word: t('要登录'), tone: 'todo' };
			}
			case 'pi': {
				const chosen = pi?.providers.find((each) => each.id === pi.chosen);
				if (!chosen) return null;
				if (!chosen.env) return { word: t('用本机设置'), tone: 'ok' };
				return chosen.hasKey ? ok : { word: t('要填 key'), tone: 'todo' };
			}
			case 'claude': {
				if (!agents || !claude) return null;
				if (!on) return off;
				if (claude.chosen === 'claude-account') {
					if (!accounts) return null;
					return accounts.claude.missing ? { word: t('没装好'), tone: 'todo' } : accounts.claude.loggedIn ? ok : { word: t('要登录'), tone: 'todo' };
				}
				return claude.providers.find((each) => each.id === claude.chosen)?.hasKey ? ok : { word: t('要填 key'), tone: 'todo' };
			}
			case 'codex':
				if (!agents) return null;
				if (!on) return off;
				// On a service of its own (tried before it was saved): it can answer, logged in or not.
				if (codex && codex.last !== codex.own.id) return ok;
				if (!accounts) return null;
				return accounts.codex.missing ? { word: t('没装好'), tone: 'todo' } : accounts.codex.loggedIn ? ok : { word: t('要登录'), tone: 'todo' };
			default:
				if (!agents) return null;
				return on ? { word: t('已打开'), tone: 'ok' } : off;
		}
	}

	const ours = builtIns();
	const ourOwn = (key: string) => ours.find((entry) => entry.key === key)!;
	const connected: Entry[] = (agents?.agents ?? [])
		.filter((agent) => !ours.some((entry) => entry.agent === agent.id))
		.map((agent) => ({ key: agent.id, agent: agent.id, name: agent.name, about: agent.description || t('从 ACP 官方目录接入的 AI。'), switchable: true, ...(agent.repository ? { repository: agent.repository } : {}) }));
	const entries = [...ours, ...connected];
	const listed = fuzzyFilter(entries, query, { title: (entry) => entry.name, also: (entry) => `${entry.agent} ${entry.about}` });
	// One asked for that is not there (any more): the first instead.
	const here = !agents || [...entries.map((entry) => entry.key), ...FOOT].includes(selected) ? selected : 'opencode';
	const pane = (key: string) => cn('grid min-w-0 content-start gap-4', key !== here && 'hidden');

	/**
	 * Not on yet: said above its settings, with a way to turn it on there. Not for OpenCode and DeepSeek: what their
	 * settings do (downloaded and used, signed in) turns them on, and a second button for it said the same thing twice.
	 */
	const offNotice = (entry: Entry) =>
		entry.switchable &&
		agents &&
		entry.agent !== 'opencode' &&
		entry.agent !== 'deepseek-harness' &&
		!isOn(entry.agent) && (
			<div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
				<EyeOff aria-hidden className="size-(--retainnote-icon-sm) flex-none" />
				<span className="min-w-0 flex-1" title={t('打开后，选 AI 的地方就有它。')}>
					{t('AI 面板里还没有 {name}', { name: entry.name })}
				</span>
				<button type="button" className="rounded-md border border-input px-2.5 py-1 text-(length:--retainnote-fs-caption) text-foreground hover:bg-(--retainnote-hover)" onClick={() => void turn(entry.agent, true)}>
					{t('打开')}
				</button>
			</div>
		);

	/** A row of the list: what it is (a button choosing it), and a switch beside it for an AI that has one. */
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

	const row = (key: string, icon: ReactNode, name: string, standing: Standing | null, trailing?: ReactNode, agent?: string) => (
		<li key={key} data-agent={agent} className={cn('flex min-w-0 items-center gap-1 rounded-sm pr-2 transition-colors hover:bg-(--retainnote-hover)', key === here && 'bg-accent hover:bg-accent')}>
			<button type="button" data-config-key={key} aria-current={key === here ? 'true' : undefined} aria-label={name} aria-describedby={standing ? `config-standing-${key}` : undefined} className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left" onClick={() => choose(key)}>
				{icon}
				<span className="grid min-w-0 gap-0.5">
					<strong className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{name}</strong>
					{standing && (
						<span id={`config-standing-${key}`} className="flex items-center gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground" data-standing={standing.tone}>
							<Dot tone={standing.tone} />
							<span className="truncate">{standing.word}</span>
						</span>
					)}
				</span>
			</button>
			{trailing}
		</li>
	);
	const footIcon = (Icon: typeof Plus) => (
		<span className="grid size-4 flex-none place-items-center text-muted-foreground">
			<Icon className="size-4" aria-hidden />
		</span>
	);

	return (
		<div className="@container" id="config-center">
			<div className="grid gap-5 @xl:grid-cols-[208px_minmax(0,1fr)]">
				<aside ref={list} className="grid min-w-0 content-start gap-2 self-start @xl:sticky @xl:top-0" aria-label={t('AI 列表')}>
					{entries.length > 6 && (
						<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
							<Search aria-hidden className="size-3.5 flex-none" />
							<input className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" aria-label={t('搜索 AI')} placeholder={t('搜索 AI')} value={query} onChange={(event) => setQuery(event.target.value)} spellCheck={false} />
						</label>
					)}
					<ul id="agents-list" className="grid gap-0.5">
						{listed.map((entry) =>
							row(
								entry.key,
								<AgentLogo id={entry.agent} name={entry.name} />,
								entry.name,
								standingOf(entry),
								entry.switchable ? <Switch checked={isOn(entry.agent)} disabled={!agents} aria-label={t('在 AI 面板里用 {name}', { name: entry.name })} onCheckedChange={(on) => void turn(entry.agent, on)} /> : undefined,
								entry.agent,
							),
						)}
					</ul>
					{!listed.length && <p className="px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有找到「{query}」', { query: query.trim() })}</p>}
					<ul id="config-foot" className="grid gap-0.5 border-t border-border pt-2">
						{row(GENERAL, footIcon(SlidersHorizontal), t('通用'), null)}
						{row(VISION, footIcon(ScanText), t('识别图片'), null)}
						{row(SEMANTIC, footIcon(ScanSearch), t('按意思搜'), null)}
						{row(USAGE, footIcon(ChartColumnBig), t('用量'), null)}
						{row(CATALOG, footIcon(Plus), t('接入更多 AI'), null)}
					</ul>
				</aside>

				<div ref={details} className="grid min-w-0 content-start gap-4">
					{agentsSaid.text && <Status id="agents-status" {...agentsSaid} />}

					<section className={pane('opencode')} data-config-pane="opencode" aria-label="OpenCode">
						<PaneHead icon={<AgentLogo id="opencode" name="OpenCode" />} name="OpenCode" about={ourOwn('opencode').about} standing={standingOf(ourOwn('opencode'))} />
						{offNotice(ourOwn('opencode'))}
						<div className="ai-sheet is-in-settings">
							<OpenCodeSettings
								connected={(agent, name, said) => {
									host?.connected(agent, name, said);
									void loadAgents();
								}}
								begin={begin === 'opencode'}
								onShown={setOpenCode}
							/>
						</div>
					</section>

					<section className={pane('deepseek')} data-config-pane="deepseek" aria-label="DeepSeek">
						<PaneHead icon={<AgentLogo id="deepseek-harness" name="DeepSeek" />} name="DeepSeek" badge={ourOwn('deepseek').badge} about={ourOwn('deepseek').about} standing={standingOf(ourOwn('deepseek'))} />
						{offNotice(ourOwn('deepseek'))}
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
						<PaneHead icon={<AgentLogo id="pi" name="pi" />} name="pi" about={ourOwn('pi').about} standing={standingOf(ourOwn('pi'))} />
						{piFailed && <Result said={{ text: piFailed, tone: 'error' }} />}
						<PiSettings shown={pi} onShown={setPi} host={host} />
					</section>

					<section className={pane('claude')} data-config-pane="claude" aria-label="Claude Code">
						<PaneHead icon={<AgentLogo id="claude" name="Claude Code" />} name="Claude Code" about={ourOwn('claude').about} standing={standingOf(ourOwn('claude'))} />
						{offNotice(ourOwn('claude'))}
						<ClaudeCodeSettings shown={claude} onShown={setClaude} line={claudeLine} accountSaid={accountSaid} readFailed={claudeFailed} onLogin={login} onLook={look} host={host} />
						<SeeAlso said={t('用 ChatGPT 的订阅？')} label={t('去 Codex 登录')} onGo={() => choose('codex')} />
					</section>

					<section className={pane('codex')} data-config-pane="codex" aria-label="Codex">
						<PaneHead icon={<AgentLogo id="codex" name="Codex" />} name="Codex" about={ourOwn('codex').about} standing={standingOf(ourOwn('codex'))} />
						{offNotice(ourOwn('codex'))}
						<AgentPanelCard data-testid="models-codex" data-settings-card="codex" icon={UserRound} title={t('ChatGPT 账号')}>
							<div className="ai-sheet is-in-settings">
								<Account line={codexLine} onLogin={login} onLook={look} />
								<Result said={accountSaid} />
							</div>
						</AgentPanelCard>
						<CodexServicesSettings shown={codex} onShown={setCodex} readFailed={codexFailed} host={host} />
						<SeeAlso said={t('用 Claude 的订阅？')} label={t('去 Claude Code 登录')} onGo={() => choose('claude')} />
					</section>

					{connected.map((entry) => (
						<section key={entry.key} className={pane(entry.key)} data-config-pane={entry.key} aria-label={entry.name}>
							<PaneHead icon={<AgentLogo id={entry.agent} name={entry.name} />} name={entry.name} about={entry.about} standing={standingOf(entry)} />
							{offNotice(entry)}
							<AgentPanelCard data-settings-card={entry.key} title={t('从 ACP 官方目录接入')} description={t('它的账号和模型在它自己的程序里设。第一次用它时，会在这台电脑上下载并运行它。')}>
								{entry.repository && (
									<a className="text-(length:--retainnote-fs-caption) text-muted-foreground underline underline-offset-2 hover:text-foreground" href={entry.repository} target="_blank" rel="noopener noreferrer">
										{entry.repository}
									</a>
								)}
							</AgentPanelCard>
						</section>
					))}

					<section className={pane(CATALOG)} data-config-pane={CATALOG} aria-label={t('接入更多 AI')}>
						<PaneHead icon={<Plus className="size-4" aria-hidden />} name={t('接入更多 AI')} about={t('从 ACP 官方目录接入别的编程 AI。点「接入」并确认后，第一次用它时会在这台电脑上下载并运行它；接入后它在左边的列表里，在那里打开或关掉。')} />
						{seen.has(CATALOG) && agents && <AgentCatalog connected={new Set(agents.agents.map((agent) => agent.id))} onConnected={() => void loadAgents()} />}
					</section>

					<section className={pane(GENERAL)} data-config-pane={GENERAL} aria-label={t('通用')}>
						<PaneHead icon={<SlidersHorizontal className="size-4" aria-hidden />} name={t('通用')} about={t('所有 AI 都一样的设置。')} />
						{agents && (
							<AgentPanelCard
								id="agents-default"
								data-settings-card="agents-default"
								icon={Star}
								title={t('新对话默认用')}
								description={t('点「新对话」、第一次打开 AI 面板时用哪个 AI。没选过时：OpenCode 打开着就用它（免费、不用登录），不然用 pi。')}
								control={
									<NativeSelect size="sm" className="w-36" aria-label={t('新对话默认用')} value={agents.panelDefault ?? 'pi'} onChange={(event) => void chooseDefault(event.target.value)}>
										<NativeSelectOption value="pi">pi</NativeSelectOption>
										{agents.agents.filter((entry) => entry.on).map((entry) => (
											<NativeSelectOption key={entry.id} value={entry.id}>
												{entry.name}
											</NativeSelectOption>
										))}
									</NativeSelect>
								}
							/>
						)}
						{onCheap && seen.has(GENERAL) && (
							<AgentPanelCard
								id="agents-cheap-model"
								data-settings-card="agents-cheap-model"
								icon={Coins}
								title={t('便宜的模型')}
								description={t('RetainNote 自己的后台小活（记忆、对话整理、要点、简报、论文推荐）问的模型。在「自动帮你做」里选：自动、指定服务和模型，或者 AI 面板里的一个 AI。')}
								control={<CheapModelLine onGo={onCheap} />}
							/>
						)}
						{agents && (
							<Fold id="agents-more" label={t('更多')} cards={['agents-go-on']}>
								<AgentPanelCard
									id="agents-go-on"
									data-settings-card="agents-go-on"
									icon={RotateCcw}
									title={t('重启后接着做')}
									description={t('RetainNote 重启时 AI 正做到一半：重新打开后让它接着做。会叮嘱它先确认做过的步骤（写文件、提交计算），不要重复做。')}
									control={<Switch checked={agents.goOnAfterRestart !== false} aria-label={t('重启后接着做')} onCheckedChange={(on) => void goOn(on)} />}
								/>
							</Fold>
						)}
					</section>

					<section className={pane(VISION)} data-config-pane={VISION} aria-label={t('识别图片')}>
						<PaneHead icon={<ScanText className="size-4" aria-hidden />} name={t('识别图片')} about={t('识别图片时用的大模型。key 只存在这台电脑上。')} />
						{seen.has(VISION) && (
							<section id="settings-ai-vision" data-settings-card={VISION} className="rounded-lg">
								<AiSettings why={vision?.why ?? ''} onSaved={(settings) => vision?.onSaved(settings)} />
							</section>
						)}
					</section>

					<section className={pane(SEMANTIC)} data-config-pane={SEMANTIC} aria-label={t('按意思搜')}>
						<PaneHead icon={<ScanSearch className="size-4" aria-hidden />} name={t('按意思搜')} about={t('用向量模型（OpenAI 兼容的 /embeddings，比如本机 Ollama 的 bge-m3、硅基流动）给笔记、资料库的文字和 AI 对话建立索引，在 ⌘K 里按意思搜，AI 也能用。索引存在这台电脑上，改了笔记会在后台更新；key 只存在这台电脑上。')} />
						{seen.has(SEMANTIC) && (
							<section id="settings-ai-search" data-settings-card={SEMANTIC} className="rounded-lg">
								<SemanticSettings />
							</section>
						)}
					</section>

					<section className={pane(USAGE)} data-config-pane={USAGE} aria-label={t('用量')}>
						<PaneHead icon={<ChartColumnBig className="size-4" aria-hidden />} name={t('用量')} about={
								<>
									{t('AI 面板的所有对话一共用了多少：轮数、tokens、花费，按模型、按 AI，和一周里什么时候用得多。只算 AI 自己报的。')}
									<br />
									{USAGE_COUNTED()}
								</>
							} />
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
