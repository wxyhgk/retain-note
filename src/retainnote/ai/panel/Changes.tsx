import { useState } from 'react';

import { FileSearch } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { ChangedFile, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import type { ChangeWhere } from '../../api/conversations.ts';
import { Diff, useItems } from './item-base';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';

/**
 * What a turn changed, as an item of the AI panel: each file, its change, put back. The notes' files by their paths;
 * those of the conversation's own working folder (its `workspace`: a 子 AI's, its parent's) under 对话文件夹, by their
 * paths from it.
 */

const CHANGE_MARKS: Record<string, string> = { added: t('新'), changed: t('改'), deleted: t('删') };

type ChangesItem = Extract<ConversationItem, { kind: 'changes' }>;

/** All the files a turn changed, the notes' and its own folder's. */
const allFiles = (item: ChangesItem) => [...item.files, ...(item.workspace?.files ?? [])];

/** How much a turn changed: lines added and taken away, over its files. */
const linesOf = (item: ChangesItem) => ({ added: allFiles(item).reduce((sum, file) => sum + (file.added ?? 0), 0), removed: allFiles(item).reduce((sum, file) => sum + (file.removed ?? 0), 0) });

/**
 * The quiet line saying what a turn changed (✎ 改了 3 个文件 +12 −3 ›), opening its files: on a line of its own, or at
 * the end of the row under the answer that ends the turn (Items.tsx, `ai.answer.changes`: its lines then said when there
 * is room, else on hover). A Collapsible's trigger: what it opens is ChangesFiles, in the same Collapsible.
 */
export function ChangesHead({ item, ...attrs }: { item: ChangesItem; 'data-ui-id'?: string }) {
	const undone = (item.undone?.length ?? 0) + (item.workspace?.undone?.length ?? 0);
	const count = allFiles(item).length;
	const { added, removed } = linesOf(item);
	const lines = [added > 0 ? `+${added}` : '', removed > 0 ? `−${removed}` : ''].filter(Boolean).join(' ');
	return (
		<CollapsibleTrigger asChild>
			<button {...attrs} type="button" className="ai-changes-head" title={[t('改了 {count} 个文件', { count }), lines].filter(Boolean).join(' ')}>
				<span aria-hidden>✎</span>
				<span className="ai-changes-count" data-short={t('{count} 个文件', { count })}>{t('改了 {count} 个文件', { count })}</span>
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

/** Whether a file changed can be put back: not yet, and kept as it was (one made can always be taken away). */
const undoable = (file: ChangedFile, undone: Set<string>) => !undone.has(file.path) && (file.copied || file.status === 'added');

/**
 * What a turn changed, opened: each file, its change looked at, put back as it was before the turn (撤销), or all of
 * them. A picture or a large file changed is not kept as it was: it cannot be put back (one made can: taken away).
 * `of`: another conversation's (a 子 AI's, on its card: TeamCard.tsx), `working` whether it is at work.
 */
export function ChangesFiles({ item, of, working: busy }: { item: ChangesItem; of?: string; working?: boolean }) {
	const { actions, conversation } = useItems();
	const working = busy ?? conversation?.state === 'running';
	const notesUndone = new Set(item.undone ?? []);
	const workspace = item.workspace?.files.length ? item.workspace : null;
	const workspaceUndone = new Set(workspace?.undone ?? []);
	const left = item.files.filter((file) => undoable(file, notesUndone)).length + (workspace?.files.filter((file) => undoable(file, workspaceUndone)).length ?? 0);
	return (
		<>
			{item.files.length > 0 && (
				<>
					{workspace && <p className="ai-changes-group">{t('笔记')}</p>}
					<ChangedList item={item} files={item.files} undone={notesUndone} where="notes" working={working} {...(of !== undefined ? { of } : {})} />
				</>
			)}
			{workspace && (
				<>
					<p className="ai-changes-group" data-changes-where="workspace" title={t('这个对话自己的工作文件夹，路径从那里算起')}>
						{t('对话文件夹')}
					</p>
					<ChangedList item={item} files={workspace.files} undone={workspaceUndone} where="workspace" working={working} {...(of !== undefined ? { of } : {})} />
				</>
			)}
			{left > 1 && (
				<button type="button" className="ai-changes-undo-all" disabled={working} onClick={() => actions.undoChanges(item.id, null, of)}>
					{t('全部撤销')}
				</button>
			)}
		</>
	);
}

/** The files of one place a turn changed (the notes, or the conversation's own folder): each looked at, put back. */
function ChangedList({ item, files, undone, where, working, of }: { item: ChangesItem; files: ChangedFile[]; undone: Set<string>; where: ChangeWhere; working: boolean; of?: string }) {
	const { actions } = useItems();
	const [looked, setLooked] = useState<string | null>(null);
	const [texts, setTexts] = useState<{ path: string; before: string | null; after: string | null } | null>(null);
	const look = (path: string) => {
		if (looked === path) return setLooked(null);
		setLooked(path);
		setTexts(null);
		actions.changeOf(item.id, path, of, where).then(setTexts, () => setTexts({ path, before: null, after: null }));
	};
	const undo = (path: string) => actions.undoChanges(item.id, where === 'workspace' ? { paths: [], workspace: [path] } : { paths: [path], workspace: [] }, of);
	return (
		<ul data-changes-where={where}>
			{files.map((file) => (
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
						<button
							type="button"
							className="ai-change-look"
							title={t('查看文件')}
							aria-label={t('查看 {path}', { path: file.path })}
							data-file-path={file.path}
							data-file-changes={item.id}
							data-file-changes-of={of}
							data-file-changes-where={where === 'workspace' ? where : undefined}
						>
							<FileSearch aria-hidden />
						</button>
						{undone.has(file.path) ? (
							<span className="ai-change-undone">{t('已撤销')}</span>
						) : (
							<button
								type="button"
								className="ai-change-undo"
								disabled={working || !undoable(file, undone)}
								title={undoable(file, undone) ? t('放回这一轮之前的样子') : t('图片、视频、大文件没有留底，放不回去')}
								onClick={() => undo(file.path)}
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
