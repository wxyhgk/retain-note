import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { ArrowUp, ChevronDown, ChevronUp, FilePlus2, Square, TextQuote, X } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Tip } from '../../ui/tooltip';
import type { AsideRecord, Conversation, ConversationEvent, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { askAside, closeAside, followAside, stopAside } from '../../api/conversations';
import { EDGES, type Size } from '../../common/floating-box';
import { keep, kept } from '../../common/kept';
import { useFloatingBox } from '../../common/use-floating-box';
import { Markdown, opinionBy, PanelContext } from './Items';
import { NamedCopy } from './copy-button';

/**
 * What a 问问 card is opened for: the words selected, the answer they are in, where they are on the screen; `kept`, one
 * asked before (kept with the conversation), opened again with what was asked and answered.
 */
export type AsideAsk = { item: string; selected: string; rect: { top: number; bottom: number; left: number }; kept?: AsideRecord; opinion?: OpinionAsk };
/** 让另一个 AI 看看: the whole answer looked at by `agent` with `model` (none: what it begins with); `name`, as the picker named it. */
export type OpinionAsk = { agent: string; model: string; name: string };

const WIDTH = 380;
/** Asked when nothing else is typed. */
const FIRST_QUESTION = t('解释一下这个');
/** What another AI is first asked of an answer (让另一个 AI 看看), at once. */
const FIRST_OPINION = t('看看这个回答有没有问题');
/** The size the author last gave a card (dragged at its edges): the next one opens so. */
const SIZE_KEPT = 'retainnote.ai.aside.size';
const SMALLEST = { width: 280, height: 160 };
const MARGIN = 8;

/** The size kept, if it is one (two finite numbers). */
const isSize = (value: unknown) => [(value as Partial<Size>).width, (value as Partial<Size>).height].every((number) => typeof number === 'number' && Number.isFinite(number));
const keptSize = (): Size | null => kept<Size | null>(SIZE_KEPT, null, isSize);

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
	/** Another AI looking at the whole answer (让另一个 AI 看看), not a 问问 of words in it: who (one kept: who looked). */
	const opinion = ask.opinion ?? (ask.kept?.kind === 'opinion' && ask.kept.by ? { agent: ask.kept.by.agentId, model: ask.kept.by.value, name: opinionBy(ask.kept) } : null);
	const lookedBy = opinion?.name ?? null;
	const [questions, setQuestions] = useState<string[]>([]);
	const [items, setItems] = useState<ConversationItem[]>([]);
	const [running, setRunning] = useState(false);
	const [error, setError] = useState('');
	const before = ask.kept?.turns ?? [];
	const [draft, setDraft] = useState(before.length || lookedBy ? '' : FIRST_QUESTION);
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
	const { box, move, size } = useFloatingBox(card, {
		smallest: SMALLEST,
		margin: MARGIN,
		tall: first.size !== null,
		moving: 'is-moving',
		sized: (place) => keep(SIZE_KEPT, { width: Math.round(place.width), height: Math.round(place.height) }),
	});
	/** Folded to its bar (收起): out of the way, its question and answers kept. */
	const [folded, setFolded] = useState(false);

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
	// Another AI asked to look: asked at once, nothing to type.
	const begun = useRef(false);
	useEffect(() => {
		if (!opinion || ask.kept || begun.current) return;
		begun.current = true;
		void send(FIRST_OPINION);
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
				setError(t('和 RetainNote 的连接断了，关掉再问一次'));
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

	async function send(asking = draft): Promise<void> {
		const question = asking.trim();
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
			// Another AI looking: asked of it, with its model; the conversation's options are its own AI's.
			const made = await askAside(
				conversation.id,
				opinion
					? { aside: aside.current, agent: opinion.agent, options: {}, item: ask.item, selected: '', question, kind: 'opinion', model: opinion.model }
					: { aside: aside.current, agent: conversation.agent.id, options, item: ask.item, selected: ask.selected, question },
			);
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
			aria-label={lookedBy ? t('让另一个 AI 看看') : t('问问')}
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
					move(event);
				}}
				onDoubleClick={(event) => !(event.target as HTMLElement).closest('button') && setFolded(!folded)}
			>
				<span className="ai-aside-title" title={lookedBy ?? ask.selected}>
					{lookedBy ? (
						t('{by} 看看这条回答', { by: lookedBy })
					) : (
						<>
							{t('问问')}
							<span className="ai-aside-selected">「{ask.selected.replace(/\s+/gu, ' ').trim()}」</span>
						</>
					)}
					{folded && running && <span className="ai-aside-going">{t(' · 回答中…')}</span>}
				</span>
				<button type="button" className="ai-aside-close" aria-label={folded ? t('展开') : t('收起')} title={folded ? t('展开') : t('收起')} onClick={() => setFolded(!folded)}>
					{folded ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
				</button>
				<Tip label={t('关掉（Esc）')}>
					<button type="button" className="ai-aside-close" aria-label={t('关掉')} onClick={close}>
						<X aria-hidden />
					</button>
				</Tip>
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
					{/* Another AI's look is told the conversation's AI with what is said next: nothing to pass on. */}
					{lookedBy ? (
						<span className="ai-aside-note">{t('你下一句话会带给主 AI')}</span>
					) : (
						<button type="button" title={t('把这段问答带到输入框上方，和你下一句话一起发给主对话的 AI')} onClick={() => actions.quote(`${last!.question}\n\n${said}`)}>
							<TextQuote aria-hidden />
							{t('放进对话')}
						</button>
					)}
					<button type="button" onClick={() => actions.insert(said)}>
						<FilePlus2 aria-hidden />
						{t('插入到页面')}
					</button>
					<NamedCopy copy={() => actions.copy(said, null)} />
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
					aria-label={lookedBy ? t('接着问') : t('问问')}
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
						onPointerDown={(event) => size(event, edge)}
					/>
				))}
		</div>
	);
}
