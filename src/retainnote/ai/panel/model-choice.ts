import { t } from '@blog/i18n/index.mjs';
import type { AiPanelHost, ChoiceStorage, MenuService, ModelChoice, PanelState } from './panel-types.ts';
import type { ConversationApi } from './conversation-api.ts';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { Store } from '../../common/create-store.ts';

export const AGENT_KEY = 'retainnote.ai.agent';
/** Codex as it is set up on this machine (server/ai/codex-services.mjs's CODEX_OWN): its own login, nothing given. */
export const CODEX_OWN = 'codex-own';
/** The options the author chose for an AI, given again to each conversation begun with it. */
export const OPTIONS_KEY = (agent: string) => `retainnote.ai.options.${agent}`;

export const FAVORITES_KEY = 'retainnote.ai.favorites';

export function readFavorites(storage: ChoiceStorage): ModelChoice[] {
	try {
		const kept = JSON.parse(storage.get(FAVORITES_KEY) ?? '[]') as unknown;
		return Array.isArray(kept) ? kept.filter((entry): entry is ModelChoice => typeof entry?.agent === 'string' && typeof entry?.value === 'string' && typeof entry?.name === 'string') : [];
	} catch {
		return [];
	}
}

const LEVEL_NAMES: Record<string, string> = { default: t('默认'), off: t('关'), minimal: t('最低'), low: t('低'), medium: t('中'), high: t('高'), xhigh: t('很高'), max: t('最高'), ultra: t('极限') };
/** How hard it thinks, as the RetainNote says it. */
export const levelName = (choice: { value: string; name: string }): string => LEVEL_NAMES[choice.value] ?? choice.name;

export const sameChoice = (one: ModelChoice, other: ModelChoice): boolean => one.agent === other.agent && (one.provider ?? '') === (other.provider ?? '') && one.value === other.value;

/** What the model choices are given of the panel (panel-state.ts createPanelState). */
export type ModelChoiceHost = {
	get: Store<PanelState>['get'];
	set: Store<PanelState>['set'];
	say(text: string, error?: boolean): void;
	host: AiPanelHost;
	api: ConversationApi;
	remember(key: string, value: string | null): void;
	remembered(key: string): string | null;
	/** What the conversation shown is now, said (its state, its model, how long it has run). */
	sessionSaid(): void;
}

/**
 * The AI panel's choice of model (panel-state.ts has one): the model and service a conversation speaks with, switched
 * (another AI's, another service's: the conversation gone on with by it), an option set and kept for the next
 * conversation, how hard it thinks cycled, the models starred, the services the model menu lists.
 */
export function createModelChoice({ get, set, say, host, api, remember, remembered, sessionSaid }: ModelChoiceHost) {
	/**
	 * The service a conversation runs for: Claude Code's Claude account, pi's own setting (`pi-own`), Codex's own setting
	 * (`codex-own`), when it names none.
	 */
	function currentService(shown: Conversation): string | null {
		const kind = get().agents.find((entry) => entry.id === shown.agent.id)?.kind;
		return shown.serviceId ?? (kind === 'claude' ? 'claude-account' : kind === 'pi' ? 'pi-own' : kind === 'codex' ? CODEX_OWN : null);
	}
	/** Whether the AI `agent`'s models are had through services of its own the menu lists (Claude Code's, Codex's). */
	function hasServices(agent: string): boolean {
		const kind = get().agents.find((entry) => entry.id === agent)?.kind;
		return kind === 'claude' || kind === 'codex';
	}

	/** The model it speaks with now, as the model menu has it (a starred one is the same). */
	function currentChoice(shown: Conversation): ModelChoice | null {
		const model = shown.configOptions.find((option) => option.category === 'model' && option.type === 'select');
		if (!model) return null;
		return { agent: shown.agent.id, provider: hasServices(shown.agent.id) ? currentService(shown) : null, value: String(model.currentValue), name: '' };
	}

	/**
	 * A model chosen in the menu: one of the conversation's, set; one of another service (Claude Code's) or another
	 * AI's, the conversation gone on with by it first.
	 */
	/** Whether it was switched. */
	/**
	 * The switch to another AI or service under way: what is said meanwhile waits for it (panel-state `addressee`), so
	 * that it goes to the AI switched to, and the switch's answer (the conversation as it was before) is not taken in
	 * after what was said has begun its turn.
	 */
	let switching: Promise<unknown> = Promise.resolve();

	async function switchTo(choice: ModelChoice): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return false;
		if (shown.state === 'running') {
			host.toast(t('它还在做事：等它做完再换'));
			return false;
		}
		const otherAgent = choice.agent !== shown.agent.id;
		const otherService = choice.provider !== null && choice.provider !== currentService(shown);
		let now = shown;
		if (otherAgent || otherService) {
			set({ switching: true });
			say(t('正在换到 {name}…', { name: choice.name || (get().agents.find((agent) => agent.id === choice.agent)?.name ?? 'AI') }));
			try {
				// Codex's: the model of the service with it (Codex is started with it; it takes no other's afterwards).
				const codex = get().agents.find((entry) => entry.id === choice.agent)?.kind === 'codex';
				const asked = api.switchConversation(shown.id, { ...(otherAgent ? { agent: choice.agent } : {}), ...(otherService ? { provider: choice.provider! } : {}), ...(codex && otherService && choice.value ? { model: choice.value } : {}) });
				switching = asked.catch(() => null);
				now = await asked;
			} catch (error) {
				say(error instanceof Error ? error.message : t('没能换'), true);
				return false;
			} finally {
				set({ switching: false });
			}
			if (get().conversation?.id === now.id) set({ conversation: now });
			remember(AGENT_KEY, choice.agent);
			set({ agent: choice.agent });
			sessionSaid();
		}
		const model = now.configOptions.find((option) => option.category === 'model');
		if (choice.value && model && model.currentValue !== choice.value) return setOption(model.id, choice.value);
		return true;
	}

	/** An option of the conversation (mode, model, effort) changed; given again to the next conversation with this AI. */
	async function setOption(id: string, value: string): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return false;
		const agent = shown.agent.id;
		try {
			const changed = await api.setConversationOption(shown.id, id, value);
			if (get().conversation?.id === changed.id) set({ conversation: changed });
			let chosen: Record<string, string> = {};
			try {
				chosen = JSON.parse(remembered(OPTIONS_KEY(agent)) ?? '{}') as Record<string, string>;
			} catch {
				// Kept wrong: started afresh.
			}
			remember(OPTIONS_KEY(agent), JSON.stringify({ ...chosen, [id]: value }));
			return true;
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能改'));
			return false;
		}
	}

	return {
		currentService,
		currentChoice,
		hasServices,
		switchTo,
		setOption,
		/** Resolves once no switch to another AI or service is under way. */
		switched: () => switching,
		/** What the panel's actions do of them. */
		actions: {
			/** How hard it thinks, the next level of those it has (Shift+Tab): said, as it is not seen while typing. */
			cycleEffort(): void {
				const option = get().conversation?.configOptions.find((entry) => entry.type === 'select' && entry.category === 'thought_level');
				if (!option) return host.toast(t('这个模型不能调思考强度'));
				const choices = (option.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry]));
				if (choices.length < 2) return;
				const at = choices.findIndex((choice) => choice.value === String(option.currentValue));
				const next = choices[(at + 1) % choices.length]!;
				void setOption(option.id, next.value).then((changed) => changed && host.toast(t('思考强度：{level}', { level: levelName(next) })));
			},
			/** The next (or the one before) of the models starred (⌥⌘↓, ⌥⌘↑): the conversation gone on with by it. */
			cycleFavorite(step: 1 | -1): void {
				const { favorites, conversation } = get();
				if (!favorites.length) return host.toast(t('先在模型菜单里给几个模型点 ☆，设为常用'));
				const current = conversation ? currentChoice(conversation) : null;
				const at = current ? favorites.findIndex((choice) => sameChoice(choice, current)) : -1;
				const next = favorites[(at + step + favorites.length) % favorites.length]!;
				if (current && sameChoice(next, current)) return;
				void switchTo(next).then((switched) => switched && host.toast(t('换到 {name}', { name: next.name })));
			},
			/** ☆: a model first in the menu, or no longer. */
			toggleFavorite(choice: ModelChoice): void {
				const { favorites } = get();
				const next = favorites.some((entry) => sameChoice(entry, choice)) ? favorites.filter((entry) => !sameChoice(entry, choice)) : [...favorites, choice];
				remember(FAVORITES_KEY, JSON.stringify(next));
				set({ favorites: next });
			},
			/** The services the model menu lists for `agent` (Claude Code's, Codex's, pi's; none for another AI). */
			async services(agent: string): Promise<MenuService[]> {
				const kind = get().agents.find((entry) => entry.id === agent)?.kind;
				if (kind === 'claude') {
					const shown = await api.panelModels();
					return shown.providers.map((entry) => ({
						id: entry.id,
						name: entry.name,
						usable: entry.id === 'claude-account' || entry.hasKey,
						models: entry.main ? [{ value: 'default', name: entry.main }, ...(entry.fast && entry.fast !== entry.main ? [{ value: 'haiku', name: t('{fast}（快）', { fast: entry.fast }) }] : [])] : [],
					}));
				}
				if (kind === 'codex' && api.codexServices) {
					const shown = await api.codexServices();
					return [{ id: shown.own.id, name: shown.own.name, usable: true, models: [] }, ...shown.services.map((entry) => ({ id: entry.id, name: entry.name, usable: true, models: entry.choices.map((value) => ({ value, name: value })) }))];
				}
				if (kind === 'pi') return (await api.piModels()).providers.filter((entry) => entry.env).map((entry) => ({ id: entry.id, name: entry.name, usable: entry.hasKey, models: [] }));
				return [];
			},
		},
	};
}
