import { useEffect, useMemo, useRef, useState } from 'react';
import { parseRetainNoteDocument } from '@blog/document/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';

import { Actions, Frame, Status, errorText } from '../../shell/dialogs/Frame';
import { createArticle, getArticle, saveArticle } from '../../api/articles';
import { trackWrite } from '../../state/writes';
import type { PanelActions } from './panel-state';
import { answerBody, writeAnswer, undoAppend, type AnswerSource, type NoteReceipt, type NoteVersion } from './answer-note';

const io = { create: createArticle, read: getArticle, save: saveArticle };

export function AnswerNoteDialog({ answer, actions, close }: { answer: AnswerSource; actions: PanelActions; close(): void }) {
	const [current] = useState(() => actions.currentArticle());
	const [pages] = useState(() => actions.articles().slice().sort((a, b) => a.title.localeCompare(b.title)));
	const [slug, setSlug] = useState('');
	const [parent, setParent] = useState('');
	const [title, setTitle] = useState(() => answer.markdown.trim().split('\n')[0]!.replace(/^#+\s*/u, '').trim().slice(0, 65) || answer.title);
	const [before, setBefore] = useState<NoteVersion | null>(null);
	const tail = useMemo(() => before ? parseRetainNoteDocument(before.source).body.raw.trimEnd().slice(-140) : '', [before]);
	const [receipt, setReceipt] = useState<NoteReceipt | null>(null);
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);
	const [refresh, setRefresh] = useState(0);
	const saving = useRef(false);

	// Load one specific version for the preview. A late read must never change the selected destination.
	useEffect(() => {
		let valid = true;
		setBefore(null);
		setError('');
		if (slug) void (async () => {
			try {
				if (actions.currentArticle()?.slug === slug && !(await actions.flushArticle())) throw new Error(t('请先保存目标页面的修改'));
				const page = await getArticle(slug);
				if (valid) setBefore(page);
			} catch (e) {
				if (valid) setError(errorText(e, t('无法读取目标页面')));
			}
		})();
		return () => { valid = false; };
	}, [actions, slug, refresh]);

	async function commit(undo = false) {
		if (saving.current) return;
		saving.current = true;
		setBusy(true);
		setError('');
		try {
			if (slug && actions.currentArticle()?.slug === slug && !(await actions.flushArticle())) throw new Error(t('请先保存目标页面的修改'));
			if (undo && receipt?.undo) {
				await trackWrite(() => undoAppend(io, receipt.undo!));
				actions.noteWritten(receipt.slug);
				actions.say(t('已撤销追加'));
				close();
				return;
			}
			if (slug && before?.slug !== slug) return;
			const saved = await trackWrite(() => writeAnswer(io, answer, slug ? { kind: 'append', before: before! } : { kind: 'new', title, parent }));
			setReceipt(saved);
			actions.noteWritten(saved.slug);
		} catch (e) {
			setError(errorText(e, t('没能写入笔记')));
		} finally {
			saving.current = false;
			setBusy(false);
		}
	}

	const options = pages.map((page) => <NativeSelectOption key={page.slug} value={page.slug}>{page.title || page.slug} · {page.slug}</NativeSelectOption>);
	const status = receipt?.duplicate ? t('这条回答已写入该笔记，没有重复添加') : t('已写入笔记');
	return (
		<Frame id="ai-write-note" title={t('写入笔记')} description={receipt ? status : t('核对目标和内容，再确认写入。会保留指向原对话的链接。')} className="overflow-y-auto sm:max-w-[560px]" onClose={() => { if (!saving.current) close(); }}>
			{receipt ? <p className="break-words text-sm" data-note-slug={receipt.slug}>{receipt.duplicate ? receipt.slug : [slug ? pages.find((p) => p.slug === slug)?.title : title, receipt.slug].filter(Boolean).join(' · ')}</p> : (
				<fieldset className="grid min-w-0 gap-3 text-sm" disabled={busy}>
					<label className="grid min-w-0 gap-1.5">
						{t('写入位置')}
						<NativeSelect className="w-full min-w-0" value={slug} onChange={(e) => setSlug(e.target.value)}>
							<NativeSelectOption value="">{t('新建笔记')}</NativeSelectOption>
							{current && <NativeSelectOption value={current.slug}>{t('追加到当前页「{title}」', { title: current.title })}</NativeSelectOption>}
							<optgroup label={t('追加到其他页面')}>{options.filter((page) => page.key !== current?.slug)}</optgroup>
						</NativeSelect>
					</label>
					{!slug && <>
						<label className="grid gap-1.5">{t('笔记标题')}<Input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
						<label className="grid min-w-0 gap-1.5">{t('上级页面')}
							<NativeSelect className="w-full min-w-0" value={parent} onChange={(e) => setParent(e.target.value)}>
								<NativeSelectOption value="">{t('最上层')}</NativeSelectOption>
								{options}
							</NativeSelect>
						</label>
					</>}
					<div className="grid min-w-0 gap-1.5">
						<span>{slug ? t('追加预览') : t('正文预览')}</span>
						<div className="max-h-[32vh] overflow-auto rounded-md border p-3 text-sm whitespace-pre-wrap wrap-anywhere" data-note-preview="">
							{slug && before?.slug === slug && tail && <div className="mb-2 border-b pb-2 text-muted-foreground">{tail}</div>}
							{answerBody(answer)}
						</div>
					</div>
				</fieldset>
			)}
			{(busy || error || (slug && !before && !receipt)) && <Status id="ai-write-note-status" error={!!error} text={error || (busy ? t('正在保存…') : t('正在读取…'))} />}
			<Actions>
				<Button type="button" variant="outline" size="sm" disabled={busy} onClick={close}>{receipt ? t('关闭') : t('取消')}</Button>
				{receipt ? <>
					{receipt.undo && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void commit(true)}>{t('撤销追加')}</Button>}
					<Button type="button" size="sm" disabled={busy} onClick={() => { close(); actions.openArticle(receipt.slug); }}>{t('打开笔记')}</Button>
				</> : <>
					{slug && error && <Button type="button" variant="outline" size="sm" onClick={() => setRefresh((n) => n + 1)}>{t('刷新预览')}</Button>}
					<Button type="button" size="sm" disabled={busy || (slug ? before?.slug !== slug || !!error : !title.trim())} onClick={() => void commit()}>{slug ? t('确认追加') : t('确认新建')}</Button>
				</>}
			</Actions>
		</Frame>
	);
}
