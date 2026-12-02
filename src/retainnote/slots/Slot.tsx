import { Component, Fragment, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ErrorInfo, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { Contribution, Resolved, SlotLook, SlotProps } from '@blog/kernel/slots.ts';
import { showToast } from '../common/toast';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { isBroken, mapItems, mountSlot, ownerOf, reportFailure, slotService, slotsVersion, watchSlots } from './slot-host';

/**
 * A slot drawn by React (`ctx.ui`, @blog/kernel/slots.ts): the RetainNote's own items, each with its stable id
 * (`data-ui-id`), and what plugins and mods put in it, hid or replaced. A mod's item is drawn without React (its
 * `draw(el, props)` into an empty <span>, or a button of its `label`, `icon` and `run`), each in a boundary of its own:
 * one that fails is taken out (its mod turned off, why told: slot-host.ts), the RetainNote's own drawn again in its place,
 * the rest of the slot as it was.
 */

/** What an item of the RetainNote's own puts on its element: its id, for the UI map, a mod, a test. */
export type UiAttrs = { 'data-ui-id': string };

/** An item of the RetainNote's own in a slot: its id, its place (10, 20…), how it is drawn. */
export type BuiltinItem = { id: string; order?: number; render(attrs: UiAttrs): ReactNode };

/** How a slot's added items look: buttons in a row, entries of a menu. */
export type SlotVariant = 'buttons' | 'menu' | 'cards';

/** Draws again as the slots change (an item added, a mod gone). */
export function useSlotsVersion(): number {
	return useSyncExternalStore(watchSlots, slotsVersion, slotsVersion);
}

/** A key that changes as `props` do, cheaply (an answer's text by its length and end, not the whole of it). */
function propsKey(props: SlotProps): string {
	return Object.entries(props)
		.map(([key, value]) => `${key}:${typeof value === 'string' ? `${value.length}:${value.slice(-24)}` : typeof value === 'function' ? 'fn' : typeof value === 'object' && value !== null ? JSON.stringify(value).length : String(value)}`)
		.join('|');
}

/** The look of an item put in: its own (added) or the one it was replaced by. */
const lookOf = (contribution: Contribution): SlotLook => (contribution.kind === 'add' ? contribution.item : contribution.kind === 'replace' ? contribution.look : {});

/**
 * The items of slot `name`: the RetainNote's own (`builtins`) and those put in, in order, as `variant` draws them. The
 * caller's element around them carries `data-slot={name}`.
 */
export function SlotItems({ name, builtins, props = {}, variant = 'buttons' }: { name: string; builtins: readonly BuiltinItem[]; props?: SlotProps; variant?: SlotVariant }) {
	useSlotsVersion();
	const ui = slotService();
	const resolved: Resolved[] = ui ? ui.resolve(name, builtins, props) : builtins.map((builtin, index) => ({ id: builtin.id, order: builtin.order ?? (index + 1) * 10, kind: 'builtin' as const }));
	const map = useRef<ReturnType<typeof mountSlot> | null>(null);
	useEffect(() => {
		map.current = mountSlot(name);
		return () => {
			map.current?.unmount();
			map.current = null;
		};
	}, [name]);
	const ids = resolved.map((item) => `${item.kind}:${item.id}`).join(',');
	useEffect(() => {
		map.current?.update(mapItems(resolved, builtins));
	}, [ids, slotsVersion()]);
	const own = new Map(builtins.map((builtin) => [builtin.id, builtin]));
	return (
		<>
			{resolved.map((item) => {
				const builtin = own.get(item.id);
				const fallback = builtin ? builtin.render({ 'data-ui-id': item.id }) : null;
				if (item.kind === 'builtin') return <Fragment key={item.id}>{fallback}</Fragment>;
				return <Contributed key={`${item.kind}:${item.id}`} slot={name} id={item.id} contribution={item.contribution} props={props} variant={variant} fallback={fallback} />;
			})}
		</>
	);
}

/**
 * One item of the RetainNote's own that a plugin may replace or hide (a step of an AI's work: `ai.step:<tool>`), drawn
 * by `render` unless so; `wrap` puts what a mod draws where the item would be (a row of the timeline).
 */
export function SlotOne({ slot, id, props = {}, render, wrap }: { slot: string; id: string; props?: SlotProps; render(attrs: UiAttrs): ReactNode; wrap(drawn: ReactNode): ReactNode }) {
	const version = useSlotsVersion();
	const ui = slotService();
	const builtin: BuiltinItem = { id, render };
	const resolved: Resolved[] = ui ? ui.resolve(slot, [builtin], props).filter((item) => item.id === id) : [{ id, order: 10, kind: 'builtin' as const }];
	// On the UI map: which of the RetainNote's own (a tool's steps) are on screen, and what became of them.
	const map = useRef<ReturnType<typeof mountSlot> | null>(null);
	useEffect(() => {
		map.current = mountSlot(slot);
		return () => {
			map.current?.unmount();
			map.current = null;
		};
	}, [slot]);
	const kind = resolved[0]?.kind ?? 'hidden';
	useEffect(() => {
		map.current?.update(mapItems(resolved, [builtin]));
	}, [id, kind, version]);
	const own = resolved[0];
	if (!own) return null;
	if (own.kind === 'builtin' || own.kind === 'added') return <>{render({ 'data-ui-id': id })}</>;
	const fallback = render({ 'data-ui-id': id });
	if (isBroken(own.contribution)) return <>{fallback}</>;
	return <>{wrap(<Contributed slot={slot} id={id} contribution={own.contribution} props={props} variant="buttons" fallback={fallback} />)}</>;
}

/**
 * The RetainNote's own items of a slot drawn together, none put in their place (a run of steps folded into one row): on
 * the UI map as they are, so that what may be replaced is seen there.
 */
export function useOnMap(slot: string, ids: readonly string[], state: 'shown' | 'locked' = 'shown'): void {
	const map = useRef<ReturnType<typeof mountSlot> | null>(null);
	useEffect(() => {
		map.current = mountSlot(slot);
		return () => {
			map.current?.unmount();
			map.current = null;
		};
	}, [slot]);
	const key = ids.join(',');
	useEffect(() => {
		map.current?.update(ids.map((id) => ({ id, by: 'retainnote', state })));
	}, [key, state]);
}

/** Where an item failed, for the boundary (React's render) and the item itself (its draw, its run). */
type Failing = { slot: string; id: string; contribution: Contribution };
const fail = ({ slot, id, contribution }: Failing, error: unknown, during: 'draw' | 'run' | 'render') => reportFailure({ contribution, owner: contribution.owner, slot, id, error, during });

/** What failed as React drew it: the RetainNote's own (or nothing) instead. */
class Boundary extends Component<{ failing: Failing; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };

	static getDerivedStateFromError(): { failed: boolean } {
		return { failed: true };
	}

	override componentDidCatch(error: Error, _info: ErrorInfo): void {
		fail(this.props.failing, error, 'render');
	}

	override render(): ReactNode {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

/** An item a plugin or a mod put in (or put in place of another): its button, its entry, what it draws. */
function Contributed({ slot, id, contribution, props, variant, fallback }: { slot: string; id: string; contribution: Contribution; props: SlotProps; variant: SlotVariant; fallback: ReactNode }) {
	if (isBroken(contribution)) return <>{fallback}</>;
	const failing = { slot, id, contribution };
	const look = lookOf(contribution);
	const by = ownerOf(contribution);
	return (
		<Boundary failing={failing} fallback={fallback}>
			{look.draw ? <Drawn failing={failing} draw={look.draw} props={props} by={by} /> : variant === 'menu' ? <MenuEntry failing={failing} look={look} props={props} by={by} /> : variant === 'cards' ? <SlotCard failing={failing} look={look} props={props} by={by} /> : <SlotButton failing={failing} look={look} props={props} by={by} />}
		</Boundary>
	);
}

/** An item's `run`, its error said in red (the item stays) and told to whoever made it. */
function runItem(failing: Failing, look: SlotLook, props: SlotProps): void {
	void Promise.resolve()
		.then(() => look.run?.(props))
		.catch((error: unknown) => {
			showToast(t('{label}：{error}', { label: look.label ?? failing.id, error: error instanceof Error ? error.message : String(error) }), true);
			fail(failing, error, 'run');
		});
}

/** An icon of a plugin's: an SVG, or a character. */
function SlotIcon({ icon }: { icon: string }) {
	if (icon.trimStart().startsWith('<svg')) return <span aria-hidden className="retainnote-slot-icon" dangerouslySetInnerHTML={{ __html: icon }} />;
	return (
		<span aria-hidden className="retainnote-slot-icon is-glyph">
			{icon}
		</span>
	);
}

function SlotButton({ failing, look, props, by }: { failing: Failing; look: SlotLook; props: SlotProps; by: string }) {
	const label = look.label ?? failing.id;
	return (
		<button type="button" className={look.icon ? 'retainnote-slot-button' : 'retainnote-slot-button is-label'} data-ui-id={failing.id} data-mod={by} title={label} aria-label={label} onClick={() => runItem(failing, look, props)}>
			{look.icon ? <SlotIcon icon={look.icon} /> : <span className="retainnote-slot-label">{label}</span>}
		</button>
	);
}

/** A large card (the welcome page's): its icon, its label, a line under it (`hint`). */
function SlotCard({ failing, look, props, by }: { failing: Failing; look: SlotLook; props: SlotProps; by: string }) {
	return (
		<button type="button" className="ai-welcome-card retainnote-slot-card" data-ui-id={failing.id} data-mod={by} onClick={() => runItem(failing, look, props)}>
			{look.icon && <SlotIcon icon={look.icon} />}
			<span className="ai-welcome-card-title">{look.label ?? failing.id}</span>
			{look.hint && <span className="ai-welcome-card-hint">{look.hint}</span>}
		</button>
	);
}

function MenuEntry({ failing, look, props, by }: { failing: Failing; look: SlotLook; props: SlotProps; by: string }) {
	return (
		<DropdownMenuItem data-ui-id={failing.id} data-mod={by} onSelect={() => runItem(failing, look, props)}>
			{look.icon && <SlotIcon icon={look.icon} />}
			{look.label ?? failing.id}
		</DropdownMenuItem>
	);
}

/** What an item draws itself, into an empty <span> (again as its props change); what it returned clears it. */
function Drawn({ failing, draw, props, by }: { failing: Failing; draw: NonNullable<SlotLook['draw']>; props: SlotProps; by: string }) {
	const element = useRef<HTMLSpanElement>(null);
	const latest = useRef(props);
	latest.current = props;
	const key = useMemo(() => propsKey(props), [props]);
	useLayoutEffect(() => {
		const host = element.current;
		if (!host) return;
		let clear: void | (() => void);
		try {
			clear = draw(host, latest.current);
		} catch (error) {
			fail(failing, error, 'draw');
			return;
		}
		return () => {
			try {
				if (typeof clear === 'function') clear();
			} catch (error) {
				console.error(`[ui] ${failing.id}`, error); // i18n-ignore: developer log
			}
			host.replaceChildren();
		};
	}, [draw, key]);
	return <span ref={element} className="retainnote-slot-drawn" data-ui-id={failing.id} data-mod={by} />;
}
