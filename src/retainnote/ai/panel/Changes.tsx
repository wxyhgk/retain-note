import { useState } from 'react';

import { FileSearch } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { ChangedFile, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { Diff, useItems } from './item-base';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';

/** What a turn changed of the notes, as an item of the AI panel: each file, its change, put back. */

const CHANGE_MARKS: Record<string, string> = { added: t('新'), changed: t('改'), deleted: t('删') };

/**
 * What a turn changed, at its end: one quiet line (改了 3 个文件 +12 −3); opened, each file, its change looked at,
 * put back as it was before the turn (撤销), or all of them. A picture or a large file changed is not kept as it was:
 * it cannot be put back (one made can: taken away).
 */
export function Changes({ item, of, working: busy, bare = false }: { item: Extract<ConversationItem, { kind: 'changes' }>; of?: string; working?: boolean; bare?: boolean }) {
	// `of`: another conversation's (a 子 AI's, on its card: TeamCard.tsx), `working` whether it is at work; `bare`, under
	// a head of its own already: the files only, open.
	const { actions, conversation } = useItems();
	const [open, setOpen] = useState(bare);
	const [looked, setLooked] = useState<string | null>(null);
	const [texts, setTexts] = useState<{ path: string; before: string | null; after: string | null } | null>(null);
	const undone = new Set(item.undone ?? []);
	const undoable = (file: ChangedFile) => !undone.has(file.path) && (file.copied || file.status === 'added');
	const left = item.files.filter(undoable);
	const added = item.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
	const removed = item.files.reduce((sum, file) => sum + (file.removed ?? 0), 0);
	const working = busy ?? conversation?.state === 'running';
	const look = (path: string) => {
		if (looked === path) return setLooked(null);
		setLooked(path);
		setTexts(null);
		actions.changeOf(item.id, path, of).then(setTexts, () => setTexts({ path, before: null, after: null }));
	};
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-changes${bare ? ' is-bare' : ''}`}>
				{!bare && <CollapsibleTrigger asChild>
					<button type="button" className="ai-changes-head">
						<span aria-hidden>✎</span>
						<span>{t('改了 {count} 个文件', { count: item.files.length })}</span>
						{added > 0 && <span className="is-added">{`+${added}`}</span>}
						{removed > 0 && <span className="is-removed">{`−${removed}`}</span>}
						{undone.size > 0 && <span>{t('· 撤销了 {count} 个', { count: undone.size })}</span>}
						<span className="ai-changes-chevron" aria-hidden>
							›
						</span>
					</button>
				</CollapsibleTrigger>}
				<CollapsibleContent className="ai-changes-body">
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
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}
