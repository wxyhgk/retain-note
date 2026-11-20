import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

import { ArrowUp, ChevronDown, ChevronUp, Copy, FilePlus2, Square, TextQuote, X } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { AsideRecord, Conversation, ConversationEvent, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { askAside, closeAside, followAside, stopAside } from '../../api/conversations';
import { Markdown, PanelContext } from './Items';

/**
 * What a 问问 card is opened for: the words selected, the answer they are in, where they are on the screen; `kept`, one
 * asked before (kept with the conversation), opened again with what was asked and answered.
 */
export type AsideAsk = { item: string; selected: string; rect: { top: number; bottom: number; left: number }; kept?: AsideRecord };

const WIDTH = 380;
/** Asked when nothing else is typed. */
const FIRST_QUESTION = t('解释一下这个');
/** The size the author last gave a card (dragged at its edges): the next one opens so. */
const SIZE_KEPT = 'studio.ai.aside.size';
const SMALLEST = { width: 280, height: 160 };
const MARGIN = 8;
const EDGES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] as const;

/** Where the card is once it is out (`height` null: as tall as what is in it, up to the window's foot). */
type Box = { left: number; top: number; width: number; height: number | null };

function keptSize(): { width: number; height: number } | null {
	try {
		const size = JSON.parse(localStorage.getItem(SIZE_KEPT) ?? 'null') as { width: number; height: number } | null;
		return size && Number.isFinite(size.width) && Number.isFinite(size.height) ? size : null;
	} catch {
		return null;
	}
}

function keepSize(width: number, height: number): void {
	try {
		localStorage.setItem(SIZE_KEPT, JSON.stringify({ width: Math.round(width), height: Math.round(height) }));
	} catch {
		// Not kept (a private window): the next one opens at its own size.
	}
}

/** A box inside the window, no smaller than SMALLEST. */
function fitted(box: Box): Box {
	const width = Math.min(Math.max(box.width, SMALLEST.width), innerWidth - 2 * MARGIN);
	const height = box.height === null ? null : Math.min(Math.max(box.height, SMALLEST.height), innerHeight - 2 * MARGIN);
	return { width, height, left: Math.min(Math.max(box.left, MARGIN), innerWidth - MARGIN - width), top: Math.min(Math.max(box.top, MARGIN), innerHeight - MARGIN - (height ?? 40)) };
}

/** Where the card first goes: under the words, or over them when there is no room below; inside the window. */
function placed(rect: AsideAsk['rect'], size: { width: number; height: number } | null): CSSProperties {
	const width = size?.width ?? WIDTH;
	const left = Math.max(MARGIN, Math.min(rect.left, innerWidth - width - MARGIN));
	const below = innerHeight - rect.bottom - 16;
	const above = rect.top - 16;
	const sized = size ? { height: size.height } : {};
	if (below >= (size?.height ?? 280) || below >= above) return { left, width, top: rect.bottom + 8, maxHeight: Math.max(200, below), ...sized };
	return { left, width, bottom: innerHeight - rect.top + 8, maxHeight: Math.max(200, above), ...sized };
}

/**
 * 问问: a card over the conversation, for questions of the words selected in an answer (a concept explained), asked of
 * the conversation's AI in a session of its own (@blog/agents/ai-aside.mjs) that is told the whole conversation; asked
 * again there, it goes on. Nothing of it is said in the conversation, unless put there (放进对话) or in the page.
 */
export function Aside({ conversation, ask, onClose }: { conversation: Conversation; ask: AsideAsk; onClose(): void }) {
	const { actions } = useContext(PanelContext)!;
	const [questions, setQuestions] = useState<string[]>([]);
	const [items, setItems] = useState<ConversationItem[]>([]);
	const [running, setRunning] = useState(false);
	const [error, setError] = useState('');
	const before = ask.kept?.turns ?? [];
	const [draft, setDraft] = useState(before.length ? '' : FIRST_QUESTION);
	/** Its id: a kept one's from the start (asked again, it is gone on with). */
	const aside = useRef<string | null>(ask.kept?.id ?? null);
	/** Its session followed (none yet for a kept one opened again, until it is asked again). */
	const opened = useRef(false);
	const field = useRef<HTMLTextAreaElement>(null);
	const body = useRef<HTMLDivElement>(null);
	const card = useRef<HTMLDivElement>(null);
	const [first] = useState(() => {
		const size = keptSize();
		return { size, style: placed(ask.rect, size) };
	});
	/** Where it is once it is out: moved by its bar, sized from its edges and corners (null: where it first went). */
	const [box, setBox] = useState<Box | null>(null);
	/** Folded to its bar (收起): out of the way, its question and answers kept. */
	const [folded, setFolded] = useState(false);

	/** Followed from where the pointer went down until it is let go: `change` given how far it went. */
	function drag(from: ReactPointerEvent<HTMLElement>, change: (start: Box, dx: number, dy: number) => Box, sized = false): void {
		const node = card.current;
		if (from.button !== 0 || !node) return;
		from.preventDefault();
		const rect = node.getBoundingClientRect();
		const start: Box = { left: rect.left, top: rect.top, width: rect.width, height: sized ? rect.height : (box?.height ?? (first.size ? rect.height : null)) };
		const target = from.currentTarget;
		target.setPointerCapture(from.pointerId);
		node.classList.add('is-moving');
		let last = start;
		const move = (event: PointerEvent) => {
			last = fitted(change(start, event.clientX - from.clientX, event.clientY - from.clientY));
			setBox(last);
		};
		const up = () => {
			target.removeEventListener('pointermove', move);
			node.classList.remove('is-moving');
			if (sized && last.height !== null) keepSize(last.width, last.height);
		};
		target.addEventListener('pointermove', move);
		target.addEventListener('pointerup', up, { once: true });
		target.addEventListener('pointercancel', up, { once: true });
	}

	const style: CSSProperties = box
		? { left: box.left, top: box.top, width: box.width, ...(folded ? {} : box.height !== null ? { height: box.height } : { maxHeight: innerHeight - box.top - MARGIN }) }
		: folded
			? { ...first.style, height: undefined }
			: first.style;

	// Its session let go with it (what it was answering kept as far as it went).
	useEffect(
		() => () => {
			if (aside.current && opened.current) void closeAside(aside.current).catch(() => {});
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

	/** Each question's answer: those kept from before, then what it said after each asked now (its words, or what went wrong). */
	const turns: Array<{ question: string; answer: string; failed: string }> = before.map((turn) => ({ question: turn.question, answer: turn.answer, failed: turn.failed ?? '' }));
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
			aside.current = made.aside;
			if (!opened.current) {
				opened.current = true;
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
			ref={card}
			className={`ai-aside${folded ? ' is-folded' : ''}`}
			role="dialog"
			aria-label={t('问问')}
			style={style}
			onKeyDown={(event) => {
				if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
				event.preventDefault();
				event.stopPropagation();
				if (running && aside.current) void stopAside(aside.current);
				else close();
			}}
		>
			{/* Its bar: dragged, it moves; double-clicked, folded or opened again. */}
			<header
				className="ai-aside-head"
				title={t('拖动移动，双击收起或展开')}
				onPointerDown={(event) => {
					if ((event.target as HTMLElement).closest('button')) return;
					drag(event, (start, dx, dy) => ({ ...start, left: start.left + dx, top: start.top + dy }));
				}}
				onDoubleClick={(event) => !(event.target as HTMLElement).closest('button') && setFolded(!folded)}
			>
				<span className="ai-aside-title" title={ask.selected}>
					{t('问问')}
					<span className="ai-aside-selected">「{ask.selected.replace(/\s+/gu, ' ').trim()}」</span>
					{folded && running && <span className="ai-aside-going">{t(' · 回答中…')}</span>}
				</span>
				<button type="button" className="ai-aside-close" aria-label={folded ? t('展开') : t('收起')} title={folded ? t('展开') : t('收起')} onClick={() => setFolded(!folded)}>
					{folded ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
				</button>
				<button type="button" className="ai-aside-close" aria-label={t('关掉')} title={t('关掉（Esc）')} onClick={close}>
					<X aria-hidden />
				</button>
			</header>
			{!folded && (turns.length > 0 || error) && (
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
			{!folded && said && !running && (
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
				hidden={folded}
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
			{/* Its edges and corners, dragged: its size (kept for the next one). */}
			{!folded &&
				EDGES.map((edge) => (
					<div
						key={edge}
						className="ai-aside-grip"
						data-edge={edge}
						onPointerDown={(event) =>
							drag(
								event,
								(start, dx, dy) => {
									const height = start.height ?? SMALLEST.height;
									let { left, top, width } = start;
									let tall = height;
									if (edge.includes('e')) width = start.width + dx;
									if (edge.includes('s')) tall = height + dy;
									if (edge.includes('w')) {
										width = Math.max(SMALLEST.width, start.width - dx);
										left = start.left + start.width - width;
									}
									if (edge.includes('n')) {
										tall = Math.max(SMALLEST.height, height - dy);
										top = start.top + height - tall;
									}
									return { left, top, width, height: tall };
								},
								true,
							)
						}
					/>
				))}
		</div>
	);
}
