import { useEffect, useRef, useState, type ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { FoundConversation } from '@blog/agent-protocol/conversation.ts';
import { searchConversations } from '../../api/conversations';
import { when } from '../chat-ui';
import { emptyLook, listLook } from './TrashDialog';
import { errorText, Frame, Status } from './Frame';

/** 搜索对话: `open` shows the conversation chosen; `query`: the words to begin with. */
export type ChatSearchAsk = { open(id: string): void; query?: string };

/** `text` with `words` marked where they are (any case). */
function marked(text: string, words: string[]): ReactNode[] {
	const lower = text.toLowerCase();
	const parts: ReactNode[] = [];
	let at = 0;
	while (at < text.length) {
		const next = words.map((word) => ({ word, index: lower.indexOf(word, at) })).filter((hit) => hit.index >= 0).sort((a, b) => a.index - b.index)[0];
		if (!next) break;
		if (next.index > at) parts.push(text.slice(at, next.index));
		parts.push(<mark key={next.index} className="bg-transparent font-semibold text-foreground">{text.slice(next.index, next.index + next.word.length)}</mark>);
		at = next.index + next.word.length;
	}
	parts.push(text.slice(at));
	return parts;
}

/**
 * The conversations of the AI panel found by their words (in their titles, in what the author and the AI said), the
 * latest first, each with where; Enter or a click opens the one chosen.
 */
export function ChatSearchDialog({ open, query: asked = '', onClose }: ChatSearchAsk & { onClose(): void }) {
	const field = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState(asked);
	const [found, setFound] = useState<FoundConversation[] | null>(null);
	const [current, setCurrent] = useState(0);
	const [status, setStatus] = useState({ text: '', error: false });
	const words = query.toLowerCase().split(/\s+/u).filter(Boolean);

	useEffect(() => {
		if (!words.length) {
			setFound(null);
			return;
		}
		let gone = false;
		const timer = setTimeout(() => {
			searchConversations(query).then(
				(results) => {
					if (gone) return;
					setFound(results);
					setCurrent(0);
					setStatus({ text: '', error: false });
				},
				(error: unknown) => !gone && setStatus({ text: errorText(error, t('没能搜索')), error: true }),
			);
		}, 150);
		return () => {
			gone = true;
			clearTimeout(timer);
		};
	}, [query]);

	const choose = (entry: FoundConversation | undefined) => {
		if (!entry) return;
		onClose();
		open(entry.id);
	};

	return (
		<Frame id="chat-search-dialog" title={t('搜索对话')} description={t('在所有对话的标题、你说的话和 AI 的回答里找；空格隔开的词都要有。')} className="sm:max-w-[600px]" onClose={onClose} focus={() => field.current}>
			<input
				ref={field}
				id="chat-search-input"
				className="h-9 rounded-md border border-input bg-transparent px-3 text-(length:--retainnote-fs-body) outline-none focus-visible:border-ring"
				placeholder={t('搜索…')}
				value={query}
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing) return;
					if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
						event.preventDefault();
						const count = found?.length ?? 0;
						if (count) setCurrent((current + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
					} else if (event.key === 'Enter') {
						event.preventDefault();
						choose(found?.[current]);
					}
				}}
			/>
			<Status id="chat-search-status" text={status.text} error={status.error} />
			{found && (
				<ul id="chat-search-results" className={listLook} role="listbox" aria-label={t('找到的对话')}>
					{!found.length && <li className={emptyLook}>{t('没有找到')}</li>}
					{found.map((entry, index) => (
						<li key={entry.id} role="option" aria-selected={index === current}>
							<button
								type="button"
								data-chat={entry.id}
								className={`chat-search-result grid w-full gap-0.5 rounded-sm px-2 py-1.5 text-left hover:bg-(--retainnote-hover) ${index === current ? 'bg-accent' : ''}`}
								onMouseEnter={() => setCurrent(index)}
								onClick={() => choose(entry)}
							>
								<span className="flex items-baseline gap-2">
									<span className="min-w-0 flex-1 truncate text-(length:--retainnote-fs-ui) font-medium">{marked(entry.title || t('新对话'), words)}</span>
									<span className="flex-none text-(length:--retainnote-fs-caption) text-muted-foreground">{`${entry.agent.name} · ${when(entry.updated)}`}</span>
								</span>
								{entry.hits.map((hit, at) => (
									<span key={at} className="chat-search-hit truncate text-(length:--retainnote-fs-caption) text-muted-foreground">
										{hit.kind === 'user' ? t('你：') : t('AI：')}
										{marked(hit.text, words)}
									</span>
								))}
							</button>
						</li>
					))}
				</ul>
			)}
		</Frame>
	);
}
