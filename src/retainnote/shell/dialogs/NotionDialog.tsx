import { useEffect, useRef, useState } from 'react';
import { Search } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { notionShown, searchNotion, type NotionFound } from '../../api/client';
import { openSettings } from './ask';
import { errorText, Frame, Status } from './Frame';
import { DatabaseIcon, PageIcon } from '@retainnote/ui/glyph-icon';

/**
 * What 从 Notion 导入 and 发送到 Notion ask: a page (or database) of those shared with the RetainNote's integration,
 * found by its title. `import`: what to bring in (pages and databases); `send`: the page to put the page under.
 */
export type NotionAsk = { mode: 'import' | 'send'; pick(found: NotionFound): void };

export function NotionDialog({ mode, pick, onClose }: NotionAsk & { onClose(): void }) {
	const [ready, setReady] = useState<boolean | null>(null);
	const [query, setQuery] = useState('');
	const [found, setFound] = useState<NotionFound[]>([]);
	const [status, setStatus] = useState({ text: '', error: false });
	const input = useRef<HTMLInputElement>(null);

	useEffect(() => {
		notionShown().then((shown) => setReady(shown.tokenSaved), () => setReady(false));
	}, []);

	useEffect(() => {
		if (!ready) return;
		const asking = new AbortController();
		setStatus({ text: t('正在找…'), error: false });
		const timer = window.setTimeout(() => {
			searchNotion(query.trim(), asking.signal).then(
				(results) => {
					const shown = mode === 'send' ? results.filter((each) => each.kind === 'page' && !each.row) : results;
					setFound(shown);
					setStatus({ text: shown.length ? '' : query.trim() ? t('没有找到「{query}」：要先在 Notion 里把它分享给集成', { query: query.trim() }) : t('还没有分享给集成的页面：在 Notion 里打开页面，右上角 ⋯ ›「连接」› 选这个集成'), error: false });
				},
				(error: unknown) => {
					if (error instanceof DOMException && error.name === 'AbortError') return;
					setStatus({ text: errorText(error, t('连不上 Notion')), error: true });
				},
			);
		}, query ? 250 : 0);
		return () => {
			window.clearTimeout(timer);
			asking.abort();
		};
	}, [ready, query, mode]);

	const choose = (each: NotionFound) => {
		onClose();
		pick(each);
	};

	return (
		<Frame
			id="notion-dialog"
			title={mode === 'import' ? t('从 Notion 导入') : t('发送到 Notion')}
			description={mode === 'import' ? t('选一个页面或数据库：它的子页面、数据库和图片、附件一起导进来。') : t('第一次发送，选放到 Notion 的哪一页下面；以后再发送就是更新那一页。')}
			className="sm:max-w-[520px]"
			onClose={onClose}
			focus={() => input.current}
		>
			{ready === false ? (
				<div className="grid gap-3">
					<p className="text-(length:--retainnote-fs-ui) text-muted-foreground">{t('还没有连上 Notion：先在设置里填 Notion 集成的密钥。')}</p>
					<div className="flex justify-end">
						<Button
							id="notion-open-settings"
							size="sm"
							onClick={() => {
								onClose();
								openSettings('notion');
							}}
						>
							{t('打开设置')}
						</Button>
					</div>
				</div>
			) : (
				<div className="grid min-h-0 gap-2">
					<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
						<Search aria-hidden className="size-3.5 flex-none" />
						<input id="notion-search" ref={input} className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" placeholder={t('按标题找')} value={query} onChange={(event) => setQuery(event.target.value)} />
					</label>
					<ul id="notion-results" className="grid max-h-[360px] gap-0.5 overflow-y-auto">
						{found.map((each) => (
							<li key={each.id}>
								<button type="button" className="notion-result flex h-9 w-full items-center gap-2.5 rounded-sm px-2 text-left text-(length:--retainnote-fs-ui) hover:bg-(--retainnote-hover) focus-visible:bg-(--retainnote-hover) focus-visible:outline-none" onClick={() => choose(each)}>
									<span aria-hidden className="w-5 flex-none text-center text-(length:--retainnote-fs-title)">
										{each.icon || (each.kind === 'database' ? <DatabaseIcon strokeWidth={1.75} className="inline-block size-4 align-[-3px] text-muted-foreground" /> : <PageIcon strokeWidth={1.75} className="inline-block size-4 align-[-3px] text-muted-foreground" />)}
									</span>
									<span className="min-w-0 flex-1 truncate">{each.title || t('无标题')}</span>
									{each.kind === 'database' && <span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{t('数据库')}</span>}
									{each.row && <span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{t('数据库的一行')}</span>}
									{each.here && <span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{t('已在 RetainNote')}</span>}
								</button>
							</li>
						))}
					</ul>
					<Status id="notion-status" {...status} />
				</div>
			)}
		</Frame>
	);
}
