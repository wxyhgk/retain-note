import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';

import { ArrowUpToLine, Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, Columns2, Copy, Ellipsis, FilePlus2, FileText, FolderInput, GitCommitHorizontal, Merge, PencilLine, Plus, Star, SquareArrowOutUpRight, Table2, Trash2, X } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import {
	showContextMenu,
	type MenuItem,
	isFolded as foldedIn,
	within,
	PAGE_DRAG_TYPE as DRAGGED_TYPE,
	PAGES_DRAG_TYPE,
	blockDropOn,
	arriveNew,
	NameInput,
} from './PageTree.host';
import type { ArticleSummary } from '../../types';
import type { TreeActions, TreeState } from './tree-state';

/** Where on a page what is dragged is let go of: just above it, under it, just below it. */
type DropZone = 'before' | 'into' | 'after';

/** A page being dragged, and the pages that go with it (the pages chosen, when it is one of them). */
type Drag = { slug: string; group: string[] };

/** How long a page dragged rests on a folded one before that one unfolds, to be put among the pages under it (ms). */
const UNFOLD_MS = 700;

/** How many pages are under `slug`, all the way down (a database's rows too). */
function countUnder(state: TreeState, slug: string): number {
	return (state.tree.children.get(slug) ?? []).reduce((total, child) => total + 1 + countUnder(state, child.slug), 0);
}

/** A draft stays in the tree until explicitly confirmed. Clicking elsewhere never creates a page. */
function NewChild({ depth, save, close }: { depth: number; save(title: string): Promise<string | null>; close(slug: string | null, focus: boolean): void }) {
	const [title, setTitle] = useState('');
	const [saving, setSaving] = useState(false);
	const field = useRef<HTMLInputElement>(null);
	const busy = useRef(false);

	async function confirm() {
		const input = field.current;
		if (!input || busy.current || !title.trim()) return;
		busy.current = true;
		setSaving(true);
		const slug = await save(title.trim());
		if (!input.isConnected) return;
		const focused = Boolean(input.parentElement?.contains(document.activeElement));
		if (slug) {
			close(slug, focused);
			return;
		}
		busy.current = false;
		setSaving(false);
		if (focused) input.focus();
	}

	return (
		<div
			className="page-child-draft"
			style={{ '--depth': String(depth) } as CSSProperties}
			aria-busy={saving}
			onBlur={(event) => {
				if (!busy.current && !event.currentTarget.contains(event.relatedTarget)) close(null, false);
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.nativeEvent.isComposing || event.keyCode === 229) return;
				if (event.key === 'Escape' && !busy.current) {
					event.preventDefault();
					close(null, true);
				} else if (event.key === 'Enter' && event.target === field.current) {
					event.preventDefault();
					void confirm();
				}
			}}
		>
			<input
				autoFocus
				ref={field}
				className="page-rename"
				aria-label={t('子页面标题')}
				placeholder={t('子页面标题')}
				readOnly={saving}
				value={title}
				onChange={(event) => setTitle(event.target.value)}
			/>
			<button type="button" aria-label={t('创建子页面')} aria-disabled={saving || !title.trim()} onMouseDown={(event) => event.preventDefault()} onClick={() => void confirm()}>
				<Check aria-hidden />
			</button>
			<button type="button" aria-label={t('取消')} aria-disabled={saving} onMouseDown={(event) => event.preventDefault()} onClick={() => !busy.current && close(null, true)}>
				<X aria-hidden />
			</button>
		</div>
	);
}

type RowProps = {
	article: ArticleSummary;
	deferActions: boolean;
	depth: number;
	state: TreeState;
	actions: TreeActions;
	drag: Drag | null;
	setDrag(drag: Drag | null): void;
	drop: { slug: string; zone: DropZone } | null;
	setDrop(drop: { slug: string; zone: DropZone } | null): void;
	/** Over a page that takes it: not the room below the pages. */
	overPage(): void;
};

/**
 * Whether a row (and the rows under it) would be drawn as it is: another page opened changes only the rows of the page
 * open before and the one open now, and those they are under (marked folded with it in them); a click in the list drew
 * every row again (SiYuan only moves its mark).
 */
function sameRow(before: RowProps, after: RowProps): boolean {
	if (before.deferActions !== after.deferActions) return false;
	if (before.article !== after.article || before.depth !== after.depth || before.actions !== after.actions || before.drag !== after.drag || before.drop !== after.drop || before.overPage !== after.overPage) return false;
	const [was, is] = [before.state, after.state];
	if (was === is) return true;
	if (was.articles !== is.articles || was.tree !== is.tree || was.folded !== is.folded || was.opened !== is.opened || was.chosen !== is.chosen || was.git !== is.git) return false;
	const slug = after.article.slug;
	return !(was.selected && within(is.articles, was.selected, slug)) && !(is.selected && within(is.articles, is.selected, slug));
}

const Row = memo(function Row({ article, deferActions, depth, state, actions, drag, setDrag, drop, setDrop, overPage }: RowProps) {
	const { host } = actions;
	const { tree, folded, opened, chosen, git, articles } = state;
	const active = article.slug === state.selected;
	const under = tree.children.get(article.slug) ?? [];
	// A database's rows folded till unfolded.
	const isFolded = foldedIn(article, folded, opened);
	const isDatabase = article.type === 'database';
	// Folded with the page open somewhere under it: marked so, the open page being where it is.
	const holdsOpen = isFolded && under.length > 0 && Boolean(state.selected) && state.selected !== article.slug && within(articles, state.selected!, article.slug);
	const uncommitted = git?.changed[article.slug];
	const committable = Boolean(git?.available && (uncommitted || git.vanished.length));
	// From Ramet: packages/web/src/PageTree.tsx (renamingId, rename-input; AGPL). Its title typed in place (double-click,
	// F2, 重命名): Enter or leaving keeps it, Esc gives it up. Kept as a title typed in its header is (host.rename:
	// wiring/pages.ts retitle).
	const [naming, setNaming] = useState(false);
	const [visited, setVisited] = useState(false);
	const reveal = deferActions && !visited ? () => setVisited(true) : undefined;
	const [adding, setAdding] = useState(false);
	// No pages under it, and unfolded all the same: it says so (as Notion's), for as long as the row is there.
	const [saysNone, setSaysNone] = useState(false);
	const showsNone = saysNone && !under.length;
	const hasToggle = under.length > 0 || !deferActions || visited || active;
	const createInline = !isDatabase && host.createChildInTree;
	const canFoldBranch = typeof actions.setBranchFolded === 'function' && under.some((child) => tree.children.has(child.slug));
	const rename = host.rename;
	const startNaming = () => rename && setNaming(true);
	function named(title: string | null): void {
		setNaming(false);
		const typed = title?.trim() ?? '';
		if (rename && typed && (typed !== article.title || article.untitled)) rename(article, typed);
		// Given up or kept from the keys: the keys back on its row (not when another place was clicked: that one has them).
		requestAnimationFrame(() => {
			if (document.activeElement === document.body || !document.activeElement) actions.focusRow(article.slug);
		});
	}

	/** What can be done to it (or, one of several chosen, to them all), from the right button, the menu key or ⋯. */
	function menu(at: { x: number; y: number } | HTMLElement): void {
		if (chosen.size > 1 && chosen.has(article.slug)) {
			const group = actions.topmost(chosen);
			const pages = group.map((slug) => articles.find((entry) => entry.slug === slug)!).filter(Boolean);
			showContextMenu([
				{ label: t('移到…（{count} 篇）', { count: group.length }), icon: FolderInput, action: () => host.moveTo(group) },
				{ label: t('移到最上层'), icon: ArrowUpToLine, action: () => host.move(group, '') },
				'separator',
				{ label: t('移到回收站（{count} 篇）', { count: group.length }), danger: true, icon: Trash2, action: () => host.removeMany(pages) },
			], at);
			return;
		}
		const items: MenuItem[] = [
			...(host.openInNewTab ? [{ label: t('在新标签页打开'), icon: SquareArrowOutUpRight, action: () => host.openInNewTab!(article.slug) }] : []),
			...(host.openBeside ? [{ label: t('在旁边打开'), icon: Columns2, action: () => host.openBeside!(article.slug) }, 'separator' as const] : []),
			...(committable ? [{ label: t('提交到 git…'), icon: GitCommitHorizontal, action: () => host.commit(article) }, 'separator' as const] : []),
			...(rename ? [{ label: t('重命名'), icon: PencilLine, hint: 'F2', action: startNaming }] : []),
			{ label: isDatabase ? t('新建一行') : t('在下面新建页面'), icon: Plus, action: () => host.createChild(article) },
			...(createInline ? [{ label: t('在侧栏新建子页面'), icon: FilePlus2, hint: 'Insert', action: () => setAdding(true) }] : []),
			...(host.createDatabase && !isDatabase ? [{ label: t('在下面新建数据库'), icon: Table2, action: () => host.createDatabase!(article) }] : []),
			...(canFoldBranch ? [
				{ label: t('展开所有下级'), icon: ChevronsUpDown, action: () => actions.setBranchFolded(article.slug, false) },
				{ label: t('收起所有下级'), icon: ChevronsDownUp, action: () => actions.setBranchFolded(article.slug, true) },
			] : []),
			...(host.toggleFavorite ? [{ label: host.isFavorite?.(article.slug) ? t('移出常用') : t('加入常用'), icon: Star, action: () => host.toggleFavorite!(article.slug) }] : []),
			{ label: t('移到…'), icon: FolderInput, action: () => host.moveTo([article.slug]) },
			...(article.parent ? [{ label: t('移到最上层'), icon: ArrowUpToLine, action: () => host.move([article.slug], '') }, { label: t('并入上级页面…'), icon: Merge, action: () => host.merge(article) }] : []),
			'separator',
			{ label: t('复制一份'), icon: Copy, action: () => host.duplicate(article) },
			'separator',
			{ label: t('移到回收站'), danger: true, icon: Trash2, action: () => host.remove(article) },
		];
		showContextMenu(items, at);
	}

	function keyDown(event: KeyboardEvent<HTMLButtonElement>): void {
		if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
			event.preventDefault();
			menu(event.currentTarget);
			return;
		}
		if (event.key === 'F2' && rename && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
			event.preventDefault();
			startNaming();
			return;
		}
		if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
		// The tree from the keyboard (as SiYuan has it): ↑↓ from page to page, → unfolds (or goes in), ← folds (or goes up
		// to the page it is under), ⌫ deletes.
		if (event.key === 'Insert' && createInline) {
			setAdding(true);
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			const rows = [...document.querySelectorAll<HTMLElement>('#article-list .page-row')];
			rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
		} else if (event.key === 'ArrowRight') {
			if (!under.length) setSaysNone(true);
			else if (isFolded) actions.setFolded(article.slug, false);
			else actions.focusRow(under[0]!.slug);
		} else if (event.key === 'ArrowLeft') {
			const up = tree.placedUnder(article);
			if (showsNone) setSaysNone(false);
			else if (under.length && !isFolded) actions.setFolded(article.slug, true);
			else if (up) actions.focusRow(up);
			else return;
		} else if (event.key === 'Backspace' || event.key === 'Delete') {
			if (chosen.size > 1 && chosen.has(article.slug)) host.removeMany(actions.topmost(chosen).map((slug) => articles.find((entry) => entry.slug === slug)!).filter(Boolean));
			else host.remove(article);
		} else if (event.key === 'Escape' && chosen.size) {
			actions.unchoose();
		} else return;
		event.preventDefault();
	}

	// Where on the page it is let go of says where it goes (as SiYuan has it): its top quarter, just above it (under the
	// same page); its bottom quarter, just below; between, under it.
	function zoneAt(event: DragEvent<HTMLElement>): DropZone | null {
		if (!drag || drag.group.some((slug) => within(articles, article.slug, slug))) return null;
		const box = event.currentTarget.getBoundingClientRect();
		const at = box.height ? (event.clientY - box.top) / box.height : 0.5;
		const zone: DropZone = at < 0.25 ? 'before' : at > 0.75 ? 'after' : 'into';
		const page = articles.find((entry) => entry.slug === drag.slug);
		// Into the page it is under already: nothing to do.
		if (zone === 'into' && drag.group.length === 1 && page?.parent === article.slug) return null;
		return zone;
	}

	const marked = drop?.slug === article.slug ? ` is-drop-${drop.zone}` : '';
	return (
		<div className="page-branch">
			<div
				className={`page-item${active ? ' active' : ''}${chosen.has(article.slug) ? ' is-chosen' : ''}${under.length ? ' has-children' : ''}${hasToggle ? ' has-toggle' : ''}${isDatabase ? ' is-database' : ''}${holdsOpen ? ' holds-open' : ''}${naming ? ' is-naming' : ''}${marked}`}
				data-slug={article.slug}
				onPointerEnter={reveal}
				onFocusCapture={reveal}
				data-draft={article.draft !== false ? '' : undefined}
				style={{ '--depth': String(depth) } as CSSProperties}
				// Not while its title is typed: the words in the field are selected by dragging.
				draggable={!naming}
				onDragStart={(event) => {
					const several = chosen.has(article.slug) && chosen.size > 1;
					setDrag({ slug: article.slug, group: several ? actions.topmost(chosen) : [article.slug] });
					event.dataTransfer.setData(DRAGGED_TYPE, article.slug);
					// All those chosen (not only the topmost: the page open, chosen with them by the first ⌘-click, may be
					// the one they are under), for a database they are dropped into (database-drop.ts), which picks.
					event.dataTransfer.setData(PAGES_DRAG_TYPE, JSON.stringify(several ? actions.inOrder(chosen) : [article.slug]));
					event.dataTransfer.effectAllowed = 'move';
				}}
				onDragEnd={() => {
					setDrag(null);
					setDrop(null);
				}}
				onDragOver={(event) => {
					// Blocks of the open page dragged here (not a page of the list): into this page, the whole row marked.
					if (!drag) {
						if (!blockDropOn(article.slug)) return;
						event.preventDefault();
						event.stopPropagation();
						event.dataTransfer.dropEffect = 'move';
						overPage();
						if (drop?.slug !== article.slug || drop.zone !== 'into') setDrop({ slug: article.slug, zone: 'into' });
						return;
					}
					const zone = zoneAt(event);
					if (!zone) return;
					event.preventDefault();
					event.stopPropagation();
					overPage();
					if (drop?.slug !== article.slug || drop.zone !== zone) setDrop({ slug: article.slug, zone });
				}}
				onDragLeave={(event) => {
					if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
						if (drop?.slug === article.slug) setDrop(null);
					}
				}}
				onDrop={(event) => {
					setDrop(null);
					if (!drag) {
						const into = blockDropOn(article.slug);
						if (!into) return;
						event.preventDefault();
						event.stopPropagation();
						into();
						return;
					}
					const zone = zoneAt(event);
					if (!zone || !drag) return;
					event.preventDefault();
					event.stopPropagation();
					const group = drag.group;
					setDrag(null);
					actions.unchoose();
					if (zone === 'into') host.move(group, article.slug);
					else host.move(group, tree.placedUnder(article), { [zone]: article.slug });
				}}
			>
				{/* The pages under it: shown or folded by the triangle beside it. */}
				{under.length ? (
					<button
						type="button"
						className="page-toggle"
						aria-label={
							isDatabase
								? isFolded
									? t('展开「{title}」的行', { title: article.title })
									: t('收起「{title}」的行', { title: article.title })
								: isFolded
									? t('展开「{title}」下面的页面', { title: article.title })
									: t('收起「{title}」下面的页面', { title: article.title })
						}
						aria-expanded={!isFolded}
						title={canFoldBranch ? t('按住 Alt 点击可同时展开或收起所有下级') : undefined}
						onClick={(event) => {
							if (canFoldBranch && event.altKey) actions.setBranchFolded(article.slug, !isFolded);
							else actions.setFolded(article.slug, !isFolded);
						}}
					>
						<ChevronRight aria-hidden />
					</button>
				) : hasToggle ? (
					// Not a stop for Tab: → on the row unfolds it.
					<button
						type="button"
						className="page-toggle"
						tabIndex={-1}
						aria-label={showsNone ? t('收起「{title}」', { title: article.title }) : t('展开「{title}」', { title: article.title })}
						aria-expanded={showsNone}
						onClick={() => setSaysNone(!showsNone)}
					>
						<ChevronRight aria-hidden />
					</button>
				) : (
					<button type="button" className="page-toggle" tabIndex={-1} aria-hidden disabled />
				)}
				{naming ? (
					<div className={`page-row is-naming${active ? ' active' : ''}`}>
						<span className={`page-icon${article.icon ? ' is-emoji' : ''}`}>{article.icon || (isDatabase ? <Table2 aria-hidden /> : <FileText aria-hidden />)}</span>
						<NameInput initial={article.untitled ? '' : article.title} label={t('页面的新标题')} className="page-rename" onDone={named} />
					</div>
				) : (
				<button
					type="button"
					className={`page-row${active ? ' active' : ''}`}
					aria-current={active ? 'page' : 'false'}
					aria-keyshortcuts={[rename && 'F2', createInline && 'Insert', 'Shift+F10'].filter(Boolean).join(' ')}
					onClick={(event: MouseEvent) => {
						// The second click of a double-click (which names it): the page opened by the first already.
						if (event.detail > 1) return;
						if (actions.choose(article.slug, event)) return;
						actions.open(article.slug);
					}}
					// The middle button, as on a browser's link: in a tab of its own.
					onMouseDown={(event) => event.button === 1 && event.preventDefault()}
					onAuxClick={(event) => event.button === 1 && actions.host.openInNewTab?.(article.slug)}
					onDoubleClick={(event: MouseEvent) => {
						if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
						startNaming();
					}}
					onContextMenu={(event) => {
						event.preventDefault();
						menu({ x: event.clientX, y: event.clientY });
					}}
					onKeyDown={keyDown}
				>
					<span className={`page-icon${article.icon ? ' is-emoji' : ''}`}>{article.icon || (isDatabase ? <Table2 aria-hidden /> : <FileText aria-hidden />)}</span>
					<span className="page-title" title={article.draft !== false ? t('{title}（草稿，尚未发布）', { title: article.title }) : article.title}>
						{article.title}
					</span>
					{/* Folded: how many pages are under it, beside its title; a database's rows, as its table counts them. */}
					{under.length > 0 && isFolded && (
						<span className="page-count" title={isDatabase ? t('{count} 行', { count: under.length }) : t('下面有 {count} 个页面', { count: countUnder(state, article.slug) })}>
							{isDatabase ? under.length : countUnder(state, article.slug)}
						</span>
					)}
					{uncommitted && (
						<span className={`page-git is-${uncommitted}`} title={uncommitted === 'new' ? t('新页面，还没提交到 git') : t('有改动还没提交到 git')}>
							●
						</span>
					)}
				</button>
				)}
				{/* Keep the row and fold target present for keyboard navigation, find and drag.
				    A large desktop tree has thousands of hidden buttons and SVGs. Mount
				    them on first interaction, before the user tabs into the actions. */}
				{(!deferActions || visited || active) && <>
				{/* ＋ then ⋯, as Notion's rows have them; a title is changed from ⋯, with a double-click or F2. */}
				<button
					type="button"
					className="page-add"
					title={isDatabase ? t('新建一行') : createInline ? t('在下面新建页面，按住 Shift 点击可在侧栏新建') : t('在下面新建页面')}
					aria-label={isDatabase ? t('在「{title}」中新建一行', { title: article.title }) : t('在「{title}」下面新建页面', { title: article.title })}
					onClick={(event) => {
						if (createInline && event.shiftKey) setAdding(true);
						else host.createChild(article);
					}}
				>
					<Plus aria-hidden />
				</button>
				<button type="button" className="page-more" title={t('更多操作')} aria-label={t('{title} 的更多操作', { title: article.title })} onClick={(event) => menu(event.currentTarget)}>
					<Ellipsis aria-hidden />
				</button>
				</>}
			</div>
			{adding && createInline && (
				<NewChild
					depth={depth + 1}
					save={(title) => createInline(article, title)}
					close={(slug, focus) => {
						setAdding(false);
						if (!focus) return;
						if (slug && isFolded) actions.setFolded(article.slug, false);
						actions.focusRow(slug || article.slug);
					}}
				/>
			)}
			{showsNone && !adding && <p className="page-none" style={{ '--depth': String(depth + 1) } as CSSProperties}>{isDatabase ? t('还没有行') : t('里面没有页面')}</p>}
			{!isFolded && under.map((child) => <Row key={child.slug} article={child} deferActions={deferActions} depth={depth + 1} state={state} actions={actions} drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} overPage={overPage} />)}
		</div>
	);
}, sameRow);

/**
 * The pages in the left column, as a tree: each opened by a click, chosen with ⌘ or ⇧ to move or delete together,
 * dragged above, into or below another, folded, gone through from the keyboard; its menu from the right button. `root`
 * is the element it is drawn in (#article-list), marked while a page is dragged.
 */
export function PageTree({ live, actions, root }: { live: TreeState; actions: TreeActions; root: HTMLElement }) {
	const [drag, setDrag] = useState<Drag | null>(null);
	const [drop, setDrop] = useState<{ slug: string; zone: DropZone } | null>(null);
	const [dropTop, setDropTop] = useState(false);
	// What changes while a page is dragged waits for the drop: the page moved from under the pointer would end the drag.
	// Not what is folded: a page rested on unfolds (below), and the one dragged stays in the list.
	const kept = useRef(live);
	if (!drag) kept.current = live;
	else if (kept.current.folded !== live.folded || kept.current.opened !== live.opened) kept.current = { ...kept.current, folded: live.folded, opened: live.opened };
	const state = kept.current;
	// Rested on, a folded page unfolds. Not a database: its rows have the table's order, nothing is put among them here.
	const resting = drop?.zone === 'into' ? state.articles.find((article) => article.slug === drop.slug) : undefined;
	const unfolds = resting && resting.type !== 'database' && state.tree.children.has(resting.slug) && foldedIn(resting, state.folded, state.opened) ? resting.slug : null;
	useEffect(() => {
		if (!unfolds) return;
		const timer = window.setTimeout(() => actions.setFolded(unfolds, false, true), UNFOLD_MS);
		return () => window.clearTimeout(timer);
	}, [unfolds, actions]);
	const [pointer] = useState(() => window.matchMedia('(hover: hover) and (pointer: fine)'));
	const [hover, setHover] = useState(pointer.matches);
	useEffect(() => {
		const update = () => setHover(pointer.matches);
		pointer.addEventListener('change', update);
		return () => pointer.removeEventListener('change', update);
	}, [pointer]);
	const deferActions = hover && state.articles.length > 150;
	// The same each draw: the rows are drawn again only when what they show changes (sameRow).
	const overPage = useCallback(() => setDropTop(false), []);
	// A page come since the list was drawn (made, moved here, its parent unfolded): its row rising in (ui/arrive.ts).
	const rowsSeen = useRef<Set<string> | null>(null);
	useLayoutEffect(() => {
		// Before the first list arrives, an empty tree is not a previous render.
		// Otherwise every existing page gets its own entrance animation at startup.
		if (state.read) arriveNew(root, '.page-item > .page-row', (row) => row.parentElement?.dataset.slug, rowsSeen);
	}, [root, state.read, state.tree, state.folded, state.opened]);

	// Blocks dragged over a page and let go of elsewhere (or the drag given up): no page left marked.
	useEffect(() => {
		const over = () => {
			if (!drag) setDrop(null);
		};
		document.addEventListener('dragend', over, true);
		document.addEventListener('drop', over, true);
		return () => {
			document.removeEventListener('dragend', over, true);
			document.removeEventListener('drop', over, true);
		};
	}, [drag]);
	useEffect(() => {
		root.classList.toggle('is-dragging-page', Boolean(drag));
		root.classList.toggle('is-drop-top', dropTop);
	}, [drag, dropTop]);
	// The room below the pages: a page dropped there goes to the top. Listened to on the list itself, where React hears
	// the pages' too (first): one a page took (its default prevented) is that page's.
	useEffect(() => {
		const toTop = () => {
			const page = state.articles.find((article) => article.slug === drag?.slug);
			return Boolean(drag && (page?.parent || drag.group.length > 1));
		};
		const over = (event: globalThis.DragEvent) => {
			if (event.defaultPrevented || !toTop()) return;
			event.preventDefault();
			setDropTop(true);
		};
		const leave = (event: globalThis.DragEvent) => {
			if (!(event.relatedTarget instanceof Node) || !root.contains(event.relatedTarget)) setDropTop(false);
		};
		const dropped = (event: globalThis.DragEvent) => {
			setDropTop(false);
			if (event.defaultPrevented || !toTop() || !drag) return;
			event.preventDefault();
			const group = drag.group;
			setDrag(null);
			actions.unchoose();
			actions.host.move(group, '');
		};
		root.addEventListener('dragover', over);
		root.addEventListener('dragleave', leave);
		root.addEventListener('drop', dropped);
		return () => {
			root.removeEventListener('dragover', over);
			root.removeEventListener('dragleave', leave);
			root.removeEventListener('drop', dropped);
		};
	}, [drag, state.articles]);

	if (!state.articles.length) return state.read ? <p className="article-list-empty">{t('还没有页面。点击 ＋ 创建第一篇笔记。')}</p> : null;
	return (
		<div className={state.articles.length > 150 ? 'page-list is-long' : 'page-list'}>
			{state.tree.roots.map((article) => (
				<Row key={article.slug} article={article} deferActions={deferActions} depth={0} state={state} actions={actions} drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} overPage={overPage} />
			))}
		</div>
	);
}
