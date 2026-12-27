import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Folder, House, MessageCircle, Plus, X } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { Popover, PopoverContent, PopoverTrigger } from '@retainnote/ui/popover';
import { showContextMenu } from '../common/context-menu';
import { keep, kept } from '../common/kept';
import { pageMenu } from '../pages/page-menu';
import { PathIcon } from './CurrentPage';
import { useActions, useShell } from './shell-state';

type Link = { slug: string; title: string };
type Group = { id: string; name: string; links: Link[] };
const storage = 'retainnote.sidebar.groups';

function isGroups(value: unknown): value is Group[] {
	return Array.isArray(value) && value.every(group =>
		typeof group?.id === 'string' && group.id.startsWith('group-') &&
		typeof group.name === 'string' && Array.isArray(group.links) &&
		group.links.every((link: Link) => typeof link?.slug === 'string' && typeof link?.title === 'string'));
}

/** Switching lists never navigates away from the open document. */
export function useSidebarLists() {
	const { view } = useShell();
	const [selected, select] = useState(view === 'chat' ? 'chats' : 'pages');
	const [groups, setGroups] = useState<Group[]>([]);
	useEffect(() => setGroups(kept<Group[]>(storage, [], isGroups)), []);
	useEffect(() => select(view === 'chat' ? 'chats' : 'pages'), [view]);
	const save = (next: Group[]) => {
		keep(storage, next);
		setGroups(next);
	};
	return { selected, select, groups, save, current: groups.find(group => group.id === selected) };
}
type Lists = ReturnType<typeof useSidebarLists>;

export function ListSwitch({ lists }: { lists: Lists }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const selected = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const el = selected.current;
		const host = el?.parentElement;
		if (!el || !host) return;
		const x = el.getBoundingClientRect().left - host.getBoundingClientRect().left;
		if (x < 0) host.scrollLeft += x;
		else if (x + el.offsetWidth > host.clientWidth) host.scrollLeft += x + el.offsetWidth - host.clientWidth;
	}, [lists.selected]);
	const options = [
		{ id: 'pages', name: t('页面'), icon: House },
		{ id: 'chats', name: t('对话'), icon: MessageCircle },
		...lists.groups.map(group => ({ ...group, icon: group.name === t('会议记录') ? CalendarDays : Folder })),
	];
	function create(name: string) {
		const next = name.trim() || t('新分组');
		const existing = lists.groups.find(group => group.name === next);
		const group = existing ?? { id: 'group-' + Date.now().toString(36), name: next, links: [] };
		if (!existing) lists.save([...lists.groups, group]);
		lists.select(group.id);
		setOpen(false);
	}
	return (
		<div className="list-switch">
			<div className="list-switch-options" role="group" aria-label={t('切换侧栏列表')}>
				{options.map(({ id, name, icon: Icon }, index) => (
					<button key={id} type="button" data-list={id} data-tip={name} aria-label={name} aria-pressed={lists.selected === id}
						ref={lists.selected === id ? selected : undefined}
						onClick={() => lists.select(id)}
						onKeyDown={event => {
							if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
							event.preventDefault();
							const at = (index + (event.key === 'ArrowLeft' ? -1 : 1) + options.length) % options.length;
							event.currentTarget.parentElement?.querySelectorAll('button')[at]?.focus();
							lists.select(options[at]!.id);
						}}>
						<Icon aria-hidden />
					</button>
				))}
			</div>
			<Popover open={open} onOpenChange={value => { setOpen(value); setQuery(''); }}>
				<PopoverTrigger asChild>
					<button type="button" id="add-sidebar-group" data-tip={t('添加侧栏分组')} aria-label={t('添加侧栏分组')}><Plus aria-hidden /></button>
				</PopoverTrigger>
				<PopoverContent align="start" className="w-64 max-w-[calc(100vw-2rem)] p-2" aria-label={t('添加侧栏分组')}>
					<form onSubmit={event => { event.preventDefault(); create(query); }} className="grid gap-1">
						<input className="mb-1 h-8 rounded-md border border-input px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" value={query} onChange={event => setQuery(event.target.value)} aria-label={t('分组名称')} placeholder={t('输入分组名称…')} maxLength={40} />
						<button className="flex h-8 items-center gap-2 rounded-sm px-2 text-sm hover:bg-accent" type="submit">
							<Plus className="size-4 shrink-0" aria-hidden /><span className="truncate">{query.trim() || t('空白分组')}</span>
						</button>
						{t('会议记录').includes(query.trim()) && <button type="button" className="flex h-8 items-center gap-2 rounded-sm px-2 text-sm hover:bg-accent" onClick={() => create(t('会议记录'))}>
							<CalendarDays className="size-4" aria-hidden />{t('会议记录')}
						</button>}
					</form>
				</PopoverContent>
			</Popover>
		</div>
	);
}

export function GroupLinks({ lists }: { lists: Lists }) {
	const { slug, title, pageIndex, view } = useShell();
	const act = useActions();
	const group = lists.current;
	if (!group) return null;
	const update = (links: Link[]) => lists.save(lists.groups.map(each => each.id === group.id ? { ...group, links } : each));
	const hasCurrent = group.links.some(link => link.slug === slug);
	return (
		<section className="absolute inset-0 overflow-y-auto px-2 text-sm" aria-label={group.name}>
			<div className="flex h-9 items-center justify-between gap-2 px-2 text-muted-foreground">
				<strong className="truncate text-xs">{group.name}</strong>
				{!group.links.length && <button type="button" className="rounded-sm p-1 hover:bg-accent" aria-label={t('移除空分组')} data-tip={t('移除空分组')} onClick={() => {
					lists.select('pages');
					lists.save(lists.groups.filter(each => each.id !== group.id));
				}}><X className="size-4" /></button>}
			</div>
			{group.links.map(link => {
				const label = (link.slug === slug ? title : pageIndex.get(link.slug)?.title) || link.title;
				const drop = () => update(group.links.filter(each => each !== link));
				const menu = (at: { x: number; y: number } | HTMLElement) => {
					const page = act.pageActions(link.slug);
					const out = { label: t('移出分组'), icon: X, action: drop };
					showContextMenu(page ? pageMenu(page, [out]) : [out], at);
				};
				return <div key={link.slug} className="group flex items-center gap-1 rounded-sm hover:bg-accent" onContextMenu={event => { event.preventDefault(); menu({ x: event.clientX, y: event.clientY }); }}>
					<button type="button" className="flex h-8 min-w-0 flex-1 items-center gap-2 px-2" onClick={() => act.openPage(link.slug)}
						onKeyDown={event => {
							if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
							event.preventDefault();
							menu(event.currentTarget);
						}}>
						<span className="grid size-4 shrink-0 place-items-center text-muted-foreground"><PathIcon icon={pageIndex.get(link.slug)?.icon} database={pageIndex.get(link.slug)?.type === 'database'} /></span><span className="truncate">{label}</span>
					</button>
					<button type="button" className="rounded-xs p-1 text-muted-foreground hover:bg-accent active:bg-(--retainnote-pressed)" aria-label={t('移出分组')} data-tip={t('移出分组')} onClick={drop}><X className="size-4" /></button>
				</div>;
			})}
			<button type="button" disabled={view !== 'editor' || !slug || hasCurrent} className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-muted-foreground enabled:hover:bg-accent disabled:opacity-60" onClick={() => update([...group.links, { slug, title }])}>
				<Plus aria-hidden className="size-4" />{hasCurrent ? t('已添加当前页面') : t('添加当前页面')}
			</button>
		</section>
	);
}
