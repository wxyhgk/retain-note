import { Plus, Users } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@retainnote/ui/dropdown-menu';
import { AgentLogo } from '../logos/AgentLogo';
import { Logo } from './ModelMenu';
import { vendorOf } from './model-vendors';
import type { AlsoPick, PanelActions, PanelState } from './panel-state';

/** How many other AIs a thing said may go to besides the conversation's own. */
export const ALSO_MAX = 3;

/** A pick's key: the AI, and the model chosen for it ('' for its own). */
export const alsoKey = (pick: Pick<AlsoPick, 'agent' | 'model'>) => `${pick.agent}:${pick.model ?? ''}`;

/**
 * 同时问几个 AI, at the input's first row's right end (the room kept there): ＋AI, or the logos of those chosen, one
 * over another. Its menu, as the AI and model menus list them (AgentMenu, ModelMenu): the other AIs (each with its own
 * model), the starred models; 1 to 3 chosen. What is said next goes to the conversation's AI and to them too, each a
 * 子 AI of this conversation that only reads (panel-state.ts `send`); their answers in a card at the end of the turn.
 */
export function AskAlso({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { conversation, agents, favorites, alsoAsk } = state;
	if (conversation?.groupChat) return null;
	const own = conversation?.agent.id ?? state.agent;
	const others = agents.filter((agent) => agent.id !== own);
	const starred = favorites.filter((choice) => agents.some((agent) => agent.id === choice.agent));
	const chosen = new Set(alsoAsk.map(alsoKey));
	const full = alsoAsk.length >= ALSO_MAX;
	const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;
	if (!others.length && !starred.length) return null;
	const label = alsoAsk.length ? t('也问：{names}', { names: alsoAsk.map((pick) => pick.modelName ? `${pick.name} · ${pick.modelName}` : pick.name).join('、') }) : t('同时问几个 AI');
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" className={cn('ai-also', alsoAsk.length > 0 && 'is-on')} title={label} aria-label={label}>
					{alsoAsk.length ? (
						<span className="ai-also-stack">
							{alsoAsk.map((pick) => (
								<span key={alsoKey(pick)} className="ai-also-face">
									{pick.model ? <Logo vendor={vendorOf([pick.model, pick.modelName])} /> : <AgentLogo id={pick.agent} name={pick.name} />}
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
			<DropdownMenuContent side="top" align="end" className="ai-menu ai-also-menu w-64">
				<DropdownMenuLabel className="ai-menu-label">
					<Users aria-hidden className="ai-also-label-icon" />
					{t('同时问（只读，最多 {count} 个）', { count: ALSO_MAX })}
				</DropdownMenuLabel>
				{others.map((agent) => {
					const pick: AlsoPick = { agent: agent.id, name: agent.name };
					const on = chosen.has(alsoKey(pick));
					return (
						<DropdownMenuCheckboxItem key={agent.id} className="ai-menu-item" checked={on} disabled={!on && full} onSelect={(event) => event.preventDefault()} onCheckedChange={() => actions.toggleAlso(pick)}>
							<AgentLogo id={agent.id} name={agent.name} />
							<span>{agent.name}</span>
							<span className="ai-menu-hint">{t('它的默认模型')}</span>
						</DropdownMenuCheckboxItem>
					);
				})}
				{starred.length > 0 && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuLabel className="ai-menu-label">{t('收藏的模型')}</DropdownMenuLabel>
						{starred.map((choice) => {
							const pick: AlsoPick = { agent: choice.agent, name: nameOf(choice.agent), model: choice.value, modelName: choice.name };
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
