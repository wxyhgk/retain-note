import { useEffect, useState } from 'react';
import { FileQuestion, FileX2, RefreshCw } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { fileSize } from '@blog/ui/file-size.mjs';
import { Button } from '@retainnote/ui/button';
import { trashArticleFile } from '../../api/article-files';
import { checkFiles, type FilesCheck, type UnusedFile } from '../../api/upkeep';
import { trackWrite } from '../../state/writes';
import { openPageAt } from './ask';
import { errorText, Status } from './Frame';
import { Hint, StateIcon } from './settings-parts';

const keyOf = (file: { slug: string; path: string }) => `${file.slug}/${file.path}`;

const KINDS = (): Record<string, string> => ({
	image: t('图片'),
	link: t('链接'),
	definition: t('链接'),
	html: 'HTML',
	file: '@file',
	frontmatter: t('封面'),
});

/**
 * 设置 › 诊断 › 文件检查 (server/files/files-check.mjs): across all the pages, the files of their img/ and assets/ that
 * nothing points at, each or those chosen moved to the 回收站 (asked first; never by itself); and what a page points at
 * that is not there, 去看 opening the page where it does.
 */
export function FilesCheckSettings({ onClose }: { onClose(): void }) {
	const [check, setCheck] = useState<FilesCheck | null>(null);
	const [chosen, setChosen] = useState<Set<string>>(new Set());
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState({ text: '', error: false });

	async function load(): Promise<void> {
		setBusy(true);
		try {
			const found = await checkFiles();
			setCheck(found);
			setChosen((before) => new Set([...before].filter((key) => found.unused.some((file) => keyOf(file) === key))));
		} catch (error) {
			setStatus({ text: errorText(error, t('没能检查')), error: true });
		} finally {
			setBusy(false);
		}
	}
	useEffect(() => void load(), []);

	async function trash(files: UnusedFile[]): Promise<void> {
		if (!files.length) return;
		const asked = files.length === 1 ? t('把 {page} 里的 {path} 移到回收站？\n在回收站里能恢复（保留 30 天）。', { page: files[0].title, path: files[0].path }) : t('把选中的 {count} 个文件移到回收站？\n在回收站里能恢复（保留 30 天）。', { count: files.length });
		if (!window.confirm(asked)) return;
		setBusy(true);
		let moved = 0;
		const failed: string[] = [];
		for (const file of files) {
			try {
				await trackWrite(() => trashArticleFile(file.slug, file.path));
				moved += 1;
			} catch (error) {
				failed.push(`${file.path}：${errorText(error, t('没能移走'))}`);
			}
		}
		setStatus(failed.length ? { text: t('移到回收站 {moved} 个；没移走：{failed}', { moved, failed: failed.join('；') }), error: true } : { text: t('移到回收站 {moved} 个', { moved }), error: false });
		await load();
	}

	const unused = check?.unused ?? [];
	const chosenFiles = unused.filter((file) => chosen.has(keyOf(file)));
	const all = unused.length > 0 && chosenFiles.length === unused.length;
	const total = unused.reduce((sum, file) => sum + file.size, 0);
	const kinds = KINDS();
	const toggle = (key: string) =>
		setChosen((before) => {
			const next = new Set(before);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	return (
		<div id="files-check" className="flex flex-col gap-6">
			<div className="flex items-center gap-2">
				<p className="flex-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{check ? t('检查了 {pages} 个页面的 {files} 个文件（img/、assets/ 里的）。', { pages: check.pages, files: check.files }) : t('正在检查…')}</p>
				<Button type="button" variant="outline" size="xs" className="gap-1" disabled={busy} onClick={() => void load()}>
					<RefreshCw aria-hidden className="size-3" />
					{t('重新检查')}
				</Button>
			</div>

			<section id="files-unused" className="grid gap-2">
				<div className="flex items-center gap-2">
					<h3 className="flex flex-1 items-center gap-1.5 text-(length:--retainnote-fs-ui) font-semibold">
						<FileX2 aria-hidden className="size-(--retainnote-icon-md) text-muted-foreground" />
						{t('没用到的文件')}
						<Hint text={t('页面没有引用、名字也没在页面和它的文本文件里出现过的文件。只列出来，不会自己删。')} />
						{unused.length > 0 && <span className="font-normal text-muted-foreground">{t('{count} 个，共 {size}', { count: unused.length, size: fileSize(total) })}</span>}
						{check && !unused.length && <StateIcon tone="ok" />}
					</h3>
					{unused.length > 0 && (
						<Button type="button" variant="outline" size="xs" disabled={busy || !chosenFiles.length} onClick={() => void trash(chosenFiles)}>
							{chosenFiles.length ? t('把选中的 {count} 个移到回收站', { count: chosenFiles.length }) : t('移到回收站')}
						</Button>
					)}
				</div>
				{unused.length > 0 && (
					<label className="flex items-center gap-2 px-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
						<input type="checkbox" aria-label={t('全选')} checked={all} onChange={() => setChosen(all ? new Set() : new Set(unused.map(keyOf)))} />
						{t('全选')}
					</label>
				)}
				<ul className="grid gap-0.5">
					{unused.map((file) => (
						<li key={keyOf(file)} className="unused-file flex items-center gap-2 rounded-sm px-2 py-1 hover:bg-(--retainnote-hover)">
							<input type="checkbox" aria-label={t('选中 {path}', { path: file.path })} checked={chosen.has(keyOf(file))} onChange={() => toggle(keyOf(file))} />
							<span className="grid min-w-0 flex-1">
								<span className="truncate font-mono text-(length:--retainnote-fs-caption) text-foreground">{file.path}</span>
								<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground">{file.title}</span>
							</span>
							<span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground tabular-nums">{fileSize(file.size)}</span>
							<Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void trash([file])}>
								{t('移到回收站')}
							</Button>
						</li>
					))}
					{check && !unused.length && <li className="px-2 py-3 text-center text-(length:--retainnote-fs-ui) text-muted-foreground">{t('没有没用到的文件。')}</li>}
				</ul>
			</section>

			<section id="files-missing" className="grid gap-2">
				<h3 className="flex items-center gap-1.5 text-(length:--retainnote-fs-ui) font-semibold">
					<FileQuestion aria-hidden className="size-(--retainnote-icon-md) text-muted-foreground" />
					{t('找不到的文件')}
					<Hint text={t('页面里引用了、文件夹里却没有的图片和文件。「去看」打开那一页，停在引用它的地方。')} />
					{(check?.missing.length ?? 0) > 0 && <span className="font-normal text-muted-foreground">{t('{count} 处', { count: check!.missing.length })}</span>}
					{check && !check.missing.length && <StateIcon tone="ok" />}
				</h3>
				<ul className="grid gap-0.5">
					{check?.missing.map((file) => (
						<li key={keyOf(file)} className="missing-file flex items-center gap-2 rounded-sm px-2 py-1 hover:bg-(--retainnote-hover)">
							<span className="grid min-w-0 flex-1">
								<span className="truncate font-mono text-(length:--retainnote-fs-caption) text-foreground">{file.path}</span>
								<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground">
									{[file.title, kinds[file.kind] ?? file.kind, file.count > 1 ? t('引用了 {count} 次', { count: file.count }) : ''].filter(Boolean).join(' · ')}
								</span>
							</span>
							<Button
								type="button"
								variant="outline"
								size="xs"
								onClick={() => {
									onClose();
									openPageAt(file.slug, file.path);
								}}
							>
								{t('去看')}
							</Button>
						</li>
					))}
					{check && !check.missing.length && <li className="px-2 py-3 text-center text-(length:--retainnote-fs-ui) text-muted-foreground">{t('没有找不到的文件。')}</li>}
				</ul>
			</section>
			<Status id="files-check-status" {...status} />
		</div>
	);
}
