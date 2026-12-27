import { ArrowDown, ArrowUp } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Switch } from '@retainnote/ui/switch';
import { useStore } from '../../common/store';
import { FUNCTION_NAMES, FUNCTIONS, allKeys, moveFunction, pinnedKeys, resetLayout, setPinned, sidebarLayout, sidebarPlugins, type FunctionKey } from '../sidebar-layout';
import { Actions, Frame } from './Frame';

/**
 * 自定义侧栏: which functions (全部页面, 资料库, 小程序, 待看, the plugins' commands) are pinned as rows under the two
 * tabs of the left column, and in what order (↑ ↓, the pinned ones). Not pinned, a function is in the ⊞ menu at the
 * foot and in ⌘K. Kept at once, on this machine (shell/sidebar-layout.ts); 恢复默认 pins nothing.
 */
export function SidebarCustomDialog({ onClose }: { onClose(): void }) {
	const layout = useStore(sidebarLayout);
	const { list } = useStore(sidebarPlugins);
	const plugins = list.map((entry) => entry.key);
	const pinned = pinnedKeys(layout, plugins);
	// The pinned first, in their order; then the rest, as the menu lists them.
	const keys = [...pinned, ...allKeys(plugins).filter((key) => !pinned.includes(key))];
	const name = (key: string): string => (FUNCTIONS.includes(key as FunctionKey) ? FUNCTION_NAMES[key as FunctionKey]() : (list.find((entry) => entry.key === key)?.label ?? key));
	return (
		<Frame id="sidebar-custom" title={t('自定义侧栏')} description={t('选中的会作为一行放在「页面」「AI 问答」下面；没选的，在左下角 ⊞ 的菜单里，⌘K 里也找得到。')} onClose={onClose}>
			<ul className="grid gap-px">
				{keys.map((key) => {
					const on = pinned.includes(key);
					const at = pinned.indexOf(key);
					return (
						<li key={key} data-key={key} className="flex h-9 items-center gap-2 rounded-md pr-1 pl-2 hover:bg-(--retainnote-hover)">
							<span className="min-w-0 flex-1 truncate text-(length:--retainnote-fs-ui) text-foreground">
								{name(key)}
								{key === 'review' && <span className="ml-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('有 AI 改过的页面时才出现')}</span>}
							</span>
							<Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={t('上移：{name}', { name: name(key) })} disabled={!on || at === 0} onClick={() => moveFunction(key, -1)}>
								<ArrowUp aria-hidden />
							</Button>
							<Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={t('下移：{name}', { name: name(key) })} disabled={!on || at === pinned.length - 1} onClick={() => moveFunction(key, 1)}>
								<ArrowDown aria-hidden />
							</Button>
							<Switch size="sm" aria-label={t('固定在侧栏：{name}', { name: name(key) })} checked={on} onCheckedChange={(next) => setPinned(key, next)} />
						</li>
					);
				})}
			</ul>
			<Actions>
				<Button type="button" id="sidebar-custom-reset" variant="ghost" size="sm" onClick={resetLayout}>
					{t('恢复默认')}
				</Button>
				<Button type="button" size="sm" onClick={onClose}>
					{t('完成')}
				</Button>
			</Actions>
		</Frame>
	);
}
