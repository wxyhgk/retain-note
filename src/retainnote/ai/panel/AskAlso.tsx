import { History, Plus, Star, Users } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { AgentLogo } from '../logos/AgentLogo';
import { Logo } from './ModelMenu';
import { modelName, shortName, vendorOf } from './model-vendors';
import { billingWords } from './TeamCard';
import type { AlsoPick, PanelActions, PanelState } from './panel-state';

/** How many other AIs a thing said may go to besides the conversation's own. */
export const ALSO_MAX = 3;

/** A pick's key: the AI, and the model chosen for it ('' for its own). */
export const alsoKey = (pick: Pick<AlsoPick, 'agent' | 'model'>) => `${pick.agent}:${pick.model ?? ''}`;

/** A pick as words: pi, Claude · Opus. */
export const pickName = (pick: AlsoPick) => (pick.modelName ? `${pick.name} · ${pick.modelName}` : pick.name);

/**
 * 同时问几个 AI, at the input's first row's right end (the room kept there): ＋AI, or the logos of those chosen, one
 * over another. Its menu, as the AI and model menus list them (AgentMenu, ModelMenu): 上次 at its top (those asked
 * too last time, kept on this computer: one click); the other AIs, each with how it is paid for (免费 / 按量 / 账号)
 * and, at its right, the model it is asked with (its own, or one of those it was last seen to have, the starred
 * first); the conversation's own AI's starred models; 1 to 3 chosen, for what is said next only. What is said next
 * goes to the conversation's AI and to them too, each a 子 AI of this conversation that only reads (panel-state.ts
 * `send`); their answers in a card at the end of the turn.
 */
export function AskAlso({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { conversation, agents, favorites, alsoAsk, alsoLast, agentModels } = state;
	if (conversation?.groupChat) return null;
	const own = conversation?.agent.id ?? state.agent;
	const others = agents.filter((agent) => agent.id !== own);
	const ownStarred = favorites.filter((choice) => choice.agent === own);
	const chosen = new Set(alsoAsk.map(alsoKey));
	const full = alsoAsk.length >= ALSO_MAX;
	const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;
	// 上次, as it can be asked now: those still there, not the conversation's own AI on its own model.
	const last = alsoLast.filter((pick) => agents.some((agent) => agent.id === pick.agent) && (pick.agent !== own || pick.model));
	const lastIsNow = last.length > 0 && last.length === alsoAsk.length && last.every((pick) => chosen.has(alsoKey(pick)));
	if (!others.length && !ownStarred.length) return null;
	const label = alsoAsk.length ? t('也问：{names}', { names: alsoAsk.map(pickName).join('、') }) : t('同时问几个 AI');
	return (
		<DropdownMenu onOpenChange={(open) => open && actions.alsoModels()}>
			<DropdownMenuTrigger asChild>
				<button type="button" className={cn('ai-also', alsoAsk.length > 0 && 'is-on')} title={label} aria-label={label}>
					{alsoAsk.length ? (
						<span className="ai-also-stack">
							{alsoAsk.map((pick) => (
								<span key={alsoKey(pick)} className="ai-also-face">
									{pick.starred && pick.model ? <Logo vendor={vendorOf([pick.model, pick.modelName])} /> : <AgentLogo id={pick.agent} name={pick.name} />}
								</span>
							))}
						</span>
					) : (
						<>
							<Plus aria-hidden className="ai-also-plus" />
							<span className="ai-also-word">AI</span>
						</>
					)}
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="end" className="ai-menu ai-also-menu w-72">
				<DropdownMenuLabel className="ai-menu-label">
					<Users aria-hidden className="ai-also-label-icon" />
					{t('同时问（只读，最多 {count} 个）', { count: ALSO_MAX })}
				</DropdownMenuLabel>
				{last.length > 0 && !lastIsNow && (
					<DropdownMenuItem
						className="ai-menu-item ai-also-last"
						onSelect={(event) => {
							event.preventDefault();
							actions.alsoAgain();
						}}
					>
						<History aria-hidden />
						<span className="ai-also-last-words">{t('上次：{names}', { names: last.map(pickName).join(' + ') })}</span>
					</DropdownMenuItem>
				)}
				{others.map((agent) => {
					const pick = alsoAsk.find((each) => each.agent === agent.id && !each.starred);
					const on = Boolean(pick);
					const billing = billingWords(agent.billing);
					const starred = favorites.filter((choice) => choice.agent === agent.id);
					const known = (agentModels[agent.id] ?? []).filter((choice) => !starred.some((star) => star.value === choice.value));
					const shown = pick?.modelName ? shortName(pick.modelName, vendorOf([pick.model, pick.modelName])) : t('默认');
					const choose = (value: string) => {
						if (!value) return actions.alsoModel({ agent: agent.id, name: agent.name });
						const found = starred.find((choice) => choice.value === value) ?? known.find((choice) => choice.value === value);
						actions.alsoModel({ agent: agent.id, name: agent.name, model: value, modelName: found ? modelName({ value, name: found.name }) : value });
					};
					return (
						<div key={agent.id} className="ai-also-row" data-agent={agent.id}>
							<DropdownMenuCheckboxItem className="ai-menu-item ai-also-item" checked={on} disabled={!on && full} onSelect={(event) => event.preventDefault()} onCheckedChange={() => actions.toggleAlso({ agent: agent.id, name: agent.name })}>
								<AgentLogo id={agent.id} name={agent.name} />
								<span className="ai-also-name">{agent.name}</span>
								{billing && (
									<span className="ai-also-billing" data-billing={agent.billing} title={agent.billing === 'metered' ? t('按用量付费（API key）') : agent.billing === 'free' ? t('免费模型') : t('用它自己的账号')}>
										{billing}
									</span>
								)}
							</DropdownMenuCheckboxItem>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger className="ai-also-model" disabled={!on && full} aria-label={t('{name} 用哪个模型：{model}', { name: agent.name, model: shown })} title={t('{name} 用哪个模型', { name: agent.name })}>
									<span className="ai-also-model-name">{shown}</span>
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent className="ai-menu ai-also-models">
									<DropdownMenuLabel className="ai-menu-label">{t('{name} 用哪个模型', { name: agent.name })}</DropdownMenuLabel>
									<DropdownMenuRadioGroup value={pick?.model ?? ''} onValueChange={choose}>
										<DropdownMenuRadioItem value="" className="ai-menu-item" onSelect={(event) => event.preventDefault()}>
											{t('它的默认模型')}
										</DropdownMenuRadioItem>
										{starred.map((choice) => (
											<DropdownMenuRadioItem key={`star:${choice.value}`} value={choice.value} className="ai-menu-item" onSelect={(event) => event.preventDefault()}>
												<Logo vendor={vendorOf([choice.value, choice.name], choice.provider)} />
												<span>{choice.name}</span>
												<Star aria-hidden className="ai-also-star" />
											</DropdownMenuRadioItem>
										))}
										{known.map((choice) => (
											<DropdownMenuRadioItem key={choice.value} value={choice.value} className="ai-menu-item" onSelect={(event) => event.preventDefault()}>
												<Logo vendor={vendorOf([choice.value, choice.name])} />
												<span>{modelName(choice)}</span>
											</DropdownMenuRadioItem>
										))}
									</DropdownMenuRadioGroup>
									{!starred.length && !known.length && <p className="ai-also-models-none">{t('还没和它聊过，不知道它有哪些模型；在模型菜单里收藏的会列在这里')}</p>}
								</DropdownMenuSubContent>
							</DropdownMenuSub>
						</div>
					);
				})}
				{ownStarred.length > 0 && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuLabel className="ai-menu-label">{t('{name} 的其他模型（收藏的）', { name: nameOf(own) })}</DropdownMenuLabel>
						{ownStarred.map((choice) => {
							const pick: AlsoPick = { agent: choice.agent, name: nameOf(choice.agent), model: choice.value, modelName: choice.name, starred: true };
							const on = chosen.has(alsoKey(pick));
							return (
								<DropdownMenuCheckboxItem key={alsoKey(pick)} className="ai-menu-item" checked={on} disabled={!on && full} onSelect={(event) => event.preventDefault()} onCheckedChange={() => actions.toggleAlso(pick)}>
									<Logo vendor={vendorOf([choice.value, choice.name], choice.provider)} />
									<span>{choice.name}</span>
									<span className="ai-menu-hint">{nameOf(choice.agent)}</span>
								</DropdownMenuCheckboxItem>
							);
						})}
					</>
				)}
				{alsoAsk.length > 0 && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem className="ai-menu-item" onSelect={() => actions.clearAlso()}>
							{t('不同时问了')}
						</DropdownMenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
