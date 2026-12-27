import { useState } from 'react';
import { Brackets, Space, Users } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Switch, setTypingSettings, typingSettings, liveCollabOn, setLiveCollab, SettingRow, SettingsGroup } from './EditingSettings.host';

/** What typing always does, whatever is set here: said in 编辑's ⓘ (SettingsDialog.tsx). */
export const ALWAYS_TYPED = () => t('一直都有的：**粗体**、*斜体*、~~删除线~~、`代码` 打完就变；-- 变 —，... 变 …，单独一行打 --- 是分割线；一行 | 表头 | 表头 | 按 ↩ 变表格。刚变完按 ⌫ 变回原来打的字。');

/** 设置 › 通用 › 编辑: how typing in the article is helped (editor/smart-typing.ts); kept in this browser, at once. */
export function EditingSettings() {
	const [shown, setShown] = useState(typingSettings);
	const [live, setLive] = useState(liveCollabOn);
	return (
		<SettingsGroup id="editing-settings">
			<SettingRow id="editing-pairs" icon={Brackets} title={t('自动配对括号和引号')} about={t('公式、代码里不配对。')} hint={t('输入左括号会补全右括号。按 Tab 跳出，退格可删除空的括号对。')}>
				<Switch checked={shown.pairs} aria-label={t('自动配对括号和引号')} onCheckedChange={(pairs) => setShown(setTypingSettings({ pairs }))} />
			</SettingRow>
			<SettingRow id="editing-auto-space" icon={Space} title={t('中英文之间自动加空格')} hint={t('输入时在汉字与英文、数字之间加空格。按退格键可还原。')}>
				<Switch checked={shown.autoSpace} aria-label={t('中英文之间自动加空格')} onCheckedChange={(autoSpace) => setShown(setTypingSettings({ autoSpace }))} />
			</SettingRow>
			<SettingRow id="editing-live-collab" icon={Users} title={t('实时协同（试验）')} about={t('跨窗口和已配对设备同步。分段加载的长文除外。')} hint={t('显示对方的光标，撤销只影响自己的编辑。停止输入后自动写回文件。')}>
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
