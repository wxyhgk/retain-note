import { useState } from 'react';

import { FileSearch } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { ChangedFile, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { Diff, useItems } from './item-base';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';

/** What a turn changed of the notes, as an item of the AI panel: each file, its change, put back. */

const CHANGE_MARKS: Record<string, string> = { added: t('新'), changed: t('改'), deleted: t('删') };

type ChangesItem = Extract<ConversationItem, { kind: 'changes' }>;

/** How much a turn changed: lines added and taken away, over its files. */
const linesOf = (item: ChangesItem) => ({ added: item.files.reduce((sum, file) => sum + (file.added ?? 0), 0), removed: item.files.reduce((sum, file) => sum + (file.removed ?? 0), 0) });

/**
 * The quiet line saying what a turn changed (✎ 改了 3 个文件 +12 −3 ›), opening its files: on a line of its own, or at
 * the end of the row under the answer that ends the turn (Items.tsx, `ai.answer.changes`: its lines then said when there
 * is room, else on hover). A Collapsible's trigger: what it opens is ChangesFiles, in the same Collapsible.
 */
export function ChangesHead({ item, ...attrs }: { item: ChangesItem; 'data-ui-id'?: string }) {
	const undone = item.undone?.length ?? 0;
	const { added, removed } = linesOf(item);
	const lines = [added > 0 ? `+${added}` : '', removed > 0 ? `−${removed}` : ''].filter(Boolean).join(' ');
	return (
		<CollapsibleTrigger asChild>
			<button {...attrs} type="button" className="ai-changes-head" title={[t('改了 {count} 个文件', { count: item.files.length }), lines].filter(Boolean).join(' ')}>
				<span aria-hidden>✎</span>
				<span className="ai-changes-count" data-short={t('{count} 个文件', { count: item.files.length })}>{t('改了 {count} 个文件', { count: item.files.length })}</span>
				{added > 0 && <span className="is-added">{`+${added}`}</span>}
				{removed > 0 && <span className="is-removed">{`−${removed}`}</span>}
				{undone > 0 && <span>{t('· 撤销了 {count} 个', { count: undone })}</span>}
				<span className="ai-changes-chevron" aria-hidden>
					›
				</span>
			</button>
		</CollapsibleTrigger>
	);
}

/**
 * What a turn changed, opened: each file, its change looked at, put back as it was before the turn (撤销), or all of
 * them. A picture or a large file changed is not kept as it was: it cannot be put back (one made can: taken away).
 * `of`: another conversation's (a 子 AI's, on its card: TeamCard.tsx), `working` whether it is at work.
 */
export function ChangesFiles({ item, of, working: busy }: { item: ChangesItem; of?: string; working?: boolean }) {
	const { actions, conversation } = useItems();
	const [looked, setLooked] = useState<string | null>(null);
	const [texts, setTexts] = useState<{ path: string; before: string | null; after: string | null } | null>(null);
	const undone = new Set(item.undone ?? []);
	const undoable = (file: ChangedFile) => !undone.has(file.path) && (file.copied || file.status === 'added');
	const left = item.files.filter(undoable);
	const working = busy ?? conversation?.state === 'running';
	const look = (path: string) => {
		if (looked === path) return setLooked(null);
		setLooked(path);
		setTexts(null);
		actions.changeOf(item.id, path, of).then(setTexts, () => setTexts({ path, before: null, after: null }));
	};
	return (
		<>
			<ul>
				{item.files.map((file) => (
					<li key={file.path} className={`ai-change is-${file.status}${undone.has(file.path) ? ' is-undone' : ''}`}>
						<div className="ai-change-row">
							<span className="ai-change-mark" title={file.status === 'added' ? t('新建') : file.status === 'deleted' ? t('删除') : t('修改')}>
								{CHANGE_MARKS[file.status]}
							</span>
							<button type="button" className="ai-change-path" title={t('看改动')} aria-expanded={looked === file.path} onClick={() => look(file.path)}>
								{file.path}
							</button>
							<span className="ai-change-lines">{file.added !== undefined ? `+${file.added} −${file.removed ?? 0}` : ''}</span>
							{/* Looked at beside the conversation: its change and the whole file (FileView.tsx). */}
							<button type="button" className="ai-change-look" title={t('查看文件')} aria-label={t('查看 {path}', { path: file.path })} data-file-path={file.path} data-file-changes={item.id} data-file-changes-of={of}>
								<FileSearch aria-hidden />
							</button>
							{undone.has(file.path) ? (
								<span className="ai-change-undone">{t('已撤销')}</span>
							) : (
								<button
									type="button"
									className="ai-change-undo"
									disabled={working || !undoable(file)}
									title={undoable(file) ? t('放回这一轮之前的样子') : t('图片、视频、大文件没有留底，放不回去')}
									onClick={() => actions.undoChanges(item.id, [file.path], of)}
								>
									{t('撤销')}
								</button>
							)}
						</div>
						{looked === file.path &&
							(texts ? (
								texts.before === null && texts.after === null ? (
									<p className="ai-change-note">{t('不是文本文件，看不了改动')}</p>
								) : (
									// A file's last line break is not a line of its own.
									<Diff bare path={file.path} before={(texts.before ?? '').replace(/\n$/u, '')} after={(texts.after ?? '').replace(/\n$/u, '')} />
								)
							) : (
								<p className="ai-change-note">…</p>
							))}
					</li>
				))}
			</ul>
			{left.length > 1 && (
				<button type="button" className="ai-changes-undo-all" disabled={working} onClick={() => actions.undoChanges(item.id, null, of)}>
					{t('全部撤销')}
				</button>
			)}
		</>
	);
}

/**
 * What a turn changed, as an item of its own (a turn with no answer to put it under, a 子 AI's card): one quiet line;
 * opened, its files (ChangesFiles). `bare`: under a head of its own already: the files only, open.
 */
export function Changes({ item, of, working, bare = false }: { item: ChangesItem; of?: string; working?: boolean; bare?: boolean }) {
	const [open, setOpen] = useState(bare);
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-changes${bare ? ' is-bare' : ''}`}>
				{!bare && <ChangesHead item={item} />}
				<CollapsibleContent className="ai-changes-body">
					<ChangesFiles item={item} {...(of !== undefined ? { of } : {})} {...(working !== undefined ? { working } : {})} />
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}
