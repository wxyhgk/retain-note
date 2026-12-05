import { useState } from 'react';
import { Brackets, Space, Users } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { Switch } from '@retainnote/ui/switch';
import { setTypingSettings, typingSettings } from '../../common/typing-settings';
import { liveCollabOn, setLiveCollab } from '../../common/live-collab-setting';
import { SettingRow, SettingsGroup } from './settings-parts';

/** What typing always does, whatever is set here: said in 编辑's ⓘ (SettingsDialog.tsx). */
export const ALWAYS_TYPED = () => t('一直都有的：**粗体**、*斜体*、~~删除线~~、`代码` 打完就变；-- 变 —，... 变 …，单独一行打 --- 是分割线；一行 | 表头 | 表头 | 按 ↩ 变表格。刚变完按 ⌫ 变回原来打的字。');

/** 设置 › 通用 › 编辑: how typing in the article is helped (editor/smart-typing.ts); kept in this browser, at once. */
export function EditingSettings() {
	const [shown, setShown] = useState(typingSettings);
	const [live, setLive] = useState(liveCollabOn);
	return (
		<SettingsGroup id="editing-settings">
			<SettingRow id="editing-pairs" icon={Brackets} title={t('自动配对括号和引号')} about={t('打 ( [ { " \' 和「 『 （ 【 《 时自动补上另一半，光标在中间；再打另一半就跳过去，Tab 跳出，在空的一对里按 ⌫ 两个一起删。公式、代码里不配对。')}>
				<Switch checked={shown.pairs} aria-label={t('自动配对括号和引号')} onCheckedChange={(pairs) => setShown(setTypingSettings({ pairs }))} />
			</SettingRow>
			<SettingRow id="editing-auto-space" icon={Space} title={t('中英文之间自动加空格')} about={t('打字时，英文字母、数字和汉字挨着就在中间加一个空格（用B3LYP算 → 用 B3LYP 算）。按 ⌫ 去掉刚加的空格。默认关着；整篇一次排好用 ⌘K 里的命令「中英文之间加空格」。')}>
				<Switch checked={shown.autoSpace} aria-label={t('中英文之间自动加空格')} onCheckedChange={(autoSpace) => setShown(setTypingSettings({ autoSpace }))} />
			</SettingRow>
			<SettingRow id="editing-live-collab" icon={Users} title={t('实时协同（试验）')} about={t('同一页在这台电脑的几个窗口里、或在配对过的设备上同时开着时，边打边同步，看得到对方的光标和名字；⌘Z 只撤回自己打的。改动先在 RetainNote 的服务器上合在一起，停手一两秒后写回文件。特别长、分段打开的文章不用它。各台设备一样，打开后马上生效。')}>
				<Switch
					checked={live}
					aria-label={t('实时协同（试验）')}
					onCheckedChange={(on) => {
						setLiveCollab(on);
						setLive(on);
					}}
				/>
			</SettingRow>
		</SettingsGroup>
	);
}
