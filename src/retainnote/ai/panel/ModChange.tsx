import { useState } from 'react';

import { Puzzle } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { undoModChange } from '../../api/mods';
import { errorText } from '../../shell/dialogs/Frame';
import { useItems } from './item-base';

const MARKS: Record<string, string> = { added: t('新'), changed: t('改'), deleted: t('删') };

/**
 * 改了什么: a 改装 the AI made or undid (its `mod-change` item, after its tool): which mod, its version, each file changed;
 * 撤销 puts the mod back as it was before (a version of its own: undone again from 设置 › 插件 or by the AI). In the
 * look of the files a turn changed (Changes.tsx).
 */
export function ModChange({ item }: { item: Extract<ConversationItem, { kind: 'mod-change' }> }) {
	const { conversation } = useItems();
	const [busy, setBusy] = useState(false);
	const [said, setSaid] = useState('');
	const undo = async () => {
		if (!conversation) return;
		setBusy(true);
		setSaid('');
		try {
			await undoModChange(conversation.id, item.id);
		} catch (error) {
			setSaid(errorText(error, t('没能撤销')));
		} finally {
			setBusy(false);
		}
	};
	const words = item.action === 'undo' ? t('撤销了改装 {name}', { name: item.mod }) : item.before === null ? t('新建了改装 {name}', { name: item.mod }) : t('改了改装 {name}', { name: item.mod });
	return (
		<div className="ai-changes ai-mod-change" data-mod-change={item.id} data-mod={item.mod}>
			<div className="ai-mod-change-head">
				<Puzzle aria-hidden />
				<span className="ai-mod-change-words">{words}</span>
				<span className="ai-mod-change-version">{t('第 {n} 版', { n: item.version })}</span>
				{item.undone ? (
					<span className="ai-change-undone">{t('已撤销')}</span>
				) : (
					<button type="button" className="ai-change-undo" disabled={busy} title={item.before === null ? t('去掉这个改装') : t('回到第 {n} 版', { n: item.before })} onClick={() => void undo()}>
						{t('撤销')}
					</button>
				)}
			</div>
			{item.note && <p className="ai-mod-change-note">{item.note}</p>}
			<ul className="ai-mod-change-files">
				{item.files.map((file) => (
					<li key={file.path} className={`ai-change is-${file.status}${item.undone ? ' is-undone' : ''}`}>
						<span className="ai-change-mark">{MARKS[file.status]}</span>
						<span className="ai-mod-change-path">{file.path}</span>
					</li>
				))}
			</ul>
			{said && <p className="ai-change-note is-error">{said}</p>}
		</div>
	);
}
