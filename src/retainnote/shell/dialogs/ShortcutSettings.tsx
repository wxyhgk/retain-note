import { t } from '@blog/i18n/index.mjs';
import { shortcutGroups, shownKey, type KeyedCommand } from '../../common/shortcuts';
import { SettingsGroup } from './settings-parts';

/**
 * 设置 › 通用 › 快捷键: every key, in groups, from the names they are bound by (common/shortcuts.ts); the plugins'
 * commands with keys after them. Only listed: the keys cannot be changed.
 */
export function ShortcutSettings({ commands = [] }: { commands?: readonly KeyedCommand[] }) {
	const groups = shortcutGroups(commands);
	return (
		<div id="shortcut-settings" className="grid gap-4">
			{groups.map((group) => (
				<div key={group.id} className="grid gap-1.5" data-shortcut-group={group.id}>
					<h4 className="px-1 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{group.title}</h4>
					<SettingsGroup>
						{group.rows.map((row) => (
							<div key={row.label} className="flex min-h-9 items-center gap-3 px-3 py-1.5" data-shortcut-row>
								<span className="min-w-0 flex-1 text-(length:--retainnote-fs-ui) text-foreground">{row.label}</span>
								{row.keys.length > 0 && (
									<span className="flex flex-none flex-wrap items-center justify-end gap-1" aria-label={t('按键')}>
										{row.keys.map((key, index) => (
											<kbd key={`${key}-${index}`} className="rounded-sm border border-border bg-(--retainnote-card) px-1.5 py-px font-mono text-(length:--retainnote-fs-caption) leading-5 text-foreground shadow-(--retainnote-line-below)">
												{shownKey(key)}
											</kbd>
										))}
									</span>
								)}
							</div>
						))}
					</SettingsGroup>
				</div>
			))}
		</div>
	);
}
