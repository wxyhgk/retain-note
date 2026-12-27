import { useRef, type RefObject } from 'react';
import { Archive, AtSign, BookOpen, Hexagon, Paperclip, Pin, Plus } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { SlashEntry } from '@blog/kernel/retainnote.ts';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { SlotItems, type UiAttrs } from '../../slots/Slot';

/** What opens over ＋ once it is picked in its menu: an excerpt to quote, the pinned pages, the drafts put aside. */
export type AddPanel = 'excerpt' | 'references' | 'stash';
/** A panel opened from ＋: by the composer, at the button. */
export type OpenedFromAdd = { open: boolean; setOpen(open: boolean): void; anchor: RefObject<HTMLButtonElement | null> };

type Props = UiAttrs & {
	button: RefObject<HTMLButtonElement | null>;
	conversation: string | null;
	running: boolean;
	/** Which of the panels are offered now (none in a group chat, none while a card waits). */
	panels: readonly AddPanel[];
	insertables: readonly SlashEntry[];
	attach(): void;
	mention(): void;
	insert(entry: SlashEntry): void;
	show(panel: AddPanel): void;
};

/**
 * ＋ at the input's left: everything that can go with what is said, in one menu, each with its words. One button in
 * place of a row of icons; what is added shows as a chip over the input.
 */
export function ComposerAdd({ button, conversation, running, panels, insertables, attach, mention, insert, show, ...attrs }: Props) {
	// Done once the menu has gone and let go of the focus: the input or the panel opened takes it then.
	const next = useRef<(() => void) | null>(null);
	const then = (run: () => void) => () => {
		next.current = run;
	};
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button {...attrs} ref={button} type="button" className="ai-add" data-motion-press="" title={t('添加文件、页面和引用')} aria-label={t('添加')}>
					<Plus aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				side="top"
				align="start"
				className="ai-toolbar-menu min-w-52"
				data-slot="ai.composer.add"
				onCloseAutoFocus={(event) => {
					const run = next.current;
					next.current = null;
					if (!run) return;
					event.preventDefault();
					run();
				}}
			>
				<SlotItems
					name="ai.composer.add"
					variant="menu"
					props={{ conversation, running }}
					builtins={[
						// The browser's own chooser: asked for within the press, not after the menu has gone.
						{ id: 'ai.composer.attach', render: (attrs) => <DropdownMenuItem {...attrs} onSelect={attach}><Paperclip aria-hidden />{t('附上文件或图片')}</DropdownMenuItem> },
						{ id: 'ai.composer.mention', render: (attrs) => <DropdownMenuItem {...attrs} onSelect={then(mention)}><AtSign aria-hidden />{t('提及页面或对话')}<span className="ml-auto text-muted-foreground">@</span></DropdownMenuItem> },
						...(panels.includes('excerpt') ? [{ id: 'ai.composer.excerpt', render: (attrs: UiAttrs) => <DropdownMenuItem {...attrs} onSelect={then(() => show('excerpt'))} title={t('仅本次引用选区或笔记正文')}><BookOpen aria-hidden />{t('引用内容')}</DropdownMenuItem> }] : []),
						...(panels.includes('references') ? [{ id: 'ai.composer.references', render: (attrs: UiAttrs) => <DropdownMenuItem {...attrs} onSelect={then(() => show('references'))} title={t('每次提问都引用这些页面，仅对当前对话生效')}><Pin aria-hidden />{t('固定参考页')}</DropdownMenuItem> }] : []),
						// The plugins' blocks the input takes (a molecule, drawn as in an article).
						...(insertables.length ? [{
							id: 'ai.composer.insert',
							render: (attrs: UiAttrs) => (
								<DropdownMenuSub>
									<DropdownMenuSubTrigger {...attrs}><Hexagon aria-hidden />{t('插入分子')}</DropdownMenuSubTrigger>
									<DropdownMenuSubContent className="ai-menu oc-glass-popover">
										{insertables.map((entry) => (
											<DropdownMenuItem key={entry.key} className="ai-menu-item" onSelect={then(() => insert(entry))}>
												<span>{entry.label}</span>
												{entry.hint && <span className="ai-menu-hint">{entry.hint.replace(/^```/u, '')}</span>}
											</DropdownMenuItem>
										))}
									</DropdownMenuSubContent>
								</DropdownMenuSub>
							),
						}] : []),
						...(panels.includes('stash') ? [{ id: 'ai.composer.stash', render: (attrs: UiAttrs) => <DropdownMenuItem {...attrs} onSelect={then(() => show('stash'))}><Archive aria-hidden />{t('暂存草稿')}</DropdownMenuItem> }] : []),
					]}
				/>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
