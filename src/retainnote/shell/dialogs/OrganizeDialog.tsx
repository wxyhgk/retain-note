import { useRef, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { ORGANIZE_STYLES, type OrganizeStyle, type PageInfo } from '../../ai/panel/panel-state';
import { Actions, Frame } from './Frame';

/**
 * 整理成笔记 (the AI panel's bar): how the conversation `title` is made a note, and under which page (`parent` first: the
 * page it is about; '' the top); `done` hears them, or null when given up.
 */
export type OrganizeAsk = { title: string; pages: PageInfo[]; parent: string; done(asked: { style: OrganizeStyle; parent: string } | null): void };

export function OrganizeDialog({ title, pages, parent: about, done, onClose }: OrganizeAsk & { onClose(): void }) {
	const [style, setStyle] = useState<OrganizeStyle>('detailed');
	const [parent, setParent] = useState(about);
	const start = useRef<HTMLButtonElement>(null);
	const answer = (asked: { style: OrganizeStyle; parent: string } | null) => {
		done(asked);
		onClose();
	};
	const sorted = [...pages].sort((one, other) => one.title.localeCompare(other.title, 'zh-CN', { numeric: true }));
	return (
		<Frame
			id="organize-dialog"
			title={t('整理成笔记')}
			description={t('AI 会在一个新对话里把「{title}」写成一篇笔记（标题、公式、分子和代码块照笔记的写法），写好后可以打开。', { title })}
			focus={() => start.current}
			onClose={() => answer(null)}
		>
			<div className="grid gap-2" role="radiogroup" aria-label={t('怎么整理')}>
				{(Object.keys(ORGANIZE_STYLES) as OrganizeStyle[]).map((key) => (
					<button
						key={key}
						type="button"
						role="radio"
						aria-checked={style === key}
						className={cn('grid gap-0.5 rounded-md border px-3 py-2 text-left text-(length:--retainnote-fs-body)', style === key ? 'border-foreground' : 'border-input')}
						onClick={() => setStyle(key)}
					>
						<span className="font-medium">{ORGANIZE_STYLES[key].label}</span>
						<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{ORGANIZE_STYLES[key].about}</span>
					</button>
				))}
			</div>
			<label className="grid gap-1.5 text-(length:--retainnote-fs-body)">
				<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('放在哪个页面下面')}</span>
				<NativeSelect id="organize-parent" size="sm" className="w-full" value={parent} onChange={(event) => setParent(event.target.value)}>
					<NativeSelectOption value="">{t('最上层')}</NativeSelectOption>
					{sorted.map((page) => (
						<NativeSelectOption key={page.slug} value={page.slug}>
							{page.title || page.slug}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</label>
			<Actions>
				<Button type="button" variant="outline" size="sm" onClick={() => answer(null)}>
					{t('取消')}
				</Button>
				<Button id="organize-start" ref={start} type="button" size="sm" onClick={() => answer({ style, parent })}>
					{t('开始整理')}
				</Button>
			</Actions>
		</Frame>
	);
}
