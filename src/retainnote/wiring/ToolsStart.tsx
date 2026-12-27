import type { ReactNode } from 'react';
import { FileSearch, Folder, NotebookPen, PanelRight, SquareTerminal, type IconType } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import type { createAiPanel } from '../ai/ai-panel';
import { useStore } from '../common/store';
import { changedIn } from './changed-files';

export type ToolsStartProps = {
	store: ReturnType<typeof createAiPanel>['store'];
	pickNote(): void;
	terminal(): void;
	sidePanel(): void;
};

const MARKS: Record<string, string> = { added: t('新'), changed: t('改'), deleted: t('删') };

function Row({ icon: Icon, label, hint, ...rest }: { icon: IconType; label: string; hint: ReactNode; disabled?: boolean; onClick?: () => void; 'data-file-path'?: string }) {
	return (
		<button type="button" className="tools-start-row" {...rest}>
			<Icon aria-hidden />
			<span className="tools-start-label">{label}</span>
			<span className="tools-start-hint">{hint}</span>
		</button>
	);
}

/**
 * The panel beside a conversation with nothing chosen in it yet: what can be opened there. The files the conversation
 * changed are listed at once; a click on one (or on its folder) is heard by the AI panel's file view, as anywhere a
 * file is named (`data-file-path`, ai/panel/FileView.tsx).
 */
export function ToolsStart({ store, pickNote, terminal, sidePanel }: ToolsStartProps) {
	const { conversation, items } = useStore(store);
	const changed = changedIn(items as ConversationItem[]);
	return (
		<nav className="tools-start" aria-label={t('打开工具')}>
			<Row icon={Folder} label={t('文件')} hint={t('这个对话的文件夹')} disabled={!conversation?.cwd} {...(conversation?.cwd ? { 'data-file-path': `${conversation.cwd.replace(/[\\/]+$/u, '')}/` } : {})} />
			<Row icon={NotebookPen} label={t('笔记')} hint={t('在对话旁边读和改')} onClick={pickNote} />
			<Row icon={SquareTerminal} label={t('终端')} hint={t('与页面共用')} onClick={terminal} />
			<Row icon={PanelRight} label={t('侧面板')} hint={t('当前页的文件、资料库和插件')} onClick={sidePanel} />
			<h2 className="tools-start-head">
				<FileSearch aria-hidden />
				{t('更改')}
				{changed.length > 0 && <span className="tools-start-hint">{changed.length}</span>}
			</h2>
			{changed.length === 0 ? (
				<p className="tools-start-empty">{t('这个对话还没有改过文件')}</p>
			) : (
				<ul>
					{changed.map(({ file, item, where }) => (
						<li key={`${where}:${file.path}`}>
							<button type="button" className="tools-start-row" title={file.path} data-file-path={file.path} data-file-changes={item} data-file-changes-where={where}>
								<span className="tools-start-mark">{MARKS[file.status]}</span>
								<span className="tools-start-path">{file.path}</span>
								{file.added !== undefined && (
									<span className="tools-start-lines">
										<span className="is-added">{`+${file.added}`}</span> <span className="is-removed">{`−${file.removed ?? 0}`}</span>
									</span>
								)}
							</button>
						</li>
					))}
				</ul>
			)}
		</nav>
	);
}
