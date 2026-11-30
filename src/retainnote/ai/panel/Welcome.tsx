import { useEffect, useState, type ReactNode } from 'react';
import {
	BookOpenCheck,
	Calculator,
	FilePenLine,
	Gift,
	KeyRound,
	Lightbulb,
	ListTree,
	MessageCircleQuestion,
	ScanSearch,
	Sparkles,
	TextQuote,
	UserRound,
	type LucideIcon,
} from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { deepseekAccount, opencodeStatus, piModels, useOpenCode } from '../../api/conversations';
import { OPENCODE_IN_USE } from '../../shell/dialogs/OpenCodeSettings';
import { openSettings } from '../../shell/dialogs/ask';
import { AgentLogo } from '../logos/AgentLogo';

/**
 * The AI panel with nothing said yet, as codeg's welcome (spacering-net/codeg, Apache-2.0: its WelcomeHero, WelcomeTip and
 * quick actions' cards; see THIRD_PARTY_NOTICES.md), in the RetainNote's black, white and grey: a greeting; when the AI
 * chosen cannot answer yet (pi with no key for its service, DeepSeek not signed in), the ways to connect one, first;
 * else what it can be asked, a few large cards and a row of small ones, each putting its words in the input to finish
 * and send; the AIs there are, one click from another (codeg's agent pills: the one in use named, the others by their
 * logo); and a tip of how the panel is used, one at random.
 */

type Action = { icon: LucideIcon; title: string; hint: string; text: string };

/** With a page open: about it. */
const ON_PAGE: Action[] = [
	{ icon: TextQuote, title: t('总结这一页'), hint: t('几句话说清这页讲了什么'), text: t('总结这一页') },
	{ icon: ScanSearch, title: t('检查公式和单位'), hint: t('看看有没有写错的地方'), text: t('检查这篇的公式和单位有没有错') },
	{ icon: Calculator, title: t('重新算一遍'), hint: t('把页面里的计算跑一遍，核对结果'), text: t('把页面里的计算重新跑一遍，核对结果') },
	{ icon: BookOpenCheck, title: t('核对参考文献'), hint: t('找出引用了却没在 refs.bib 里的'), text: t('找出正文里引用了却没在 refs.bib 里的文献') },
];

/** No page open: anything. */
const ANYWHERE: Action[] = [
	{ icon: MessageCircleQuestion, title: t('解释一个概念'), hint: t('用大白话讲清楚'), text: t('用通俗的话给我解释一下：') },
	{ icon: FilePenLine, title: t('帮我写一段'), hint: t('一段介绍、总结或说明'), text: t('帮我写一段关于下面这个内容的介绍：') },
	{ icon: ListTree, title: t('整理我的笔记'), hint: t('看看都有哪些，列个目录'), text: t('看看我的笔记都有哪些，按主题帮我列个目录') },
	{ icon: Sparkles, title: t('出个主意'), hint: t('换个角度想想'), text: t('我在做下面这件事，帮我出几个主意：') },
];

/** How the panel is used: one shown, at random; each true of it (docs/retainnote.md). */
const TIPS: Array<() => ReactNode> = [
	() => <>{t('输入框里打 @ 可以提到某个页面，AI 会去读它')}</>,
	() => <>{t('截图、图片可以直接粘贴进输入框，一起发给 AI')}</>,
	() => <>{t('输入框里打 $ 可以写公式，打 / 有现成的命令')}</>,
	() => <>{t('在页面里选中一段文字，按')} <kbd>⌘J</kbd> {t('让 AI 改写它')}</>,
	() => <>{t('回答下面的按钮能把回答插入页面，或从那里另开一个对话')}</>,
	() => <>{t('AI 改过的页面都会让你过目，不满意可以撤销')}</>,
	() => <>{t('想换一家 AI？在 设置 › AI › 模型和账号 里换')}</>,
];

/** Whether the AI chosen can answer: pi with a key for its service (or pi's own setup), DeepSeek signed in. Others: as they are. */
function canAnswer(agent: string): Promise<boolean> {
	if (agent === 'pi') {
		return piModels().then(({ chosen, providers }) => {
			const provider = providers.find((entry) => entry.id === chosen);
			return !provider?.env || provider.hasKey;
		});
	}
	if (agent === 'deepseek-harness') return deepseekAccount().then((account) => account.installed && account.signedIn);
	if (agent === 'opencode') return opencodeStatus().then((shown) => shown.installed);
	return Promise.resolve(true);
}

/** canAnswer, looked at again when the author comes back to the window (a key typed in the settings, signed in in the browser). */
function useConnected(agent: string): boolean | null {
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
	return connected;
}

/** A large card: an icon, what it is, a line of what it does (codeg's BigCard, in grey). */
function Card({ icon: Icon, title, hint, onClick, badge }: { icon: LucideIcon; title: string; hint: string; onClick(): void; badge?: string }) {
	return (
		<button type="button" className="ai-welcome-card" onClick={onClick}>
			<Icon aria-hidden />
			<span className="ai-welcome-card-title">
				{title}
				{badge && <span className="ai-welcome-badge">{badge}</span>}
			</span>
			<span className="ai-welcome-card-hint">{hint}</span>
		</button>
	);
}

/** The AIs there are, as codeg's pills: the one in use with its name, the others by their logo, one click to it. */
function AgentPills({ agents, agent, choose }: { agents: Array<{ id: string; name: string }>; agent: string; choose(id: string): void }) {
	if (agents.length < 2) return null;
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
						className={`ai-welcome-agent${on ? ' is-on' : ''}`}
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

/**
 * 免费用 OpenCode: free models, no login. There already: turned on and gone on with at once; not yet: its card in the
 * settings, its download begun (gone on with once it is down).
 */
async function useFreeOpenCode(takeUp: (agent: string, said: string) => void): Promise<void> {
	const shown = await opencodeStatus().catch(() => null);
	if (!shown?.installed) return openSettings('ai-models', 'opencode', true);
	await useOpenCode();
	takeUp('opencode', OPENCODE_IN_USE);
}

export function Welcome({ agent, agents, note, ask, choose, takeUp }: { agent: string; agents: Array<{ id: string; name: string }>; note: boolean; ask(text: string): void; choose(agent: string): void; takeUp(agent: string, said: string): void }) {
	const connected = useConnected(agent);
	const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]!);
	const actions = note ? ON_PAGE : ANYWHERE;
	return (
		<div className="ai-welcome">
			<h2 className="ai-welcome-title">
				{t('今天想让 AI')} <strong>{t('帮你')}</strong> {t('做些什么？')}
			</h2>
			{connected === false ? (
				<>
					<p className="ai-welcome-lead">{t('先连上一个 AI，它才能回答你。选一种：')}</p>
					<div className="ai-welcome-cards is-connect">
						<Card icon={Gift} title={t('免费用 OpenCode')} badge={t('推荐')} hint={t('不用登录、不用填 key，点一下就能问')} onClick={() => void useFreeOpenCode(takeUp)} />
						<Card icon={Sparkles} title={t('用 DeepSeek 账号登录')} hint={t('在浏览器里登录，不用填 key，便宜')} onClick={() => openSettings('ai-models', 'deepseek', true)} />
						<Card icon={UserRound} title={t('用 ChatGPT 或 Claude 账号')} hint={t('已经有订阅的话，用它们的账号登录')} onClick={() => openSettings('ai-models', 'claude')} />
						<Card icon={KeyRound} title={t('我有 API key')} hint={t('从模型网站拿到的一串密钥')} onClick={() => openSettings('ai-models', 'pi')} />
					</div>
				</>
			) : (
				<>
					<p className="ai-welcome-lead">{t('它会自己读文件、运行命令、改页面；改了页面会像别的改动一样让你过目。')}</p>
					<div className="ai-welcome-cards">
						{actions.slice(0, 3).map((action) => (
							<Card key={action.title} icon={action.icon} title={action.title} hint={action.hint} onClick={() => ask(action.text)} />
						))}
					</div>
					<div className="ai-welcome-rail">
						{actions.slice(3).map(({ icon: Icon, title, text }) => (
							<button key={title} type="button" className="ai-welcome-bar" onClick={() => ask(text)}>
								<Icon aria-hidden />
								{title}
							</button>
						))}
					</div>
				</>
			)}
			<AgentPills agents={agents} agent={agent} choose={choose} />
			<p className="ai-welcome-tip">
				<Lightbulb aria-hidden />
				<span>{tip()}</span>
			</p>
		</div>
	);
}
