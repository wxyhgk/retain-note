import { useMemo, useRef, useState } from 'react';
import { Search } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Kbd } from '@retainnote/ui/kbd';
import { filterShortcuts, shortcutGroups, shownKey, type KeyedCommand } from '../../common/shortcuts';
import { Frame } from './Frame';

// From Kettu: src/renderer/src/features/shell/shortcuts-dialog.tsx (adapted): the keys over the page, from anywhere
// (APP_KEYS.shortcuts, ⌘K's 快捷键), in their groups side by side, narrowed by what is typed (a key's name or its
// keys). The list is 设置 › 快捷键's (common/shortcuts.ts `shortcutGroups`): one table, two places to read it.

/** 快捷键一览: asked again while open, a new one, empty; `commands`, the plugins' commands that have keys. */
export type ShortcutsAsk = { round: number; commands: readonly KeyedCommand[] };

export function ShortcutsDialog({ ask, onClose }: { ask: ShortcutsAsk; onClose(): void }) {
	const [query, setQuery] = useState('');
	const field = useRef<HTMLInputElement>(null);
	const groups = useMemo(() => filterShortcuts(shortcutGroups(ask.commands), query, shownKey), [ask.commands, query]);
	return (
		<Frame id="shortcuts-dialog" title={t('快捷键')} description={t('和「设置 › 通用 › 快捷键」是同一张表；按键不能自己改。')} className="flex flex-col sm:max-w-[860px]" onClose={onClose} focus={() => field.current}>
			<label className="flex h-9 flex-none items-center gap-2 rounded-md border border-border px-2.5 text-muted-foreground focus-within:border-ring">
				<Search aria-hidden className="size-4 flex-none" />
				<input
					ref={field}
					id="shortcuts-search"
					type="search"
					autoComplete="off"
					spellCheck={false}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder={t('找快捷键：做什么，或按键')}
					aria-label={t('找快捷键')}
					className="min-w-0 flex-1 bg-transparent text-(length:--retainnote-fs-ui) text-foreground outline-none placeholder:text-muted-foreground"
				/>
			</label>
			<div className="-mx-1 min-h-0 overflow-y-auto px-1">
				{groups.length === 0 ? (
					<p className="py-6 text-center text-(length:--retainnote-fs-ui) text-muted-foreground">{t('没有找到')}</p>
				) : (
					<div className="gap-x-7 sm:columns-2 lg:columns-3">
						{groups.map((group) => (
							<section key={group.id} aria-label={group.title} data-shortcut-group={group.id} className="mb-5 break-inside-avoid">
								<h3 className="mb-1 text-(length:--retainnote-fs-caption) font-semibold text-muted-foreground">{group.title}</h3>
								<dl className="flex flex-col">
									{group.rows.map((row, index) => (
										<div key={`${row.label}-${index}`} className="flex min-h-8 items-center gap-3 border-b border-border/60 py-1" data-shortcut-row>
											<dt className="min-w-0 flex-1 text-(length:--retainnote-fs-ui) text-foreground">{row.label}</dt>
											{row.keys.length > 0 && (
												<dd className="flex flex-none flex-wrap justify-end gap-1">
													{row.keys.map((key, at) => (
														<Kbd key={`${key}-${at}`} className="h-5.5 min-w-5.5 px-1.5 text-foreground">
															{shownKey(key)}
														</Kbd>
													))}
												</dd>
											)}
										</div>
									))}
								</dl>
							</section>
						))}
					</div>
				)}
			</div>
		</Frame>
	);
}
