import { Pin, X } from '@blog/icons/index.ts';
import { useState } from 'react';
import { t } from '@blog/i18n/index.mjs';
import { Popover, PopoverAnchor, PopoverContent } from '../../ui/popover';
import type { OpenedFromAdd } from './ComposerAdd';
import type { PageInfo } from './panel-state';

type Props = {
	id: string;
	pages: PageInfo[];
	slugs: string[];
	toggle(id: string, slug: string): void;
};

/** The pages every question of the conversation carries, chosen (from ＋). */
export function ReferencePages({ id, pages, slugs, toggle, open, setOpen, anchor }: Props & OpenedFromAdd) {
	const [query, setQuery] = useState('');
	const needle = query.trim().toLocaleLowerCase();
	const rows = open ? pages.filter(p => slugs.includes(p.slug) || (p.title + ' ' + p.slug).toLocaleLowerCase().includes(needle)) : [];
	const visible = [...rows.filter(p => slugs.includes(p.slug)), ...rows.filter(p => !slugs.includes(p.slug)).slice(0, 40)];
	const label = t('固定参考页');
	return (
		<Popover open={open} onOpenChange={value => { setOpen(value); setQuery(''); }}>
			<PopoverAnchor virtualRef={anchor as React.RefObject<HTMLButtonElement>} />
			<PopoverContent side="top" align="start" className="ai-reference-list" collisionPadding={12} aria-label={label} onCloseAutoFocus={() => anchor.current?.focus()}>
				<input type="search" aria-label={t('搜索参考页')} placeholder={t('搜索参考页')} value={query} onChange={e => setQuery(e.target.value)} />
				<div>
					{visible.map(p => {
						const checked = slugs.includes(p.slug);
						return <label key={p.slug}>
							<input type="checkbox" checked={checked} disabled={!checked && slugs.length >= 5} onChange={() => toggle(id, p.slug)} />
							<span>{p.title}<small>{p.slug}</small></span>
						</label>;
					})}
					{!visible.length && <p>{t('没有匹配的参考页')}</p>}
				</div>
				<small>{t('最多 5 页。每次提问都会附上文件路径，AI 可按需读取。斜杠命令除外。')}</small>
			</PopoverContent>
		</Popover>
	);
}

/** Those pinned, each a chip over the input. */
export function ReferenceChips({ id, pages, slugs, toggle }: Props) {
	return <>
		{slugs.map(slug => {
			const page = pages.find(p => p.slug === slug);
			const title = page?.title ?? t('已失效 · {slug}', { slug });
			return <span className="ai-chip" key={slug} data-attached="true" title={slug}>
				<Pin aria-hidden /><span className="ai-chip-label">{title}</span>
				<button type="button" className="ai-chip-remove" onClick={() => toggle(id, slug)} aria-label={t('取消固定「{title}」', { title })}><X aria-hidden size={12} /></button>
			</span>;
		})}
	</>;
}
