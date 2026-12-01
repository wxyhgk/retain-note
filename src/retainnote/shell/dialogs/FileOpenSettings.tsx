import { useState } from 'react';
import { Command, MousePointerClick, Option, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { fileClickLabel, fileOpenWayLabel, fileOpenWays, setFileOpenWay, type FileClick, type FileOpenWay } from '../../files/file-open';
import { SettingRow, SettingsGroup } from './settings-parts';

const CLICKS: Array<{ click: FileClick; icon: LucideIcon }> = [
	{ click: 'click', icon: MousePointerClick },
	{ click: 'mod', icon: Command },
	{ click: 'alt', icon: Option },
];
const WAYS: FileOpenWay[] = ['retainnote', 'app', 'folder'];

/** What 在 RetainNote 里打开 does with each kind of file: said in 打开文件's ⓘ (SettingsDialog.tsx). */
export const IN_RETAINNOTE = () => t('「在 RetainNote 里打开」：脚本、数据这类文本在弹窗里看和改，PDF、图片、音视频、表格、Office 文件在弹窗里预览；压缩包这类 RetainNote 看不了的，用默认程序打开。⇧ 单击照旧是选中文字。');

/** 设置 › 通用 › 更多 › 打开文件: for each way of clicking a link to a file of the article, how it opens; kept at once. */
export function FileOpenSettings() {
	const [ways, setWays] = useState(fileOpenWays);
	return (
		<SettingsGroup>
			{CLICKS.map(({ click, icon }) => (
				<SettingRow key={click} icon={icon} title={fileClickLabel(click)}>
					<NativeSelect
						id={`file-open-${click}`}
						aria-label={fileClickLabel(click)}
						className="w-44"
						value={ways[click]}
						onChange={(event) => {
							setFileOpenWay(click, event.target.value as FileOpenWay);
							setWays(fileOpenWays());
						}}
					>
						{WAYS.map((way) => (
							<NativeSelectOption key={way} value={way}>
								{fileOpenWayLabel(way)}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</SettingRow>
			))}
		</SettingsGroup>
	);
}
