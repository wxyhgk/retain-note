import { Check, History, Star } from '@blog/icons/index.ts';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';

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

/** A pick's face: its AI's logo, or its model maker's for another model of the conversation's own AI. */
function PickFace({ pick }: { pick: AlsoPick }) {
	return pick.starred && pick.model ? <Logo vendor={vendorOf([pick.model, pick.modelName])} /> : <AgentLogo id={pick.agent} name={pick.name} />;
}

/**
 * The AI the conversation talks to, at the input's bottom left (its logo and name; the narrow panel, its logo), and the
 * others asked too with what is said next (同时问几个 AI: the author's call, 2026-12-03, here and no longer a ＋AI of its
 * own at the input's top right). Its menu: each AI a row, chosen as the conversation's own (not while it works), or
 * ticked 也问 at its right (1 to 3), each with how it is paid for (免费 / 按量 / 账号) and the model it is asked with
 * (its own, or one it was last seen to have, the starred first); 上次 at the foot (those asked too last time, kept on
 * this computer: one click); the conversation's own AI's other starred models. Ticked, the button reads 「Codex +
 * Claude Code」, the logos one over another. What is said next goes to the conversation's AI and to them too, each a
 * 子 AI of this conversation that only reads (panel-state.ts `send`); their answers tabs in its turn (AlsoTabs.tsx).
 */
export function AgentMenu({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { conversation, agents, switching, favorites, alsoAsk, alsoLast } = state;
	const own = conversation?.agent.id ?? state.agent;
	const name = agents.find((entry) => entry.id === own)?.name ?? conversation?.agent.name ?? 'AI';
	// At work: not another AI for it (what is said is queued, and those asked too go with it).
	const busy = conversation?.state === 'running' || conversation?.state === 'starting' || switching;
	const group = Boolean(conversation?.groupChat);
	const ownStarred = group ? [] : favorites.filter((choice) => choice.agent === own);
	const chosen = new Set(alsoAsk.map(alsoKey));
	const full = alsoAsk.length >= ALSO_MAX;
	const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;
	// 上次, as it can be asked now: those still there, not the conversation's own AI on its own model.
	const last = group ? [] : alsoLast.filter((pick) => agents.some((agent) => agent.id === pick.agent) && (pick.agent !== own || pick.model));
	const lastIsNow = last.length > 0 && last.length === alsoAsk.length && last.every((pick) => chosen.has(alsoKey(pick)));
	const label = alsoAsk.length ? t('AI：{name}，也问 {names}', { name, names: alsoAsk.map(pickName).join('、') }) : t('AI：{name}', { name });
	const title = alsoAsk.length ? t('{name}，也问 {names}（只对下一句）', { name, names: alsoAsk.map(pickName).join('、') }) : busy ? t('{name}（它在做事时不能换，可以勾「也问」）', { name }) : t('{name}（点一下换别的 AI，或勾上也问）', { name });
	return (
		<DropdownMenu onOpenChange={(open) => open && !group && actions.alsoModels()}>
			<DropdownMenuTrigger asChild>
				<button type="button" className={cn('ai-agent', alsoAsk.length > 0 && 'is-also')} disabled={switching} aria-label={label} title={title}>
					<span className="ai-agent-faces">
						<span className="ai-also-face">
							<AgentLogo id={own} name={name} />
						</span>
						{alsoAsk.map((pick) => (
							<span key={alsoKey(pick)} className="ai-also-face">
								<PickFace pick={pick} />
							</span>
						))}
					</span>
					<span className="ai-agent-label">{[name, ...alsoAsk.map((pick) => pick.name)].join(' + ')}</span>
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top" align="start" collisionPadding={12} className="ai-menu ai-agent-menu oc-glass-popover">
				<DropdownMenuLabel className="ai-menu-label ai-agent-menu-head">
					<span>{t('用哪个 AI')}</span>
					{!group && <span className="ai-agent-menu-hint">{t('也问：只读，只对下一句，最多 {count} 个', { count: ALSO_MAX })}</span>}
				</DropdownMenuLabel>
				<DropdownMenuRadioGroup value={own} onValueChange={(value) => value !== own && actions.chooseAgent(value)}>
					{agents.map((agent) => {
						const mine = agent.id === own;
						const pick = alsoAsk.find((each) => each.agent === agent.id && !each.starred);
						const on = Boolean(pick);
						const billing = billingWords(agent.billing);
						return (
							<div key={agent.id} className={cn('ai-pick-row', on && 'is-also')} data-agent={agent.id}>
								<DropdownMenuRadioItem value={agent.id} disabled={busy && !mine} className="ai-menu-item ai-pick-main">
									<AgentLogo id={agent.id} name={agent.name} />
									<span className="ai-pick-name">{agent.name}</span>
								</DropdownMenuRadioItem>
								{billing && !mine && !group && (
									<span className="ai-also-billing" data-billing={agent.billing} title={agent.billing === 'metered' ? t('按用量付费（API key）') : agent.billing === 'free' ? t('免费模型') : t('用它自己的账号')}>
										{billing}
									</span>
								)}
								{!mine && !group && (
									<>
										<DropdownMenuPrimitive.CheckboxItem
											className="ai-pick-also"
											checked={on}
											disabled={!on && full}
											aria-label={t('也问 {name}', { name: agent.name })}
											title={on ? t('不再也问 {name}', { name: agent.name }) : t('下一句也问 {name}（只读）', { name: agent.name })}
											onSelect={(event) => event.preventDefault()}
											onCheckedChange={() => actions.toggleAlso({ agent: agent.id, name: agent.name })}
										>
											<span className="ai-pick-box" aria-hidden>
												{on && <Check />}
											</span>
											<span>{t('也问')}</span>
										</DropdownMenuPrimitive.CheckboxItem>
										<AlsoModel agent={agent} pick={pick} full={full} state={state} actions={actions} />
									</>
								)}
							</div>
						);
					})}
				</DropdownMenuRadioGroup>
				{ownStarred.length > 0 && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuLabel className="ai-menu-label">{t('也问 {name} 的其他模型（收藏的）', { name: nameOf(own) })}</DropdownMenuLabel>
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
				{(last.length > 0 && !lastIsNow) || alsoAsk.length > 0 ? <DropdownMenuSeparator /> : null}
				{alsoAsk.map((pick, index) => (
					<label className="ai-also-role" key={alsoKey(pick)}>
						<span title={pickName(pick)}>{pickName(pick)}</span>
						<input type="text" maxLength={500} value={pick.role ?? ''} placeholder={t('分工（可选）')}
							aria-label={t('{name} 的分工', { name: pickName(pick) })}
							onKeyDown={(event) => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation(); }}
							onChange={(event) => actions.alsoRole(index, event.target.value)} />
					</label>
				))}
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
				{alsoAsk.length > 0 && (
					<DropdownMenuItem className="ai-menu-item" onSelect={() => actions.clearAlso()}>
						{t('不同时问了')}
					</DropdownMenuItem>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The model an AI asked too is asked with, at its row's right: its own, its starred, those it was last seen to have. */
function AlsoModel({ agent, pick, full, state, actions }: { agent: PanelState['agents'][number]; pick: AlsoPick | undefined; full: boolean; state: PanelState; actions: PanelActions }) {
	const starred = state.favorites.filter((choice) => choice.agent === agent.id);
	const known = (state.agentModels[agent.id] ?? []).filter((choice) => !starred.some((star) => star.value === choice.value));
	const shown = pick?.modelName ? shortName(pick.modelName, vendorOf([pick.model, pick.modelName])) : t('默认');
	const on = Boolean(pick);
	const choose = (value: string) => {
		if (!value) return actions.alsoModel({ agent: agent.id, name: agent.name });
		const found = starred.find((choice) => choice.value === value) ?? known.find((choice) => choice.value === value);
		actions.alsoModel({ agent: agent.id, name: agent.name, model: value, modelName: found ? modelName({ value, name: found.name }) : value });
	};
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger className={cn('ai-also-model', !on && 'is-off')} disabled={!on && full} aria-label={t('{name} 用哪个模型：{model}', { name: agent.name, model: shown })} title={t('也问 {name} 时用哪个模型', { name: agent.name })}>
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
	);
}
