import { useState, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { Switch } from '@retainnote/ui/switch';
import { setTypingSettings, typingSettings } from '../../common/typing-settings';

/** 设置 › 通用 › 编辑: how typing in the article is helped (editor/smart-typing.ts); kept in this browser, at once. */
export function EditingSettings() {
	const [shown, setShown] = useState(typingSettings);
	return (
		<section id="editing-settings" className="grid gap-1">
			<Row id="editing-pairs" title={t('自动配对括号和引号')} about={t('打 ( [ { " \' 和「 『 （ 【 《 时自动补上另一半，光标在中间；再打另一半就跳过去，Tab 跳出，在空的一对里按 ⌫ 两个一起删。公式、代码里不配对。')}>
				<Switch checked={shown.pairs} aria-label={t('自动配对括号和引号')} onCheckedChange={(pairs) => setShown(setTypingSettings({ pairs }))} />
			</Row>
			<Row id="editing-auto-space" title={t('中英文之间自动加空格')} about={t('打字时，英文字母、数字和汉字挨着就在中间加一个空格（用B3LYP算 → 用 B3LYP 算）。按 ⌫ 去掉刚加的空格。默认关着；整篇一次排好用 ⌘K 里的命令「中英文之间加空格」。')}>
				<Switch checked={shown.autoSpace} aria-label={t('中英文之间自动加空格')} onCheckedChange={(autoSpace) => setShown(setTypingSettings({ autoSpace }))} />
			</Row>
			<p className="px-2 pt-2 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">
				{t('一直都有的：**粗体**、*斜体*、~~删除线~~、`代码` 打完就变；-- 变 —，... 变 …，单独一行打 --- 是分割线；一行 | 表头 | 表头 | 按 ↩ 变表格。刚变完按 ⌫ 变回原来打的字。')}
			</p>
		</section>
	);
}

function Row({ id, title, about, children }: { id: string; title: string; about: string; children: ReactNode }) {
	return (
		<div id={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3.5 rounded-sm px-2 py-2.5 hover:bg-(--retainnote-hover)">
			<div className="grid min-w-0 gap-0.5">
				<strong className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{title}</strong>
				<span className="text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{about}</span>
			</div>
			<span className="pt-0.5">{children}</span>
		</div>
	);
}
