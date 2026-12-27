import { t } from '@blog/i18n/index.mjs';
import type { AiPanelHost, ChoiceStorage, MenuService, ModelChoice, PanelState } from './panel-types.ts';
import type { ConversationApi } from './conversation-api.ts';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import type { Store } from '../../common/create-store.ts';

export const AGENT_KEY = 'retainnote.ai.agent';
/** Codex as it is set up on this machine (server/ai/ai-services.mjs's OWN): its own login, nothing given. */
export const CODEX_OWN = 'codex-own';
/**
 * The AIs that take the services of 设置 › AI › 服务 (server/ai/ai-services.mjs), and each one's own setting (the id a
 * conversation on it goes by): the Claude account, Codex's own login, pi's ~/.pi, OpenCode's free models.
 */
export const OWN_SETTING: Record<string, string> = { claude: 'claude-account', codex: CODEX_OWN, pi: 'pi-own', opencode: 'opencode-own' };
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
	/** Which of the AIs that take the services `agent` is (null: another). */
	function kindOf(agent: string): string | null {
		const kind = get().agents.find((entry) => entry.id === agent)?.kind;
		return kind && kind in OWN_SETTING ? kind : null;
	}
	/** The service a conversation runs for: its AI's own setting when it names none. */
	function currentService(shown: Conversation): string | null {
		const kind = kindOf(shown.agent.id);
		return shown.serviceId ?? (kind ? OWN_SETTING[kind]! : null);
	}
	/** Whether the AI `agent`'s models are had through the services the menu lists (Claude Code's, Codex's, pi's, OpenCode's). */
	function hasServices(agent: string): boolean {
		return kindOf(agent) !== null;
	}

	/** The model it speaks with now, as the model menu has it (a starred one is the same). */
	function currentChoice(shown: Conversation): ModelChoice | null {
		const model = shown.configOptions.find((option) => option.category === 'model' && option.type === 'select');
		if (!model) return null;
		return { agent: shown.agent.id, provider: hasServices(shown.agent.id) ? currentService(shown) : null, value: String(model.currentValue), name: '' };
	}

	/**
	 * The changes under way, by conversation (another AI or service, another model, any other option): what is said
	 * meanwhile waits for them (panel-state `send`), so that it is answered as the author chose, and a change's answer
	 * (the conversation as it was before) is not taken in after what was said has begun its turn. Each ends with why one
	 * of them failed, null when none did.
	 */
	const changing = new Map<string, Promise<string | null>>();
	/** How many of them have failed, by conversation: for one that waits on something else too, and so may miss it. */
	const failures = new Map<string, number>();
	function changed(id: string, run: (failed: (why: string) => void) => Promise<boolean>): Promise<boolean> {
		let why: string | null = null;
		const going = run((said) => {
			why = said;
			failures.set(id, (failures.get(id) ?? 0) + 1);
		});
		const ended: Promise<string | null> = Promise.all([changing.get(id), going]).then(([before]) => before ?? why);
		changing.set(id, ended);
		void ended.then(() => {
			if (changing.get(id) === ended) changing.delete(id);
		});
		return going;
	}
	let reservations: Promise<unknown> = Promise.resolve();

	/**
	 * A model chosen in the menu: one of the conversation's, set; one of another service (Claude Code's) or another
	 * AI's, the conversation gone on with by it first. Whether it was switched.
	 */
	async function switchTo(choice: ModelChoice): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return false;
		const otherAgent = choice.agent !== shown.agent.id;
		const otherService = choice.provider !== null && choice.provider !== currentService(shown);
		if (shown.pendingModel?.applying) return false;
		if (shown.state === 'running') {
			const model = shown.configOptions.find((option) => option.category === 'model' && option.type === 'select');
			if (shown.groupChat || otherAgent || otherService || !choice.value || !model) {
				host.toast(t('它还在做事：等它做完再换'));
				return false;
			}
			// Serialize clicks. A response to a reservation cannot roll back a newer SSE turn.
			const requested = changed(shown.id, (failed) => reservations.then(async () => {
				const current = get().conversation;
				if (current?.id !== shown.id || current.state !== 'running' || current.agent.id !== shown.agent.id || currentService(current) !== currentService(shown)) return false;
				try {
					const reserved = await api.setConversationOption(shown.id, model.id, choice.value);
					if (get().conversation === current) set({ conversation: reserved });
					if (get().conversation?.id === shown.id) host.toast(reserved.pendingModel ? t('下轮使用 {name}', { name: reserved.pendingModel.name }) : t('已取消下轮换模型'));
					return true;
				} catch (error) {
					const why = error instanceof Error ? error.message : t('没能改');
					failed(why);
					host.toast(why);
					return false;
				}
			}));
			reservations = requested;
			return requested;
		}
		return changed(shown.id, (failed) => switchNow(shown, choice, otherAgent, otherService, failed));
	}

	async function switchNow(shown: Conversation, choice: ModelChoice, otherAgent: boolean, otherService: boolean, failed: (why: string) => void): Promise<boolean> {
		let now = shown;
		if (otherAgent || otherService) {
			set({ switching: true });
			say(t('正在换到 {name}…', { name: choice.name || (get().agents.find((agent) => agent.id === choice.agent)?.name ?? 'AI') }));
			try {
				// The model of the service with it: the AI is started on it (Claude Code and Codex take no other's afterwards).
				const serviced = kindOf(choice.agent) !== null;
				now = await api.switchConversation(shown.id, { ...(otherAgent ? { agent: choice.agent } : {}), ...(otherService ? { provider: choice.provider! } : {}), ...(serviced && otherService && choice.value ? { model: choice.value } : {}) });
			} catch (error) {
				const why = error instanceof Error ? error.message : t('没能换');
				failed(why);
				say(why, true);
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
		if (choice.value && model && model.currentValue !== choice.value) return setNow(model.id, choice.value, failed);
		return true;
	}

	/** An option of the conversation (mode, model, effort) changed; given again to the next conversation with this AI. */
	async function setOption(id: string, value: string): Promise<boolean> {
		const shown = get().conversation;
		return shown ? changed(shown.id, (failed) => setNow(id, value, failed)) : false;
	}

	async function setNow(id: string, value: string, failed: (why: string) => void): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return false;
		const agent = shown.agent.id;
		try {
			const now = await api.setConversationOption(shown.id, id, value);
			if (get().conversation?.id === now.id) set({ conversation: now });
			let chosen: Record<string, string> = {};
			try {
				chosen = JSON.parse(remembered(OPTIONS_KEY(agent)) ?? '{}') as Record<string, string>;
			} catch {
				// Kept wrong: started afresh.
			}
			remember(OPTIONS_KEY(agent), JSON.stringify({ ...chosen, [id]: value }));
			return true;
		} catch (error) {
			const why = error instanceof Error ? error.message : t('没能改');
			failed(why);
			host.toast(why);
			return false;
		}
	}

	return {
		currentService,
		currentChoice,
		hasServices,
		switchTo,
		setOption,
		/** Whether a change to the conversation `id` is under way. */
		isChanging: (id: string): boolean => changing.has(id),
		failures: (id: string): number => failures.get(id) ?? 0,
		/** Resolves once no change to the conversation `id` is under way: with why one of those waited for failed, else null. */
		async settled(id: string): Promise<string | null> {
			let why: string | null = null;
			for (let going = changing.get(id); going; going = changing.get(id)) why = (await going) ?? why;
			return why;
		},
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
				if (current && conversation?.pendingModel) current.value = conversation.pendingModel.value;
				const at = current ? favorites.findIndex((choice) => sameChoice(choice, current)) : -1;
				const next = favorites[(at + step + favorites.length) % favorites.length]!;
				if (current && sameChoice(next, current)) return;
				void switchTo(next).then((switched) => switched && conversation?.state !== 'running' && host.toast(t('换到 {name}', { name: next.name })));
			},
			/** ☆: a model first in the menu, or no longer. */
			toggleFavorite(choice: ModelChoice): void {
				const { favorites } = get();
				const next = favorites.some((entry) => sameChoice(entry, choice)) ? favorites.filter((entry) => !sameChoice(entry, choice)) : [...favorites, choice];
				remember(FAVORITES_KEY, JSON.stringify(next));
				set({ favorites: next });
			},
			/**
			 * The services the model menu lists for `agent` (those of 设置 › AI › 服务 it can use, after its own setting; none
			 * for an AI that takes none).
			 */
			async services(agent: string): Promise<MenuService[]> {
				const kind = kindOf(agent);
				if (!kind) return [];
				const shown = await api.servicesFor(kind as Parameters<typeof api.servicesFor>[0]);
				const own: MenuService[] = shown.own ? [{ id: shown.own.id, name: shown.own.name, usable: true, models: [], own: true }] : [];
				return [...own, ...shown.services.map((entry) => ({ id: entry.id, name: entry.name, usable: true, models: entry.models, logo: entry.logo, own: false }))];
			},
		},
	};
}
