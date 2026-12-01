import { useEffect, useMemo, useState } from 'react';

import { Copy, RefreshCw } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { Tip } from '../../ui/tooltip';
import type { Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { cn } from '@retainnote/lib/utils';
import { conversationDigest, makeConversationDigest, type Digest, type DigestShown } from '../../api/digest';
import { watchDigests } from '../../common/disk-events';

/**
 * 要点 (server/ai/chat-digest.mjs): what the conversation came to, at its top, so it need not be read again — its
 * conclusions, numbers and parameters, commands, what went wrong and how it was put right, what is still open. A line
 * each, tagged by its kind; clicked, the conversation where it was said. Four lines till 展开; 更新要点 once it was
 * spoken to since, 复制 as Markdown. None yet: a quiet line saying it comes by itself (现在整理), for a conversation
 * with something in it; nothing for a short one, nor when there is no cheap model to make it.
 */

/** The lines shown before 展开. */
const FOLDED = 4;

type Line = { key: string; section: keyof typeof TAGS; from: string; text: string; code?: string; fix?: string };

/** Each kind's tag, short (the panel is narrow), and its whole name as the pointer rests on it. */
const TAGS = {
	conclusions: { tag: t('结论'), name: t('结论') },
	numbers: { tag: t('数字'), name: t('关键数字和参数') },
	commands: { tag: t('命令'), name: t('用过的命令和代码') },
	pitfalls: { tag: t('踩坑'), name: t('踩过的坑和怎么解决的') },
	open: { tag: t('待解决'), name: t('还没解决的') },
} as const;

/** A 要点's lines, in the order of its kinds. */
function linesOf(digest: Digest): Line[] {
	const lines: Line[] = [];
	const add = (section: Line['section'], entries: Array<{ from: string }>, line: (entry: never) => Omit<Line, 'key' | 'section' | 'from'>) =>
		entries.forEach((entry, index) => lines.push({ key: `${section}-${index}`, section, from: entry.from, ...line(entry as never) }));
	add('conclusions', digest.conclusions ?? [], (entry: { text: string }) => ({ text: entry.text }));
	add('numbers', digest.numbers ?? [], (entry: { text: string }) => ({ text: entry.text }));
	add('commands', digest.commands ?? [], (entry: { text: string; code: string }) => ({ text: entry.text, code: entry.code }));
	add('pitfalls', digest.pitfalls ?? [], (entry: { problem: string; fix: string }) => ({ text: entry.problem, fix: entry.fix }));
	add('open', digest.open ?? [], (entry: { text: string }) => ({ text: entry.text }));
	return lines;
}

/** When it was made, as 11-22 10:30. */
function when(ms: number): string {
	const date = new Date(ms);
	const two = (value: number) => String(value).padStart(2, '0');
	return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** How many times the author has spoken since the item `upTo`; null: it is gone (gone back from since). */
function saidSince(items: ConversationItem[], upTo: string | null): number | null {
	const from = items.findIndex((item) => item.id === upTo);
	if (from < 0) return null;
	return items.slice(from + 1).filter((item) => item.kind === 'user' && !item.steer).length;
}

export function DigestCard({ conversation, items, onGo, onCopy }: { conversation: Conversation; items: ConversationItem[]; onGo(item: string): void; onCopy(markdown: string): void }) {
	const id = conversation.id;
	/** What the server said, of which conversation (another's not shown while this one's is read). */
	const [read, setRead] = useState<{ id: string; shown: DigestShown } | null>(null);
	const shown = read?.id === id ? read.shown : null;
	const [open, setOpen] = useState(false);
	const [asking, setAsking] = useState(false);
	const [error, setError] = useState('');
	const answering = conversation.state === 'running' || conversation.state === 'starting';

	// Read again: another conversation, a turn over (now worth one perhaps), the server saying one was begun or made.
	useEffect(() => {
		let gone = false;
		const ask = () =>
			void conversationDigest(id).then(
				(next) => !gone && setRead({ id, shown: next }),
				() => {},
			);
		ask();
		const stop = watchDigests((changed) => changed === id && ask());
		return () => {
			gone = true;
			stop();
		};
	}, [id, answering]);
	useEffect(() => {
		setOpen(false);
		setError('');
	}, [id]);

	const digest = shown?.digest ?? null;
	const lines = useMemo(() => (digest ? linesOf(digest) : []), [digest]);
	const since = digest ? saidSince(items, digest.upTo) : 0;

	async function make(): Promise<void> {
		setAsking(true);
		setError('');
		try {
			setRead({ id, shown: await makeConversationDigest(id) });
		} catch (failed) {
			setError(failed instanceof Error ? failed.message : String(failed));
		} finally {
			setAsking(false);
		}
	}
	const making = asking || Boolean(shown?.making);

	if (!shown) return null;
	if (!digest) {
		if (making) return <p className="ai-digest-hint">{t('正在整理要点…')}</p>;
		// No cheap model to make it: nothing over the talk (··· › 整理要点 says where to choose one).
		if (!shown.worth || answering || !shown.canMake) return null;
		return (
			<p className="ai-digest-hint">
				{t('对话停下半小时后会自动整理要点')}
				<span aria-hidden> · </span>
				<button type="button" className="ai-digest-link" onClick={() => void make()}>
					{t('现在整理')}
				</button>
				{error && <span className="ai-digest-error">{error}</span>}
			</p>
		);
	}

	const stale = since === null || since > 0;
	const folded = !open && lines.length > FOLDED;
	const visible = folded ? lines.slice(0, FOLDED) : lines;
	return (
		<section className={cn('ai-digest', open && 'is-open')} aria-label={t('要点')}>
			<header className="ai-digest-head">
				<span className="ai-digest-title">{t('要点')}</span>
				{/* When, and what was said since: on a line of its own when the panel is too narrow for both. */}
				<span className="ai-digest-when">
					<span className="ai-digest-parts">
						<span>{making ? t('正在更新…') : t('截至 {when}', { when: when(digest.at) })}</span>
						{!making && since === null && <span>{t('之后回退过')}</span>}
						{!making && since !== null && since > 0 && <span className="ai-digest-since">{t('之后又说了 {count} 轮', { count: since })}</span>}
					</span>
				</span>
				{stale && !making && shown.canMake && !answering && (
					<button type="button" className="ai-digest-update" title={t('更新要点')} aria-label={t('更新要点')} onClick={() => void make()}>
						<RefreshCw aria-hidden />
						{t('更新')}
					</button>
				)}
				{!stale && shown.canMake && (
					<Tip label={t('更新要点')}>
						<button type="button" className="ai-digest-icon" aria-label={t('更新要点')} disabled={making || answering} onClick={() => void make()}>
							<RefreshCw aria-hidden className={cn(making && 'is-spinning')} />
						</button>
					</Tip>
				)}
				<Tip label={t('复制（Markdown）')}>
					<button type="button" className="ai-digest-icon" aria-label={t('复制要点')} onClick={() => onCopy(shown.markdown)}>
						<Copy aria-hidden />
					</button>
				</Tip>
			</header>
			{lines.length ? (
				<ul className="ai-digest-lines">
					{visible.map((line, index) => {
						const first = index === 0 || visible[index - 1]!.section !== line.section;
						return (
							<li key={line.key} className={first && TAGS[line.section].tag ? 'ai-digest-line is-tagged' : 'ai-digest-line'} data-section={line.section}>
								<span className="ai-digest-tag" title={TAGS[line.section].name}>
									{first ? TAGS[line.section].tag : ''}
								</span>
								<button type="button" className="ai-digest-go" title={t('跳到对话里说这句的地方')} onClick={() => onGo(line.from)}>
									<span className="ai-digest-text">{line.text}</span>
									{line.code && <code className="ai-digest-code">{line.code}</code>}
									{line.fix && <span className="ai-digest-fix">{`→ ${line.fix}`}</span>}
								</button>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="ai-digest-none">{t('没整理出什么要点')}</p>
			)}
			{lines.length > FOLDED && (
				<button type="button" className="ai-digest-more" aria-expanded={open} onClick={() => setOpen(!open)}>
					{open ? t('收起') : t('展开 · 还有 {count} 条', { count: lines.length - FOLDED })}
				</button>
			)}
			{error && <p className="ai-digest-error">{error}</p>}
		</section>
	);
}
