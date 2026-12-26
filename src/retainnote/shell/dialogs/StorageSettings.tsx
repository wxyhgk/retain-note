import { useEffect, useState } from 'react';
import { RefreshCw } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { fileSize } from '@blog/ui/file-size.mjs';
import { Button } from '@retainnote/ui/button';
import { storageUse, type StorageKind, type StorageUse } from '../../api/upkeep';
import { errorText, Status } from './Frame';
import { Hint } from './settings-parts';

/** What each kind is called, and what it is. */
export const STORAGE_KINDS = (): Record<StorageKind, { name: string; what: string }> => ({
	pages: { name: t('页面正文'), what: t('每个页面的 index.md 和它自己的设置') },
	attachments: { name: t('图片和附件'), what: t('页面的 img/ 和 assets/') },
	history: { name: t('历史版本'), what: t('页面保存过的旧版本（页面文件夹的 ai/）') },
	chats: { name: t('AI 对话'), what: t('chats/：对话、要点、简报') },
	apps: { name: t('小程序'), what: t('apps/，包括项目自己的 node_modules') },
	repos: { name: t('代码仓库'), what: t('repos/') },
	trash: { name: t('回收站'), what: t('删除的页面和文件，保留 30 天') },
	'notes-cache': { name: t('笔记的缓存'), what: t('搜索和按意思搜的索引、出错记录、其他设备访问的证书') },
	'drive-text': { name: t('资料库的文字'), what: t('从资料库的 PDF、Word 里取出来的文字（资料库的 .retainnote-text/）') },
	'code-cache': { name: t('RetainNote 自己的缓存'), what: t('给其他设备打包的页面、AI 改动前的检查点、用量记录') },
});

/**
 * 设置 › 诊断 › 存储占用 (server/system/storage-use.mjs): how much the notes and what is kept beside them take, by kind
 * (each a bar against the biggest), and the biggest files. Only looks.
 */
export function StorageSettings() {
	const [use, setUse] = useState<StorageUse | null>(null);
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState({ text: '', error: false });
	async function load(): Promise<void> {
		setBusy(true);
		try {
			setUse(await storageUse());
		} catch (error) {
			setStatus({ text: errorText(error, t('没能统计')), error: true });
		} finally {
			setBusy(false);
		}
	}
	useEffect(() => void load(), []);
	const kinds = STORAGE_KINDS();
	const most = Math.max(1, ...(use?.kinds.map((kind) => kind.size) ?? []));

	return (
		<div id="storage-settings" className="flex flex-col gap-6">
			<div className="flex items-end gap-2">
				<div className="grid flex-1 gap-0.5">
					<span id="storage-total" className="text-(length:--retainnote-fs-heading) font-semibold tabular-nums">{use ? fileSize(use.total) : '—'}</span>
					<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{use ? t('{files} 个文件', { files: use.files.toLocaleString('en-US') }) + (use.cut ? t('（太多了，只数了这些）') : '') : t('正在统计…')}</span>
				</div>
				<Button type="button" variant="outline" size="xs" className="gap-1" disabled={busy} onClick={() => void load()}>
					<RefreshCw aria-hidden className="size-3" />
					{t('重新统计')}
				</Button>
			</div>

			<ul id="storage-kinds" className="grid gap-3">
				{use?.kinds.map((kind) => (
					<li key={kind.kind} data-kind={kind.kind} className="storage-kind grid gap-1">
						<div className="flex items-baseline gap-2 text-(length:--retainnote-fs-ui)">
							<span className="flex min-w-0 flex-1 items-center gap-0.5">
								<span className="font-medium">{kinds[kind.kind].name}</span>
								<Hint text={kinds[kind.kind].what} />
							</span>
							<span className="storage-size flex-none tabular-nums">{fileSize(kind.size)}</span>
						</div>
						<div className="h-1.5 overflow-hidden rounded-full bg-accent" aria-hidden>
							<div className="h-full rounded-full bg-foreground/60" style={{ width: `${Math.max(1, (kind.size / most) * 100)}%` }} />
						</div>
					</li>
				))}
			</ul>

			{use && use.biggest.length > 0 && (
				<section className="grid gap-2">
					<h3 className="text-(length:--retainnote-fs-ui) font-semibold">{t('最大的文件')}</h3>
					<ul id="storage-biggest" className="grid gap-0.5">
						{use.biggest.map((file) => (
							<li key={`${file.kind}/${file.path}`} className="flex items-center gap-2 rounded-sm px-2 py-1 text-(length:--retainnote-fs-caption) hover:bg-(--retainnote-hover)">
								<span className="flex-none text-muted-foreground">{kinds[file.kind].name}</span>
								<span className="min-w-0 flex-1 truncate font-mono text-foreground" title={file.path}>
									{file.path}
								</span>
								<span className="flex-none tabular-nums text-muted-foreground">{fileSize(file.size)}</span>
							</li>
						))}
					</ul>
				</section>
			)}
			<Status id="storage-status" {...status} />
		</div>
	);
}
