import { useEffect, useRef, useState } from 'react';
import { Archive, Plus, Trash2 } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { changeStash, stashedTexts, stashKey, STASH_LIMIT, type StashChange, type StashedText } from './draft-stash';

/** A separate shelf for each conversation. The composer still owns the one active draft. */
export function DraftStash({ conversation, draft, attached, replace }: {
	conversation: string;
	draft: string;
	attached: boolean;
	replace(text: string): void;
}) {
	const [open, setOpen] = useState(false);
	const [entries, setEntries] = useState(() => stashedTexts(conversation));
	const [removed, setRemoved] = useState<StashedText | undefined>();
	const [error, setError] = useState('');
	const returning = useRef(false);
	useEffect(() => {
		const refresh = (event: StorageEvent) => {
			if (event.key === stashKey(conversation) || !event.key) setEntries(stashedTexts(conversation));
		};
		window.addEventListener('storage', refresh);
		return () => window.removeEventListener('storage', refresh);
	}, [conversation]);

	const unavailable = t('无法读写本机暂存的草稿，输入内容已保留');
	const plain = t('只能暂存和交换纯文字，请先移除附件或引用');
	const change = (action: StashChange) => {
		const result = changeStash(conversation, action, draft, attached);
		if ('error' in result) {
			setEntries(stashedTexts(conversation));
			setError({
				attached: plain,
				long: t('草稿过长，无法暂存'),
				empty: t('请先写下要暂存的内容'),
				full: t('此对话最多暂存 {count} 条草稿，请先删除一条', { count: STASH_LIMIT }),
				missing: t('这条草稿已被取走'),
				storage: unavailable,
			}[result.error]);
			return;
		}
		setError('');
		setEntries(result.entries);
		setRemoved(result.removed);
		if (result.replace !== undefined) {
			returning.current = true;
			setOpen(false);
			replace(result.replace);
		}
	};
	const label = t('暂存草稿');
	return (
		<Popover open={open} onOpenChange={(next) => {
			if (next) {
				returning.current = false;
				setEntries(stashedTexts(conversation));
				setError('');
				setRemoved(undefined);
			}
			setOpen(next);
		}}>
			<PopoverTrigger asChild>
				<button type="button" className="ai-draft-stash" aria-label={label} title={label}>
					<Archive aria-hidden />
					{entries && entries.length > 0 && <span>{entries.length}</span>}
				</button>
			</PopoverTrigger>
			<PopoverContent bare className="ai-stash-panel" side="top" align="start" sideOffset={8} collisionPadding={12}
				aria-label={label} onCloseAutoFocus={(event) => { if (returning.current) event.preventDefault(); }}>
				<header>
					<strong>{label}</strong>
					<button type="button" onClick={() => change({ kind: 'save' })} disabled={!entries || attached || !draft.trim()}>
						<Plus aria-hidden />{t('暂存当前输入')}
					</button>
				</header>
				<p>{t('仅保存在本机，不会自动发送。取回时会暂存当前输入。')}</p>
				{(error || !entries || attached) && <p role="status">{error || (!entries ? unavailable : plain)}</p>}
				{entries?.length === 0 && !removed && <p>{t('此对话还没有暂存的草稿')}</p>}
				{removed && <button type="button" onClick={() => change({ kind: 'undo', entry: removed })}>{t('撤销删除')}</button>}
				<ul>
					{entries?.map(({ id, text }) => (
						<li key={id}>
							<button type="button" disabled={attached} onClick={() => change({ kind: 'take', id })} title={text}>
								<span>{text}</span>
							</button>
							<button type="button" onClick={() => change({ kind: 'remove', id })} aria-label={t('删除暂存草稿')}><Trash2 aria-hidden /></button>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}
