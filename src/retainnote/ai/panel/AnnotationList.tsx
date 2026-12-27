import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquarePlus, X } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { chatFileRoots, readChatFile } from '../../api/chat-files';
import { useStore } from '../../common/store';
import { showToast } from '../../common/toast';
import type { PanelActions, PanelState } from './panel-state';
import { openFileView } from './file-view-state';
import { showAnswerPassage } from './answer-passage';
import { anchorName, annotate, annotations, fileLocationMatches, saveAnnotations, stageAnnotations, type Anchor, type Annotation } from './annotations';

export function AnnotateSelection({ id, actions }: { id: string; actions: PanelActions }) {
	return <button type="button" className="ai-context-attach" title={t('批注选中的正文')} aria-label={t('批注选中的正文')}
		onMouseDown={event => event.preventDefault()} onClick={() => {
			const source = actions.noteAnchor();
			if (!source) return showToast(t('请重新选择正文'));
			annotate(id, source);
		}}>
		<MessageSquarePlus aria-hidden />
	</button>;
}

/** From Kettu: src/renderer/src/features/files/file-review-actions.ts. Never resolve a basename alone. */
async function jump(source: Anchor, { id, cwd }: NonNullable<PanelState['conversation']>, actions: PanelActions) {
	if (source.kind === 'answer') return showAnswerPassage(id, source);
	if (source.kind === 'note') {
		if (!await actions.showNoteAnchor(source)) showToast(t('原句已改变或无法确认位置，请重新选择正文后点「重新定位」'));
		return;
	}
	const { blog } = await chatFileRoots();
	const path = blog + '/' + source.slug + '/' + source.path;
	const file = await readChatFile(id, path);
	if (file.kind !== 'text') throw new Error();
	const matches = fileLocationMatches(source, file.text);
	openFileView({ conversation: id, cwd, path, lines: matches ? { from: source.from, to: source.to } : null });
	if (!matches) showToast(t('当前行与批注原句不符，请复核行号和未保存的改动'));
}

export function Annotations({ conversation, draft, actions, selection }: {
	conversation: NonNullable<PanelState['conversation']>; draft: string; actions: PanelActions; selection: boolean;
}) {
	const id = conversation.id;
	const { list, unsaved } = useStore(annotations(id));
	const [open, setOpen] = useState(true);
	const previous = useRef(list.length);
	const last = useRef<HTMLTextAreaElement>(null);
	useLayoutEffect(() => {
		if (list.length > previous.current) {
			setOpen(true);
			const frame = requestAnimationFrame(() => {
				last.current?.focus({ preventScroll: true });
				last.current?.scrollIntoView({ block: 'nearest' });
			});
			previous.current = list.length;
			return () => cancelAnimationFrame(frame);
		}
		previous.current = list.length;
	}, [list.length]);
	if (!list.length) return null;

	function change(note: Annotation, edits?: Partial<Annotation>) {
		const left = edits ? list.map(item => item === note ? { ...item, ...edits, staged: undefined } : item) : list.filter(item => item !== note);
		saveAnnotations(id, left);
		// Remove only an intact staged paragraph. Preserve anything typed independently in the prompt.
		if (note.staged && draft.includes(note.staged)) actions.type(draft.replace(note.staged, '').trimEnd());
	}
	const included = (note: Annotation) => Boolean(note.staged && draft.includes(note.staged));
	const complete = list.every(included);
	return (
		<div className="ai-annotations">
			<div className="ai-annotations-head">
				<button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
					{open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}{t('批注 {count}', { count: list.length })}
				</button>
				<button type="button" disabled={complete || list.some(note => !note.question.trim())} onClick={() => {
					const merged = stageAnnotations(list, draft);
					saveAnnotations(id, merged.list);
					actions.ask(merged.draft);
					setOpen(false);
				}}>{complete ? t('已合并到草稿') : t('合并到草稿')}</button>
			</div>
			{unsaved && <p role="alert">{t('本机存储不足，批注仅在当前窗口保留')}</p>}
			{open && <div className="ai-annotations-list">
				{list.map((note, i) => (
					<div key={note.id} className="ai-annotation">
						<div>
							<button type="button" className="ai-annotation-jump" title={t('跳回原句 · {name}', { name: anchorName(note.source) })}
								onClick={() => void jump(note.source, conversation, actions).catch(() => showToast(t('没有找到原文件或页面，可能已移动或改名，请复核批注')))}>
								{anchorName(note.source)}
							</button>
							{selection && note.source.kind === 'note' && <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => {
								const source = actions.noteAnchor();
								if (source) change(note, { source });
							}}>{t('重新定位')}</button>}
							<button type="button" aria-label={t('删除批注 {number}', { number: i + 1 })} onClick={() => change(note)}><X aria-hidden /></button>
						</div>
						<blockquote title={note.source.text}>{note.source.text}</blockquote>
						<textarea rows={2} ref={i === list.length - 1 ? last : undefined} aria-label={t('批注问题 {number}', { number: i + 1 })}
							placeholder={t('针对这段原文提问…')} value={note.question} onChange={event => change(note, { question: event.target.value })} />
					</div>
				))}
			</div>}
		</div>
	);
}
