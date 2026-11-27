import { dragAndDropFeature, hotkeysCoreFeature, syncDataLoaderFeature, type DragTarget, type ItemInstance } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { useEffect, useMemo, useRef, type MouseEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { outlineParents } from '@blog/editor-kit/blocks/heading-sections.ts';

/**
 * The outline's headings (outline.ts lists them), as a tree on Headless Tree (as the sidebar's conversations are):
 * each heading under the nearest higher one before it. Dragged (as SiYuan's outline), a heading takes its section with
 * it: between two headings, there, at their level (the drag line shows where and how deep); onto one, under it, a level
 * lower. Not in a book (only a window of it is in the editor).
 */

/** A heading listed: its level, its words, whether it is under the outline's first level (drawn smaller). */
export type OutlineItem = { level: number; text: string; child: boolean };

/** Where a dragged heading goes: under `parent` (an item, -1 the top), at `childIndex` among its children (null: after them). */
export type OutlineMove = { dragged: number; parent: number; childIndex: number | null };

const ROOT = 'root';
const keyOf = (index: number) => (index < 0 ? ROOT : `h${index}`);
/** An item's data: its place in the list (an object: Headless Tree takes a falsy one, 0, for none). */
type Entry = { index: number };
const entryOf = (key: string): Entry => ({ index: key === ROOT ? -1 : Number(key.slice(1)) });

/** The move a drop onto `target` is. */
function moveOf(dragged: ItemInstance<Entry>, target: DragTarget<Entry>): OutlineMove {
	return { dragged: dragged.getItemData().index, parent: target.item.getItemData().index, childIndex: 'childIndex' in target ? target.childIndex : null };
}

export function OutlineTree({
	items,
	movable,
	go,
	canMove,
	move,
	menu,
	dragging,
}: {
	items: OutlineItem[];
	/** Whether a heading can be dragged (not in a book). */
	movable: boolean;
	go(index: number): void;
	canMove(move: OutlineMove): boolean;
	move(move: OutlineMove): void;
	/** Its menu (升一级, 降一级), at the pointer. */
	menu(index: number, at: { x: number; y: number }): void;
	/** A drag begun or over (the outline kept open meanwhile). */
	dragging(on: boolean): void;
}) {
	const children = useMemo(() => {
		const parents = outlineParents(items.map((item, index) => ({ pos: index, level: item.level })));
		const found = new Map<string, string[]>([[ROOT, []]]);
		parents.forEach((parent, index) => {
			found.set(keyOf(index), found.get(keyOf(index)) ?? []);
			const list = found.get(keyOf(parent)) ?? [];
			list.push(keyOf(index));
			found.set(keyOf(parent), list);
		});
		return found;
	}, [items]);
	const current = useRef(children);
	current.current = children;
	const expandedItems = useMemo(() => [...children.keys()], [children]);

	const tree = useTree<Entry>({
		rootItemId: ROOT,
		getItemName: (item) => items[item.getItemData().index]?.text ?? '',
		isItemFolder: () => true,
		dataLoader: { getItem: entryOf, getChildren: (key) => current.current.get(key) ?? [] },
		state: { expandedItems },
		setExpandedItems: () => {},
		canReorder: true,
		reorderAreaPercentage: 0.4,
		openOnDropDelay: 0,
		canDrag: (dragged) => movable && dragged.length === 1,
		canDrop: (dragged, target) => dragged.length === 1 && canMove(moveOf(dragged[0]!, target)),
		onDrop: (dragged, target) => {
			if (dragged.length === 1) move(moveOf(dragged[0]!, target));
		},
		createForeignDragObject: (dragged) => ({ format: 'text/plain', data: dragged.map((item) => item.getItemName()).join('\n'), effectAllowed: 'move' }),
		indent: 12,
		features: [syncDataLoaderFeature, hotkeysCoreFeature, dragAndDropFeature],
	});
	const built = useRef<Map<string, string[]> | null>(null);
	if (built.current !== children) {
		built.current = children;
		tree.scheduleRebuildTree();
	}

	const dnd = tree.getState().dnd;
	const isDragging = Boolean(dnd?.draggedItems?.length);
	useEffect(() => {
		dragging(isDragging);
	}, [isDragging]);
	const line = isDragging && dnd?.dragTarget && 'childIndex' in dnd.dragTarget ? tree.getDragLineStyle(0, 0) : null;

	return (
		<div {...tree.getContainerProps(t('页面目录'))} className="outline-tree">
			{tree.getItems().map((instance) => {
				const { index } = instance.getItemData();
				const item = items[index];
				if (!item) return null;
				const props = instance.getProps();
				return (
					<a
						{...props}
						key={instance.getId()}
						href="#"
						className={['outline-item', item.child && 'child', instance.isUnorderedDragTarget() && 'is-drop-into', dnd?.draggedItems?.some((dragged) => dragged.getId() === instance.getId()) && 'is-dragged'].filter(Boolean).join(' ')}
						// Headless Tree lets go of the place 100 ms after a dragleave, which also comes as the pointer crosses into a
						// line's own words (as in ChatList.tsx): the place is worked out anew from the next dragover instead.
						onDragLeave={undefined}
						draggable={movable}
						// Each can take others under it (Headless Tree's folders), but only one with some is open.
						aria-expanded={(children.get(instance.getId())?.length ?? 0) > 0 ? true : undefined}
						onClick={(event: MouseEvent) => {
							event.preventDefault();
							go(index);
						}}
						onContextMenu={(event: MouseEvent) => {
							if (!movable) return;
							event.preventDefault();
							menu(index, { x: event.clientX, y: event.clientY });
						}}
					>
						{item.text}
					</a>
				);
			})}
			{line && <div className="outline-drag-line" style={line} />}
		</div>
	);
}
