import { useState } from 'react';


import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { useItems } from './item-base';

/** The memory, as items of the AI panel: 记住这条？ (a preference offered), 记下了 (what a turn wrote, to be undone). */

/**
 * 记住这条？: a preference the author said in the turn before, offered quietly (a gray card, the author's own words
 * under it): 记住 adds it to the preferences every AI reads first, 不用 takes it away. Remembered, a line saying so.
 */
export function Memory({ item }: { item: Extract<ConversationItem, { kind: 'memory' }> }) {
	const { actions } = useItems();
	const [sent, setSent] = useState(false);
	if (item.kept) return <p className="ai-memory is-kept">{t('已记住：{text}', { text: item.text })}</p>;
	const answer = (keep: boolean) => {
		setSent(true);
		actions.answerMemory(item.id, keep);
	};
	return (
		<div className="ai-memory" role="group" aria-label={t('记住这条？')}>
			<p className="ai-memory-ask">{t('记住这条？')}</p>
			<p className="ai-memory-text">{item.text}</p>
			<p className="ai-memory-quote" title={t('你的原话')}>
				{t('「{quote}」', { quote: item.quote })}
			</p>
			<div className="ai-memory-actions">
				<button type="button" className="is-keep" disabled={sent} onClick={() => answer(true)}>
					{t('记住')}
				</button>
				<button type="button" disabled={sent} onClick={() => answer(false)}>
					{t('不用')}
				</button>
			</div>
		</div>
	);
}

/**
 * 记下了: what the turn before wrote into the AIs' memory (.agents/memory), told the author, not hidden from them: each
 * file, the lines added and taken out; 撤销 puts it back as it was. Quiet as 记住这条？ is (a gray card).
 */
export function Remembered({ item }: { item: Extract<ConversationItem, { kind: 'remembered' }> }) {
	const { actions } = useItems();
	const [sent, setSent] = useState(false);
	const lines = item.changes.reduce((sum, change) => sum + change.added.length + change.removed.length, 0);
	return (
		<details className={`ai-remembered${item.undone ? ' is-undone' : ''}`} open={!item.undone && lines <= 6}>
			<summary>
				<span className="ai-remembered-title">{item.undone ? t('撤销了记忆的改动') : t('记下了')}</span>
				<span className="ai-remembered-files">{item.changes.map((change) => change.path).join('、')}</span>
			</summary>
			{item.changes.map((change) => (
				<div key={change.path} className="ai-remembered-file">
					{item.changes.length > 1 || change.large || change.before === null || change.after === null ? (
						<p className="ai-remembered-path">{change.large ? change.path : change.before === null ? t('新建 {path}', { path: change.path }) : change.after === null ? t('删掉了 {path}', { path: change.path }) : change.path}</p>
					) : null}
					{change.after === null && !change.large
						? null
						: change.added.map((line, at) => (
								<p key={`+${at}`} className="ai-remembered-line is-added">
									{line}
								</p>
							))}
					{change.removed.map((line, at) => (
						<p key={`-${at}`} className="ai-remembered-line is-removed" title={t('去掉的')}>
							{line}
						</p>
					))}
					{change.more ? <p className="ai-remembered-more">{t('还有 {count} 行没列出', { count: change.more })}</p> : null}
				</div>
			))}
			{item.kept?.length ? <p className="ai-remembered-more">{t('{files} 没有撤销：之后又改过，或者太大', { files: item.kept.join('、') })}</p> : null}
			<div className="ai-memory-actions">
				{item.undone ? null : (
					<button
						type="button"
						disabled={sent}
						onClick={() => {
							setSent(true);
							actions.undoRemembered(item.id);
						}}
					>
						{t('撤销')}
					</button>
				)}
				<button
					type="button"
					onClick={() => {
						// At what it wrote: the file, its first line added (an entry, as the page finds it).
						const written = item.changes.find((change) => change.after !== null);
						actions.openMemory(written?.path, written?.added.find((line) => /^[-*]\s/u.test(line)));
					}}
				>
					{t('查看记忆')}
				</button>
			</div>
		</details>
	);
}
