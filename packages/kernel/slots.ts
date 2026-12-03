import { t } from '@blog/i18n/index.mjs';
import { Context, Service } from './index.mjs';
import { slotList } from './slots-list.mjs';

/**
 * The RetainNote's places, by name, for plugins and 改装 (mods: a plugin an AI or the author writes in the RetainNote's
 * own data, .retainnote-mods/): `ctx.ui`. Each place (a slot) holds the RetainNote's own items, each with a stable id;
 * a plugin adds its own items to a slot, replaces or hides one of the RetainNote's (or another's) by its id, and changes
 * the RetainNote's words (`t()`'s, by the Chinese they are written in). All of it goes with the plugin.
 *
 * Items are drawn without React: `draw(element, props)` fills an element of the RetainNote's (and returns what clears
 * it), or the RetainNote draws a button of `label` and `icon` that calls `run(props)`. The RetainNote draws each slot
 * (src/retainnote/slots/): one that fails as it draws is taken out (a mod's: the mod turned off, why said), the
 * RetainNote's own drawn again in its place.
 *
 *     ctx.ui.add('ai.answer.actions', { id: 'save-note.save', label: '存进笔记', icon: '⤓', run: ({ text }) => … })
 *     ctx.ui.hide('ai.answer.fork')
 *     ctx.ui.replace('ai.step:mods_write', { draw(el, step) { el.textContent = step.title } })
 *     ctx.ui.text('复制', '拷贝')
 */

export class SlotError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SlotError';
	}
}

/** What a slot gives its items: the answer, the conversation, the step… (each slot says what: SLOTS). */
export type SlotProps = Record<string, unknown>;

/** Draws into `element` (an empty <span> where the item goes); what it returns is called when it goes. */
export type SlotDraw = (element: HTMLElement, props: SlotProps) => void | (() => void);

/** How an item looks and what it does: a button (`label`, `icon`, `run`), or drawn by itself (`draw`). */
export type SlotLook = {
	/** Its name: a button's words on hover (and for screen readers), a menu's entry. */
	label?: string;
	/** An SVG or a character; none: the button shows its label. */
	icon?: string;
	/** A line under the label, where the slot draws large cards (the welcome page's). */
	hint?: string;
	/** Clicked (a menu's entry chosen). An error thrown is said in red; the item stays. */
	run?(props: SlotProps): void | Promise<void>;
	/** Drawn by itself instead (not in a menu). An error thrown takes the item, and its mod, out. */
	draw?: SlotDraw;
};

/** An item added to a slot. */
export type SlotItem = SlotLook & {
	/** Unique, `<plugin>.<what>` (lowercase letters, digits, `.`, `-`, `_`). */
	id: string;
	/** Where among the slot's items: the RetainNote's own are 10, 20, 30…; none, after its buttons (1000). */
	order?: number;
	/** Shown only when this says so (given the slot's props). */
	when?(props: SlotProps): boolean;
};

/** A slot of the RetainNote: what it is, what its items are given, the RetainNote's own items in it. */
export type SlotInfo = { name: string; where: string; props: string; builtins: Array<{ id: string; what: string; locked?: boolean }>; menu?: boolean; cards?: boolean; single?: boolean };

/**
 * The slots there are (slots-list.mjs, read by the server too: what the AI is told). `ai.step` is a step of an AI's
 * work (a tool it called), one per tool: its id is `ai.step:<tool>` (`mods_write`, `Read`…), replaced to draw that
 * tool's steps another way.
 */
export const SLOTS: readonly SlotInfo[] = slotList();

/** Where an item added without an `order` goes: after the RetainNote's own buttons (what ends a row, after it). */
export const ADDED_ORDER = 1000;

const ITEM_ID = /^[a-z][a-z0-9_.:-]*$/u;
const STEP_ID = /^ai\.step:[^\s]{1,120}$/u;
const slotsByName = new Map(SLOTS.map((slot) => [slot.name, slot]));
const builtinIds = new Set(SLOTS.flatMap((slot) => slot.builtins.map((builtin) => builtin.id)));
/**
 * The RetainNote's own that no plugin replaces or hides: what asks the author's leave (a mod is written by an AI, which
 * would otherwise give itself the leave it asks).
 */
export const LOCKED_IDS: ReadonlySet<string> = new Set(SLOTS.flatMap((slot) => slot.builtins.filter((builtin) => builtin.locked).map((builtin) => builtin.id)));
const refuseLocked = (id: string) => {
	if (LOCKED_IDS.has(id)) throw new SlotError(t('{id} 是 RetainNote 问作者要不要允许的卡片，锁着：不能换掉、藏起来，也拿不到它的回答；只能用 ctx.styles、ctx.theme 改它的样子', { id }));
};

/** Whether `id` names one of the RetainNote's own items (a step's: `ai.step:<tool>`). */
export const isBuiltinId = (id: string): boolean => builtinIds.has(id) || STEP_ID.test(id);

/** Who registered something: its plugin's fiber (Cordis'), named by the RetainNote (a mod, a plugin) when asked. */
export type Owner = object;

export type Added = { kind: 'add'; slot: string; item: SlotItem; owner: Owner };
export type Replaced = { kind: 'replace'; id: string; look: SlotLook; owner: Owner };
export type Hidden = { kind: 'hide'; id: string; owner: Owner };
export type Worded = { kind: 'text'; source: string; words: string; owner: Owner };
export type Contribution = Added | Replaced | Hidden | Worded;

/**
 * One item of a slot as it is drawn now: the RetainNote's own (`builtin`, drawn by it), one put in its place
 * (`replaced`: its look, whose), or one added. `order` places it.
 */
export type Resolved =
	| { id: string; order: number; kind: 'builtin' }
	| { id: string; order: number; kind: 'replaced'; contribution: Replaced }
	| { id: string; order: number; kind: 'added'; contribution: Added };

/** What goes wrong drawing an item: told to the RetainNote (it turns a mod off, says why). */
export type SlotFailure = { contribution: Contribution; owner: Owner; slot: string; id: string; error: unknown; during: 'draw' | 'run' | 'render' };

function checkLook(look: SlotLook | undefined, what: string): void {
	if (!look || typeof look !== 'object') throw new SlotError(t('{what} 要给 { label, icon, run } 或 { draw }', { what }));
	if (look.draw !== undefined && typeof look.draw !== 'function') throw new SlotError(t('{what} 的 draw 要是函数', { what }));
	if (look.run !== undefined && typeof look.run !== 'function') throw new SlotError(t('{what} 的 run 要是函数', { what }));
	if (look.label !== undefined && typeof look.label !== 'string') throw new SlotError(t('{what} 的 label 要是文字', { what }));
	if (look.icon !== undefined && typeof look.icon !== 'string') throw new SlotError(t('{what} 的 icon 要是 SVG 或一个字', { what }));
	if (!look.draw && !(look.label && look.label.trim())) throw new SlotError(t('{what} 要有 label（按钮的名字）或 draw', { what }));
}

/** `ctx.ui`: the slots' items added, replaced and hidden, and the words changed, by plugins and mods. */
export class Ui extends Service {
	// Kept in objects of their own, never set on `this`: a plugin is given this service as an object made from it (Cordis'
	// for its caller), and what it set on that would be its alone. No #private members for the same reason.
	readonly contributions: Contribution[] = [];
	readonly listeners = new Set<() => void>();
	/** `version`: counted up with each change (what draws a slot draws it again); `failure`: what the RetainNote does when an item fails (a mod turned off, why said), set by it. */
	readonly state: { version: number; failure: ((failure: SlotFailure) => void) | null } = { version: 0, failure: null };

	constructor(ctx: Context) {
		super(ctx, 'ui');
	}

	/** The slots there are, and the RetainNote's own items in each. */
	slots(): readonly SlotInfo[] {
		return SLOTS;
	}

	/** Adds `item` to `slot` until the plugin goes; a wrong slot or a taken id throws at once. */
	add(slot: string, item: SlotItem): () => Promise<void> {
		if (!slotsByName.has(slot)) throw new SlotError(t('没有叫 {slot} 的位置；有：{slots}', { slot, slots: SLOTS.map((entry) => entry.name).join('、') }));
		if (slotsByName.get(slot)!.single) throw new SlotError(t('{slot} 不能加，只能用 replace(id, …) 换掉、hide(id) 藏起其中一样（ai.step 的 id 是 ai.step:<工具名>）', { slot }));
		const id = item?.id;
		if (typeof id !== 'string' || !ITEM_ID.test(id)) throw new SlotError(t('加到位置里的东西要有 id：小写字母开头，只含字母、数字、.、:、- 和 _：{id}', { id: String(id) }));
		if (isBuiltinId(id)) throw new SlotError(t('{id} 是 RetainNote 自己的，换掉它用 replace', { id }));
		if (this.contributions.some((entry) => entry.kind === 'add' && entry.item.id === id)) throw new SlotError(t('已经有 id 是 {id} 的东西了', { id }));
		checkLook(item, id);
		if (slotsByName.get(slot)!.menu && item.draw) throw new SlotError(t('{slot} 是菜单，只能给 label、icon、run', { slot }));
		if (item.when !== undefined && typeof item.when !== 'function') throw new SlotError(t('{id} 的 when 要是函数', { id }));
		return this.keep({ kind: 'add', slot, item, owner: this.ctx.fiber }, `ui.add(${slot}, ${id})`);
	}

	/** Draws the item `id` (the RetainNote's own, or another's) as `look` until the plugin goes; the last one asked wins. */
	replace(id: string, look: SlotLook): () => Promise<void> {
		if (typeof id !== 'string' || !(ITEM_ID.test(id) || STEP_ID.test(id))) throw new SlotError(t('要换掉的 id 不对：{id}', { id: String(id) }));
		if (id.startsWith('ai.') && !isBuiltinId(id)) throw new SlotError(t('RetainNote 没有 id 是 {id} 的东西；有：{ids}', { id, ids: [...builtinIds].join('、') }));
		refuseLocked(id);
		checkLook(look, id);
		return this.keep({ kind: 'replace', id, look, owner: this.ctx.fiber }, `ui.replace(${id})`);
	}

	/** Hides the item `id` (the RetainNote's own, or another's) until the plugin goes. */
	hide(id: string): () => Promise<void> {
		if (typeof id !== 'string' || !(ITEM_ID.test(id) || STEP_ID.test(id))) throw new SlotError(t('要藏起来的 id 不对：{id}', { id: String(id) }));
		if (id.startsWith('ai.') && !isBuiltinId(id)) throw new SlotError(t('RetainNote 没有 id 是 {id} 的东西；有：{ids}', { id, ids: [...builtinIds].join('、') }));
		refuseLocked(id);
		return this.keep({ kind: 'hide', id, owner: this.ctx.fiber }, `ui.hide(${id})`);
	}

	/**
	 * Says `words` wherever the RetainNote says `source` (the Chinese its code writes, `t('复制')`: `复制`) until the plugin
	 * goes; `{name}`s in it are filled as in the source. Drawn again at once in the slots, elsewhere as it is next drawn.
	 */
	text(source: string, words: string): () => Promise<void> {
		if (typeof source !== 'string' || !source.trim()) throw new SlotError(t('要换的字要是一段非空的文字'));
		if (typeof words !== 'string') throw new SlotError(t('换成的字要是文字：{source}', { source }));
		return this.keep({ kind: 'text', source, words, owner: this.ctx.fiber }, `ui.text(${source})`);
	}

	/** Several words at once: `{ 复制: '拷贝', … }`. */
	texts(words: Record<string, string>): () => Promise<void> {
		const undo = Object.entries(words ?? {}).map(([source, said]) => this.text(source, said));
		return async () => {
			for (const each of undo) await each();
		};
	}

	/** The words changed now: the last asked of each wins. */
	words(): Map<string, string> {
		const found = new Map<string, string>();
		for (const entry of this.contributions) if (entry.kind === 'text') found.set(entry.source, entry.words);
		return found;
	}

	/** Whether `id` is hidden now, and by whom. */
	hiddenBy(id: string): Hidden | null {
		return (this.contributions.findLast((entry) => entry.kind === 'hide' && entry.id === id) as Hidden | undefined) ?? null;
	}

	/** What draws `id` in its place now (the last asked), if anything. */
	replacementOf(id: string): Replaced | null {
		return (this.contributions.findLast((entry) => entry.kind === 'replace' && entry.id === id) as Replaced | undefined) ?? null;
	}

	/**
	 * The items of `slot` as they are drawn now, in order: its own (`builtins`, the RetainNote's, in their order: 10, 20,
	 * 30… unless said), each hidden, replaced or itself, then those added, where their `order` puts them.
	 */
	resolve(slot: string, builtins: ReadonlyArray<{ id: string; order?: number }>, props: SlotProps = {}): Resolved[] {
		const shown: Resolved[] = [];
		builtins.forEach((builtin, index) => {
			const order = builtin.order ?? (index + 1) * 10;
			if (this.hiddenBy(builtin.id)) return;
			const replaced = this.replacementOf(builtin.id);
			shown.push(replaced ? { id: builtin.id, order, kind: 'replaced', contribution: replaced } : { id: builtin.id, order, kind: 'builtin' });
		});
		for (const entry of this.contributions) {
			if (entry.kind !== 'add' || entry.slot !== slot) continue;
			if (this.hiddenBy(entry.item.id)) continue;
			let wanted = true;
			try {
				wanted = entry.item.when ? entry.item.when(props) !== false : true;
			} catch (error) {
				this.fail({ contribution: entry, owner: entry.owner, slot, id: entry.item.id, error, during: 'render' });
				wanted = false;
			}
			if (!wanted) continue;
			const replaced = this.replacementOf(entry.item.id);
			const order = typeof entry.item.order === 'number' && Number.isFinite(entry.item.order) ? entry.item.order : ADDED_ORDER;
			shown.push(replaced ? { id: entry.item.id, order, kind: 'replaced', contribution: replaced } : { id: entry.item.id, order, kind: 'added', contribution: entry });
		}
		// Stable: the same order kept as they came.
		return shown.map((item, at) => ({ item, at })).sort((a, b) => a.item.order - b.item.order || a.at - b.at).map(({ item }) => item);
	}

	/** An item failed: said to the RetainNote (which takes its mod out). */
	fail(failure: SlotFailure): void {
		try {
			this.state.failure?.(failure);
		} catch (error) {
			console.error('[ui]', error);
		}
	}

	/** Calls `listener` whenever what is in the slots changes; returns how to stop. */
	watch(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Keeps `contribution` until its plugin goes. */
	protected keep(contribution: Contribution, label: string): () => Promise<void> {
		return this.ctx.effect(() => {
			this.contributions.push(contribution);
			this.changed();
			return () => {
				const index = this.contributions.indexOf(contribution);
				if (index >= 0) this.contributions.splice(index, 1);
				this.changed();
			};
		}, label);
	}

	protected changed(): void {
		this.state.version += 1;
		for (const listener of this.listeners) {
			try {
				listener();
			} catch (error) {
				console.error('[ui]', error);
			}
		}
	}
}

declare module '@deepseek-ai/cordis' {
	interface Context {
		ui: Ui;
	}
}
