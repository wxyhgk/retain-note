import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Folder, FolderMinus, FolderPlus, Search } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Popover, PopoverAnchor, PopoverContent } from '@retainnote/ui/popover';
import type { ChatLibraryShown } from '../api/library';
import { ROOT_PLACE, dropPlan, folderChoices } from './chat-shelf';
import { applyDrop } from './chat-ui';
import { useActions } from './shell-state';

/** One line of the picker: out of any folder, a folder, or a new one made by the words typed. */
type Choice = { kind: 'out' } | { kind: 'folder'; id: string; path: string } | { kind: 'new'; name: string };

/**
 * 移到…: where conversations (and folders: `folders`) go, as a small finder at their row: the words typed find folders
 * by their path (「课题 / HF 推导」); 移出文件夹; 新建文件夹 with the words typed as its name, those moved put in it. A
 * folder is not offered a place inside itself. `onPicked`: once one is chosen (those chosen in the list let go of).
 */
export function ChatFolderPicker({ ids, folders = [], at, library, onClose, onPicked }: { ids: string[]; folders?: string[]; at: { x: number; y: number }; library: ChatLibraryShown | null; onClose(): void; onPicked?(): void }) {
	const act = useActions();
	const [query, setQuery] = useState('');
	const [index, setIndex] = useState(0);
	const list = useRef<HTMLDivElement>(null);
	const parentOf = (id: string) => library?.folders.find((folder) => folder.id === id)?.parent ?? null;
	const here = new Set([...ids.map((id) => library?.chats[id]?.folder ?? null), ...folders.map(parentOf)]);
	const inOne = [...here].some(Boolean);
	const name = query.trim();
	const count = ids.length + folders.length;
	const choices = useMemo<Choice[]>(() => {
		// Where the folders moved can go: not into themselves (nor deeper than folders go); where they are already, kept.
		const fits = (id: string) => !folders.length || folders.every((folder) => parentOf(folder) === id) || dropPlan(library, { chats: [], folders }, { kind: 'folder', id }) !== null;
		const found: Choice[] = folderChoices(library, query)
			.filter((folder) => fits(folder.id))
			.map((folder) => ({ kind: 'folder', ...folder }));
		const exact = found.some((choice) => choice.kind === 'folder' && choice.path.split(' / ').at(-1) === name);
		return [...(inOne && !name ? [{ kind: 'out' } as Choice] : []), ...found, ...(name && !exact ? [{ kind: 'new', name } as Choice] : [])];
	}, [library, query, inOne, folders.join()]);
	useEffect(() => setIndex(0), [query]);
	// In braces: newer Chromium's scrollIntoView gives a promise, which React would take for the effect's clean-up.
	useEffect(() => {
		list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
	}, [index]);

	async function pick(choice: Choice | undefined): Promise<void> {
		if (!choice) return;
		onClose();
		onPicked?.();
		if (choice.kind === 'out') return void applyDrop(act, library, { chats: ids, folders }, ROOT_PLACE);
		if (choice.kind === 'folder') {
			if (!folders.length) return act.placeChats(ids, { folder: choice.id });
			return void applyDrop(act, library, { chats: ids, folders }, { kind: 'folder', id: choice.id });
		}
		const made = await act.addChatFolder(choice.name, null);
		if (!made) return;
		if (ids.length) await act.placeChats(ids, { folder: made.id });
		for (const folder of folders) await act.changeChatFolder(folder, { parent: made.id, archived: false });
	}

	return (
		<Popover open onOpenChange={(open) => !open && onClose()}>
			<PopoverAnchor asChild>
				<span aria-hidden className="pointer-events-none fixed size-0" style={{ left: at.x, top: at.y }} />
			</PopoverAnchor>
			<PopoverContent id="chat-folder-picker" align="start" sideOffset={2} collisionPadding={8} className="w-64 p-0 text-(length:--retainnote-fs-ui)" onOpenAutoFocus={(event) => event.preventDefault()}>
				<div className="flex h-9 items-center gap-2 border-b px-2.5">
					<Search aria-hidden className="size-3.5 flex-none text-muted-foreground" />
					<input
						autoFocus
						value={query}
						placeholder={count > 1 ? (folders.length ? t('把 {count} 项移到…', { count }) : t('把 {count} 个对话移到…', { count })) : t('移到哪个文件夹…')}
						aria-label={t('找文件夹')}
						className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							if (event.nativeEvent.isComposing) return;
							if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
								event.preventDefault();
								const step = event.key === 'ArrowDown' ? 1 : -1;
								setIndex((was) => (choices.length ? (was + step + choices.length) % choices.length : 0));
							} else if (event.key === 'Enter') {
								event.preventDefault();
								void pick(choices[index]);
							} else if (event.key === 'Escape') {
								event.preventDefault();
								onClose();
							}
						}}
					/>
				</div>
				<div ref={list} role="listbox" aria-label={t('文件夹')} className="max-h-64 overflow-y-auto p-1">
					{choices.map((choice, at) => {
						const active = at === index;
						const line = cn('flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left', active && 'bg-accent');
						const props = { role: 'option', 'aria-selected': active, 'data-active': active ? '' : undefined, onMouseMove: () => setIndex(at), onClick: () => void pick(choice) } as const;
						if (choice.kind === 'out')
							return (
								<button key="out" type="button" className={line} {...props}>
									<FolderMinus aria-hidden className="size-4 flex-none text-muted-foreground" />
									<span className="flex-1 truncate">{folders.length ? t('移到最上层') : t('移出文件夹')}</span>
								</button>
							);
						if (choice.kind === 'new')
							return (
								<button key="new" type="button" className={line} {...props}>
									<FolderPlus aria-hidden className="size-4 flex-none text-muted-foreground" />
									<span className="flex-1 truncate">{t('新建文件夹「{name}」', { name: choice.name })}</span>
								</button>
							);
						const parts = choice.path.split(' / ');
						return (
							<button key={choice.id} type="button" className={line} title={choice.path} data-folder={choice.id} {...props}>
								<Folder aria-hidden className="size-4 flex-none text-muted-foreground" />
								<span className="min-w-0 flex-1 truncate">
									{parts.length > 1 && <span className="text-muted-foreground">{`${parts.slice(0, -1).join(' / ')} / `}</span>}
									{parts.at(-1)}
								</span>
								{here.size === 1 && here.has(choice.id) && <Check aria-hidden className="size-3.5 flex-none text-muted-foreground" />}
							</button>
						);
					})}
					{!name && (
						<p className="flex items-center gap-2 px-2 py-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">
							<FolderPlus aria-hidden className="size-3.5 flex-none" />
							{choices.some((choice) => choice.kind === 'folder') ? t('输入一个新名字，就能新建文件夹') : t('还没有文件夹：输入名字新建一个')}
						</p>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
