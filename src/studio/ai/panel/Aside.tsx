import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { ArrowUp, Copy, FilePlus2, Square, TextQuote, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { askAside, closeAside, followAside, stopAside, type Conversation, type ConversationEvent, type ConversationItem } from '../../api/client';
import { Markdown, PanelContext } from './Items';

/** What a 问问 card is opened for: the words selected, the answer they are in, where they are on the screen. */
export type AsideAsk = { item: string; selected: string; rect: { top: number; bottom: number; left: number } };

const WIDTH = 380;
/** Asked when nothing else is typed. */
const FIRST_QUESTION = t('解释一下这个');

/** Where the card goes: under the words, or over them when there is no room below; inside the window. */
function placed(rect: AsideAsk['rect']): CSSProperties {
	const left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8));
	const below = window.innerHeight - rect.bottom - 16;
	const above = rect.top - 16;
	if (below >= 280 || below >= above) return { left, top: rect.bottom + 8, maxHeight: Math.max(200, below) };
	return { left, bottom: window.innerHeight - rect.top + 8, maxHeight: Math.max(200, above) };
}

/**
 * 问问: a card over the conversation, for questions of the words selected in an answer (a concept explained), asked of
 * the conversation's AI in a session of its own (server/ai/ai-aside.mjs) that is told the whole conversation; asked
 * again there, it goes on. Nothing of it is said in the conversation, unless put there (放进对话) or in the page.
 */
export function Aside({ conversation, ask, onClose }: { conversation: Conversation; ask: AsideAsk; onClose(): void }) {
	const { actions } = useContext(PanelContext)!;
	const [questions, setQuestions] = useState<string[]>([]);
	const [items, setItems] = useState<ConversationItem[]>([]);
	const [running, setRunning] = useState(false);
	const [error, setError] = useState('');
	const [draft, setDraft] = useState(FIRST_QUESTION);
	const aside = useRef<string | null>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const body = useRef<HTMLDivElement>(null);
	const [style] = useState(() => placed(ask.rect));

	// Its session let go with it.
	useEffect(
		() => () => {
			if (aside.current) void closeAside(aside.current).catch(() => {});
		},
		[],
	);
	useLayoutEffect(() => {
		field.current?.focus();
		field.current?.select();
	}, []);
	// What comes in, followed at its end.
	useLayoutEffect(() => {
		const node = body.current;
		if (node) node.scrollTop = node.scrollHeight;
	}, [items, questions]);

	const [following, setFollowing] = useState<string | null>(null);
	useEffect(() => {
		if (!following) return;
		const receive = (event: ConversationEvent) => {
			if (event.type === 'all') {
				setItems(event.items);
				setRunning(event.session.state === 'running');
			} else if (event.type === 'item') {
				setItems((now) => {
					const at = now.findIndex((entry) => entry.id === event.item.id);
					return at >= 0 ? now.map((entry, index) => (index === at ? event.item : entry)) : [...now, event.item];
				});
			} else if (event.type === 'append') {
				setItems((now) => now.map((entry) => (entry.id === event.id && 'text' in entry ? { ...entry, text: entry.text + event.text } : entry)));
			} else if (event.type === 'session') {
				setRunning(event.session.state === 'running');
			} else if (event.type === 'lost') {
				setRunning(false);
				setError(t('和 Studio 的连接断了，关掉再问一次'));
			}
		};
		return followAside(following, receive);
	}, [following]);

	/** Each question's answer: what it said after it (its words, or what went wrong). */
	const turns: Array<{ question: string; answer: string; failed: string }> = [];
	const asked = items.map((item, index) => (item.kind === 'user' ? index : -1)).filter((index) => index >= 0);
	questions.forEach((question, at) => {
		const from = asked[at];
		const to = asked[at + 1] ?? items.length;
		const after = from === undefined ? [] : items.slice(from + 1, to);
		const answer = after.flatMap((item) => (item.kind === 'message' ? [item.text] : [])).join('\n\n').trim();
		const failed = after.flatMap((item) => (item.kind === 'error' ? [item.message] : item.kind === 'stop' ? [t('已停止')] : [])).join(' ');
		turns.push({ question, answer, failed });
	});
	const last = turns.at(-1);
	const waiting = running || (questions.length > 0 && asked.length < questions.length && !error);

	async function send(): Promise<void> {
		const question = draft.trim();
		if (!question || waiting) return;
		setError('');
		setQuestions((now) => [...now, question]);
		setDraft('');
		const options = Object.fromEntries(
			conversation.configOptions
				.filter((option) => option.type === 'select' && (option.category === 'model' || option.category === 'thought_level'))
				.map((option) => [option.id, String(option.currentValue)]),
		);
		try {
			const made = await askAside(conversation.id, { aside: aside.current, agent: conversation.agent.id, options, item: ask.item, selected: ask.selected, question });
			if (!aside.current) {
				aside.current = made.aside;
				setFollowing(made.aside);
			}
		} catch (failed) {
			setError(failed instanceof Error ? failed.message : t('没能问'));
		}
	}

	function close(): void {
		onClose();
	}

	const said = last?.answer ?? '';
	return (
		<div
			className="ai-aside"
			role="dialog"
			aria-label={t('问问')}
			style={{ ...style, width: WIDTH }}
			onKeyDown={(event) => {
				if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
				event.preventDefault();
				event.stopPropagation();
				if (running && aside.current) void stopAside(aside.current);
				else close();
			}}
		>
			<header className="ai-aside-head">
				<span className="ai-aside-title" title={ask.selected}>
					{t('问问')}
					<span className="ai-aside-selected">「{ask.selected.replace(/\s+/gu, ' ').trim()}」</span>
				</span>
				<button type="button" className="ai-aside-close" aria-label={t('关掉')} title={t('关掉（Esc）')} onClick={close}>
					<X aria-hidden />
				</button>
			</header>
			{(turns.length > 0 || error) && (
				<div ref={body} className="ai-aside-body">
					{turns.map((turn, at) => (
						<div key={at} className="ai-aside-turn">
							<p className="ai-aside-question">{turn.question}</p>
							{turn.answer ? (
								<Markdown className="ai-aside-answer" text={turn.answer} streaming={running && at === turns.length - 1} />
							) : at === turns.length - 1 && waiting ? (
								<p className="ai-aside-waiting">{t('想一想…')}</p>
							) : null}
							{turn.failed && <p className="ai-error">{turn.failed}</p>}
						</div>
					))}
					{error && <p className="ai-error">{error}</p>}
				</div>
			)}
			{said && !running && (
				<div className="ai-aside-actions">
					<button type="button" title={t('把这段问答带到输入框上方，和你下一句话一起发给主对话的 AI')} onClick={() => actions.quote(`${last!.question}\n\n${said}`)}>
						<TextQuote aria-hidden />
						{t('放进对话')}
					</button>
					<button type="button" onClick={() => actions.insert(said)}>
						<FilePlus2 aria-hidden />
						{t('插入到页面')}
					</button>
					<button type="button" onClick={() => actions.copy(said)}>
						<Copy aria-hidden />
						{t('复制')}
					</button>
				</div>
			)}
			<form
				className="ai-aside-input"
				onSubmit={(event) => {
					event.preventDefault();
					void send();
				}}
			>
				<textarea
					ref={field}
					rows={1}
					value={draft}
					placeholder={questions.length ? t('接着问…') : t('问点什么…')}
					aria-label={t('问问')}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
						event.preventDefault();
						void send();
					}}
				/>
				{running ? (
					<button type="button" className="ai-aside-send" aria-label={t('停下')} title={t('停下（Esc）')} onClick={() => aside.current && void stopAside(aside.current)}>
						<Square aria-hidden />
					</button>
				) : (
					<button type="submit" className="ai-aside-send" aria-label={t('发送')} disabled={!draft.trim() || waiting}>
						<ArrowUp aria-hidden />
					</button>
				)}
			</form>
		</div>
	);
}
