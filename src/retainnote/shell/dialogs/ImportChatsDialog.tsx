import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import type { ImportableSession } from '@blog/agent-protocol/conversation.ts';
import { importSessions, listImportableSessions } from '../../api/conversations';
import { when } from '../chat-ui';
import { groupImportCandidates } from './import-groups';
import { emptyLook, listLook } from './TrashDialog';
import { Actions, errorText, Frame, Status } from './Frame';

/**
 * 导入其他 AI 的对话: `done` is given the conversations imported (and those picked that were imported before), and why
 * those that could not be were not.
 */
export type ImportChatsAsk = { done(ids: string[], failed: string[]): void };

const SOURCES: Record<ImportableSession['source'], string> = { 'claude-code': 'Claude Code', codex: 'Codex', pi: 'pi', opencode: 'OpenCode' };
const keyOf = (session: ImportableSession) => `${session.source}:${session.externalId}`;

/**
 * The sessions of the other AIs on this machine (Claude Code, Codex, pi, OpenCode), by the project folder they were had
 * in, the latest first: each its title, the AI and model, how many entries, when. Those ticked are imported as
 * conversations of the AI panel; one imported before says so, and is not imported again.
 */
export function ImportChatsDialog({ done, onClose }: ImportChatsAsk & { onClose(): void }) {
	const field = useRef<HTMLInputElement>(null);
	const [found, setFound] = useState<ImportableSession[] | null>(null);
	const [query, setQuery] = useState('');
	const [chosen, setChosen] = useState<Set<string>>(new Set());
	const [status, setStatus] = useState({ text: t('正在找这台电脑上的对话…'), error: false });
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let gone = false;
		listImportableSessions().then(
			({ sessions, truncated }) => {
				if (gone) return;
				setFound(sessions);
				const cut = truncated.codex ? t('（Codex 只列出最近的 {count} 个）', { count: truncated.codex }) : '';
				setStatus({ text: sessions.length ? t('找到 {count} 个对话{cut}', { count: sessions.length, cut }) : '', error: false });
			},
			(error: unknown) => !gone && setStatus({ text: errorText(error, t('没能列出对话')), error: true }),
		);
		return () => {
			gone = true;
		};
	}, []);

	const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
	const groups = useMemo(() => {
		const shown = (found ?? []).filter((session) => {
			const text = `${session.title} ${session.projectPath ?? ''} ${SOURCES[session.source]} ${session.model ?? ''}`.toLowerCase();
			return words.every((word) => text.includes(word));
		});
		return groupImportCandidates(shown, 'path', { noProject: t('不知道在哪个文件夹'), sources: SOURCES });
	}, [found, query]);

	const toggle = (keys: string[], on: boolean) =>
		setChosen((before) => {
			const next = new Set(before);
			for (const key of keys) {
				if (on) next.add(key);
				else next.delete(key);
			}
			return next;
		});

	async function apply(): Promise<void> {
		const picked = (found ?? []).filter((session) => chosen.has(keyOf(session))).map(({ source, externalId }) => ({ source, externalId }));
		if (!picked.length) return;
		setBusy(true);
		setStatus({ text: t('正在导入 {count} 个对话…', { count: picked.length }), error: false });
		try {
			const { conversations, failed } = await importSessions(picked);
			onClose();
			done(
				conversations.map((entry) => entry.id),
				failed.map((entry) => entry.why),
			);
		} catch (error) {
			setStatus({ text: errorText(error, t('没能导入')), error: true });
			setBusy(false);
		}
	}

	return (
		<Frame
			id="import-chats-dialog"
			title={t('导入其他 AI 的对话')}
			description={t('这台电脑上 Claude Code、Codex、pi、OpenCode 的对话，按项目文件夹分开。导进来的在 AI 面板里能看，也能接着说；再导一次不会重复。')}
			className="sm:max-w-[640px]"
			onClose={onClose}
			focus={() => field.current}
		>
			<label className="flex h-8 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) text-muted-foreground focus-within:border-ring">
				<Search aria-hidden className="size-3.5 flex-none" />
				<input id="import-chats-search" ref={field} className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" placeholder={t('按标题、文件夹或模型找')} value={query} onChange={(event) => setQuery(event.target.value)} />
			</label>
			{found && (
				<ul id="import-chats-list" className={listLook} aria-label={t('找到的对话')}>
					{!groups.length && <li className={emptyLook}>{found.length ? t('没有找到') : t('这台电脑上没有找到别的 AI 的对话')}</li>}
					{groups.map((group) => {
						const open = group.items.filter((session) => !session.imported).map(keyOf);
						const all = open.length > 0 && open.every((key) => chosen.has(key));
						return (
							<li key={group.id} className="import-chats-group grid gap-0.5 py-1" data-project={group.projectPath ?? ''}>
								<div className="flex items-center gap-2 px-2 text-(length:--retainnote-fs-ui)">
									<input type="checkbox" className="accent-foreground" aria-label={t('「{name}」里的全部', { name: group.name })} checked={all} disabled={!open.length} onChange={(event) => toggle(open, event.target.checked)} />
									<span className="import-chats-project flex-none font-medium">{group.name}</span>
									{group.projectPath && (
										<span className="min-w-0 truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={group.projectPath}>
											{group.projectPath}
										</span>
									)}
									<span className="ml-auto flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{t('{count} 个', { count: group.items.length })}</span>
								</div>
								{group.items.map((session) => (
									<label key={keyOf(session)} className={`import-chats-session grid grid-cols-[16px_minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-sm px-2 py-1 pl-6 hover:bg-(--retainnote-hover) ${session.imported ? 'text-muted-foreground' : ''}`} data-key={keyOf(session)}>
										<input type="checkbox" className="accent-foreground" checked={Boolean(session.imported) || chosen.has(keyOf(session))} disabled={Boolean(session.imported)} onChange={(event) => toggle([keyOf(session)], event.target.checked)} />
										<span className="import-chats-title truncate text-(length:--retainnote-fs-ui)" title={session.title}>
											{session.title}
										</span>
										<span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{session.imported ? t('已导入') : when(session.updatedAt)}</span>
										<span className="import-chats-meta col-start-2 col-end-4 truncate text-(length:--retainnote-fs-caption) text-muted-foreground">
											{[SOURCES[session.source], session.model, session.messageCount === null ? t('很长') : t('{count} 条', { count: session.messageCount })].filter(Boolean).join(' · ')}
										</span>
									</label>
								))}
							</li>
						);
					})}
				</ul>
			)}
			<Status id="import-chats-status" {...status} />
			<Actions>
				<Button type="button" size="sm" variant="outline" onClick={onClose}>
					{t('取消')}
				</Button>
				<Button id="import-chats-apply" type="button" size="sm" disabled={busy || !chosen.size} onClick={() => void apply()}>
					{chosen.size ? t('导入 {count} 个', { count: chosen.size }) : t('导入')}
				</Button>
			</Actions>
		</Frame>
	);
}
