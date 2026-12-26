import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, BookOpenText, Gift, KeyRound, RotateCw, Sparkles, UserRound, type LucideIcon } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { deepseekAccount, makeWelcomeIdeas, opencodeStatus, servicesFor, useOpenCode, welcomeIdeas, type WelcomeIdea } from '../../api/conversations';
import { shell } from '../../shell/shell-state';
import { placeRows, shelve } from '../../shell/chat-shelf';
import { STATUS_WORDS, useStatusOf, when } from '../../shell/chat-ui';
import { OpenCodeSettings, OPENCODE_IN_USE } from '../../shell/dialogs/OpenCodeSettings';
import { openSettings } from '../../shell/dialogs/ask';
import { AgentLogo } from '../logos/AgentLogo';
import { Mascot } from './Mascot';
import { chosenAI } from './panel-state';
import { SlotItems } from '../../slots/Slot';

/**
 * The AI panel with nothing said yet, as OpenChamber's empty chat (packages/ui/src/components/chat/ChatEmptyState.tsx,
 * DraftPresetChips.tsx; MIT, Copyright (c) 2025 Bohdan Triapitsyn), before that after codeg's welcome (spacering-net/codeg, Apache-2.0: its WelcomeHero, quick
 * actions' cards and agent pills; see THIRD_PARTY_NOTICES.md), in the RetainNote's black, white and grey, and kept
 * short: a greeting of the time of day; when the AI chosen cannot answer yet (pi with no key for its service, DeepSeek
 * not signed in), the ways to connect one; else three or four lines of what to ask, made for the author from their own
 * notes (server/ai/welcome-suggestions.mjs: the day's, and the open page's), each putting its whole sentence in the
 * input to finish and send. The agent selector sits with the greeting, the refresh action with the suggestions.
 */

/**
 * Whether the AI chosen can answer: pi on its own setup, or on a service of 设置 › AI › 服务 that is there; DeepSeek
 * signed in. Others: as they are.
 */
function canAnswer(agent: string): Promise<boolean> {
	if (agent === 'pi') {
		return servicesFor('pi').then(({ own, last, services }) => !last || last.service === own?.id || services.some((entry) => entry.id === last.service));
	}
	if (agent === 'deepseek-harness') return deepseekAccount().then((account) => account.installed && account.signedIn);
	if (agent === 'opencode') return opencodeStatus().then((shown) => shown.installed);
	return Promise.resolve(true);
}

/** canAnswer, looked at again when the author comes back to the window (a key typed in the settings, signed in in the browser). */
function useConnected(agent: string) {
	const [connected, setConnected] = useState<boolean | null>(null);
	useEffect(() => {
		let live = true;
		const look = () => canAnswer(agent).then((value) => live && setConnected(value), () => live && setConnected(true));
		setConnected(null);
		void look();
		const back = () => document.visibilityState === 'visible' && void look();
		window.addEventListener('focus', back);
		document.addEventListener('visibilitychange', back);
		return () => {
			live = false;
			window.removeEventListener('focus', back);
			document.removeEventListener('visibilitychange', back);
		};
	}, [agent]);
	return { connected, setConnected };
}

/** A large card: an icon, what it is, a line of what it does (codeg's BigCard, in grey). */
function Card({ icon: Icon, title, hint, onClick, badge, ...attrs }: { icon: LucideIcon; title: string; hint: string; onClick(): void; badge?: string; 'data-ui-id'?: string }) {
	return (
		<button {...attrs} type="button" className="ai-welcome-card" onClick={onClick}>
			<Icon aria-hidden />
			<span className="ai-welcome-card-title">
				{title}
				{badge && <span className="ai-welcome-badge">{badge}</span>}
			</span>
			<span className="ai-welcome-card-hint">{hint}</span>
		</button>
	);
}

/** The active AI's mark doubles as its choice, with the others one click away. */
function AgentPills({ agents, agent, choose }: { agents: Array<{ id: string; name: string }>; agent: string; choose(id: string): void }) {
	if (agents.length < 2) return (
		<span className="ai-welcome-mark">
			<AgentLogo id={agent} name={agents[0]?.name ?? agent} />
			{agents[0]?.name ?? agent}
		</span>
	);
	return (
		<div className="ai-welcome-agents" role="radiogroup" aria-label={t('用哪个 AI')}>
			{agents.map((entry) => {
				const on = entry.id === agent;
				return (
					<button
						key={entry.id}
						type="button"
						role="radio"
						aria-checked={on}
						aria-label={entry.name}
						title={on ? t('现在用的是 {name}', { name: entry.name }) : t('换成 {name}', { name: entry.name })}
						className={`ai-welcome-agent${on ? ' is-on ai-welcome-mark' : ''}`}
						onClick={() => !on && choose(entry.id)}
					>
						<AgentLogo id={entry.id} name={entry.name} />
						{on && <span>{entry.name}</span>}
					</button>
				);
			})}
		</div>
	);
}

/** Stay in the panel while the built-in agent is being prepared. */
async function useFreeOpenCode(takeUp: (agent: string, said: string) => void): Promise<void> {
	try {
		const shown = await useOpenCode();
		takeUp('opencode', shown.installed ? OPENCODE_IN_USE : t('正在准备内置 OpenCode，可以先输入问题'));
	} catch {
		openSettings('ai-models', 'opencode');
	}
}

/** Said first: good morning, afternoon or evening, as the clock of this machine says. */
function greeting(hour = new Date().getHours()): string {
	if (hour >= 5 && hour < 12) return t('早上好，想问点什么？');
	if (hour >= 12 && hour < 18) return t('下午好，想问点什么？');
	return t('晚上好，想问点什么？');
}

/** A sentence as the button's tooltip shows it: the pages it names (links, as @ makes them) by their title. */
const plainly = (prompt: string) => prompt.replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1');

/** How long a page is open before its own lines are asked of a model (pages gone through one after another are not). */
const PAGE_SETTLES = 1200;

/**
 * The page the welcome's lines are about: the one given to the AI (问这篇), else the one open in the editor while it
 * is the view (not under AI 问答); none: ''. Drawn again only when it changes, not at each change of the shell.
 */
function usePage(given: string): string {
	const open = useSyncExternalStore(
		shell.subscribe,
		() => {
			const now = shell.get();
			return now.view === 'editor' ? now.slug : '';
		},
		() => '',
	);
	return given || open;
}

/**
 * The welcome's lines for `page` with `agent` chosen: at once what the server has (kept, or put together from the
 * titles); then, if a model could make better, made in the background and put in their place. `again` (↻): others,
 * made now. `on`: only while the AI can answer (no lines beside the ways to connect one).
 */
function useIdeas(agent: string, page: string, on: boolean) {
	const [ideas, setIdeas] = useState<WelcomeIdea[]>([]);
	const [making, setMaking] = useState(false);
	// Which ask is the latest: an answer to one before it (another page, another AI) is not shown.
	const latest = useRef(0);
	const make = (turn: number, force: boolean) => {
		if (latest.current !== turn) return;
		const chosen = chosenAI();
		setMaking(true);
		makeWelcomeIdeas({ page, agent, options: chosen.agent === agent ? chosen.options : {}, force })
			.then((made) => latest.current === turn && setIdeas(made.ideas))
			.catch(() => {})
			.finally(() => latest.current === turn && setMaking(false));
	};
	useEffect(() => {
		if (!on) return;
		const turn = ++latest.current;
		let timer = 0;
		setMaking(false);
		welcomeIdeas({ page, agent }).then(
			(shown) => {
				if (latest.current !== turn) return;
				setIdeas(shown.ideas);
				if (shown.stale) timer = window.setTimeout(() => make(turn, false), page ? PAGE_SETTLES : 0);
			},
			() => latest.current === turn && setIdeas([]),
		);
		return () => {
			window.clearTimeout(timer);
			latest.current += 1;
		};
	}, [agent, page, on]);
	return { ideas, making, again: () => make(++latest.current, true) };
}

/** Reuse the sidebar index. Wait for its placement data to exclude archived folders. */
function ContinueChats({ current, resume }: { current?: string; resume(id: string): void }) {
	const chats = useSyncExternalStore(shell.subscribe, () => shell.get().chats);
	const library = useSyncExternalStore(shell.subscribe, () => shell.get().chatLibrary);
	const { statusOf } = useStatusOf(current ?? null);
	const recent = useMemo(() => {
		if (!chats || !library) return [];
		return placeRows(shelve(chats, library), { kind: 'recent' })
			.flatMap(row => row.kind === 'chat' && row.chat.id !== current && row.chat.title?.trim() ? [row.chat] : [])
			.slice(0, 4);
	}, [chats, library, current]);
	if (!recent.length) return null;
	return (
		<section className="ai-pickup" aria-label={t('继续对话')}>
			<h3>{t('继续对话')}</h3>
			{recent.map(chat => {
				const status = statusOf(chat);
				return (
					<button key={chat.id} type="button" onClick={() => resume(chat.id)} title={chat.title}>
						<AgentLogo id={chat.agent.id} name={chat.agent.name} />
						<span className="ai-pickup-title">{chat.title}</span>
						<span className="ai-pickup-when" data-status={status ?? undefined}>
							{status ? STATUS_WORDS[status]() : when(chat.updated)}
						</span>
						<ArrowUpRight aria-hidden />
					</button>
				);
			})}
		</section>
	);
}

/** A click puts the whole suggestion into the draft. The mark distinguishes page-specific suggestions. */
function Ideas({ ideas, making, ask, again }: { ideas: WelcomeIdea[]; making: boolean; ask(text: string): void; again(): void }) {
	if (!ideas.length) return null;
	return (
		<div className="ai-welcome-ideas-box">
			<div className="ai-ideas-heading">
				<span>{t('可以这样问')}</span>
				<button type="button" className={`ai-welcome-again${making ? ' is-making' : ''}`} aria-label={t('换一批')} title={t('换一批')} disabled={making} onClick={again}>
					<RotateCw aria-hidden />
					<span>{t('换一批')}</span>
				</button>
			</div>
			<ul className="ai-welcome-ideas" aria-label={t('可以这样问')} aria-busy={making}>
				{ideas.map((idea) => (
					<li key={`${idea.from}:${idea.label}`} className="ai-welcome-idea-row">
						<button type="button" className="ai-welcome-idea" data-source={idea.source} title={plainly(idea.prompt)} onClick={() => ask(idea.prompt)}>
							{idea.from === 'page' ? <BookOpenText aria-hidden /> : <Sparkles aria-hidden />}
							<span>{idea.label}</span>
							<ArrowUpRight aria-hidden />
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}

// From OpenChamber: packages/ui/src/components/chat/ChatEmptyState.tsx, DraftPresetChips.tsx (adapted: the RetainNote's
// greeting, ideas and AIs; its look in composer.css).
export function Welcome({ agent, agents, page: given = '', ask, choose, takeUp, tray, current, resume }: {
	agent: string; agents: Array<{ id: string; name: string }>; page?: string;
	ask(text: string): void; choose(agent: string): void; takeUp(agent: string, said: string): void;
	tray?: HTMLElement | null; current?: string; resume(id: string): void;
}) {
	const { connected, setConnected } = useConnected(agent);
	const page = usePage(given);
	const { ideas, making, again } = useIdeas(agent, page, connected === true);
	const suggestions = <Ideas ideas={ideas} making={making} ask={ask} again={again} />;
	return (
		<div className="ai-welcome" onMouseDown={(event) => {
			// Blurring a multiline draft can shift the whole welcome pane between
			// press and release. Keep focus in the composer for button clicks.
			if (event.button === 0 && event.target instanceof Element && event.target.closest('button')
				&& event.currentTarget.ownerDocument.activeElement?.closest('.ai-input')) event.preventDefault();
		}}>
			<div className="ai-welcome-hero">
				<div className="ai-welcome-intro">
					<h2 className="ai-welcome-title">{greeting()}</h2>
					<AgentPills agents={agents} agent={agent} choose={choose} />
				</div>
				<Mascot />
			</div>
			{connected === false && agent === 'opencode' ? (
				<OpenCodeSettings inline enabled onShown={status => { if (status.installed) setConnected(true); }} />
			) : connected === false ? (
				<>
					<p className="ai-welcome-lead">{t('先连上一个 AI，它才能回答你。选一种：')}</p>
					{/* A slot (slots/Slot.tsx): the ways to connect by their ids, what plugins and 改装 put among them, hid or replaced. */}
					<div className="ai-welcome-cards is-connect" data-slot="ai.welcome.cards">
						<SlotItems
							name="ai.welcome.cards"
							variant="cards"
							props={{ agent }}
							builtins={[
								{ id: 'ai.welcome.opencode', render: (attrs) => <Card {...attrs} icon={Gift} title={t('免费用 OpenCode')} badge={t('推荐')} hint={t('不用登录、不用填 key，点一下就能问')} onClick={() => void useFreeOpenCode(takeUp)} /> },
								{ id: 'ai.welcome.deepseek', render: (attrs) => <Card {...attrs} icon={Sparkles} title={t('用 DeepSeek 账号登录')} hint={t('在浏览器里登录，不用填 key，便宜')} onClick={() => openSettings('ai-models', 'deepseek', true)} /> },
								{ id: 'ai.welcome.account', render: (attrs) => <Card {...attrs} icon={UserRound} title={t('用 ChatGPT 或 Claude 账号')} hint={t('已经有订阅的话，用它们的账号登录')} onClick={() => openSettings('ai-models', 'claude')} /> },
								{ id: 'ai.welcome.key', render: (attrs) => <Card {...attrs} icon={KeyRound} title={t('我有 API key')} hint={t('从模型网站拿到的一串密钥')} onClick={() => openSettings('ai-models', `agent-services-${['claude', 'codex', 'opencode'].includes(agent) ? agent : 'pi'}`, true)} /> },
							]}
						/>
					</div>
				</>
			) : tray ? createPortal(
				<div className="ai-start-content">
					{suggestions}
					<ContinueChats current={current} resume={resume} />
				</div>, tray,
			) : suggestions}
		</div>
	);
}
