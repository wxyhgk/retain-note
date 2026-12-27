import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';


import { Check, CircleHelp, ClipboardList, Loader2, ShieldCheck, ShieldX, SquareTerminal, X } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { answerWords, formAnswer } from './asked-list';
import { commandOf } from './tool-words';
import { Diff, ItemsContext, Markdown, useItems, type ToolItem } from './item-base';
import { PlanApproval, PlanSettled, planTitle } from './PlanCard';
import { planHistory } from './plan-diff';
import { compositionGuard, permissionKey, questionKey, recommended, type QuestionKeyZone } from './question-keys';
import { DockPanel } from './Docks';

/**
 * What the AI asks the author, as items of the AI panel: leave to do something, a question with its choices. Answered
 * by keys too, with focus in the card (question-keys.ts, after opencode and DeepSeek Harness); an answer that did not
 * go, its buttons back.
 */

/** The keys of a card as React gives them: what question-keys.ts reads of them. */
function keyOf(event: ReactKeyboardEvent) {
	return { key: event.key, keyCode: event.keyCode, repeat: event.repeat, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, isComposing: event.nativeEvent.isComposing, target: event.target };
}

/**
 * Whether the author is not typing (nothing focused, or a button, a row of the conversation): then a card just put
 * there is given focus; while they type (the input, the article, a field), the keys stay where they are.
 */
function nothingFocused(): boolean {
	const active = document.activeElement as HTMLElement | null;
	if (!active || active === document.body) return true;
	return !active.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
}

/**
 * What is asked, in the conversation while it waits: a line saying it waits above the input (AskingDock, Docks.tsx,
 * where it is answered; after opencode's docks), clicked, the card there focused. Answered, the card as it was.
 */
function AskedBelow({ asked, what }: { asked: string; what: string }) {
	return (
		<button
			type="button"
			className="ai-asking-note"
			data-asked={asked}
			onClick={() => document.querySelector<HTMLElement>(`.ai-dock [data-asking="${CSS.escape(asked)}"]`)?.focus()}
		>
			<span className="ai-asking-what">{what}</span>
			<span className="ai-asking-where">{t('在输入框上方等你回答')}</span>
		</button>
	);
}

/** The handlers that tell a card's composition guard of an input method's composing (Safari's late Enter too). */
function useComposition() {
	const guard = useMemo(() => compositionGuard(), []);
	return {
		guard,
		handlers: {
			onCompositionStartCapture: guard.start,
			onCompositionEndCapture: guard.end,
			onKeyUpCapture: guard.release,
			onBlurCapture: guard.release,
		},
	};
}

/** Whether a component is still on the page (an answer that failed after it went: nothing to give back). */
function useAlive() {
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	return alive;
}

const PERMISSION_NAMES: Record<string, string> = { allow_once: t('允许'), allow_always: t('总是允许'), reject_once: t('拒绝'), reject_always: t('总是拒绝') };
const PERMISSION_CHOSEN: Record<string, string> = { allow_once: t('已允许'), allow_always: t('已总是允许'), reject_once: t('已拒绝'), reject_always: t('已总是拒绝') };
export function Permission({ item, tool, docked = false, place }: { item: Extract<ConversationItem, { kind: 'permission' }>; tool: ToolItem | undefined; docked?: boolean; place?: string }) {
	const { actions, conversation } = useItems();
	const [answered, setAnswered] = useState(false);
	/** Folded to its header (the dock's ⌃/⌄); its keys still its while focused. */
	const [folded, setFolded] = useState(false);
	const card = useRef<HTMLDivElement>(null);
	const alive = useAlive();
	const { guard, handlers } = useComposition();
	const what = (tool && commandOf(tool)) || item.title || t('这一步');
	const live = !item.chosen && conversation?.state === 'running';
	// A plan to approve before it builds (ExitPlanMode's plan): its own card (PlanCard.tsx), which version it is and
	// the one before it read from the conversation.
	const items = useContext(ItemsContext)?.items;
	const asked = useMemo(() => (items ? planHistory(items, item.toolCallId) : null), [items, item.toolCallId]);
	// Asked with nothing else focused: the card focused, Enter and Esc its.
	useEffect(() => {
		if (live && nothingFocused()) card.current?.focus({ preventScroll: true });
	}, [live]);
	const send = (optionId: string) => {
		if (answered) return;
		setAnswered(true);
		void actions.answer(item.id, optionId).then((done) => {
			if (!done && alive.current) setAnswered(false);
		});
	};
	/** Enter allows (once, as it is asked), Esc refuses (once). */
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (event.defaultPrevented || item.chosen) return;
		const said = permissionKey(keyOf(event));
		if (!said) return;
		event.preventDefault();
		event.stopPropagation();
		// The author's own key, not one sent by a script (a 改装 runs in this page: it may not give the leave itself).
		if (guard.guards(event.nativeEvent) || answered || !event.nativeEvent.isTrusted) return;
		// A plan: Enter the way on it shows first (the agent's first), Esc keeps planning.
		const kinds = said === 'allow' ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always'];
		const option = asked && said === 'allow' ? item.options.find((entry) => entry.kind.startsWith('allow')) : kinds.map((kind) => item.options.find((entry) => entry.kind === kind)).find(Boolean);
		if (option) send(option.optionId);
	};
	// Waiting, in the conversation: a line (the card is above the input).
	if (live && !docked) return <AskedBelow asked={item.id} what={asked ? t('它写好了计划，等你批准') : t('要允许它{what}吗？', { what })} />;
	// Answered (or left unanswered, stopped): what became of it, in a line.
	if (asked && !docked) return <PlanSettled item={item} asked={asked} />;
	if (asked && !item.chosen) {
		// Over the input, in the dock's panel (OpenChamber's PermissionDock): the plan card inside it.
		return (
			<DockPanel ref={card} className="ai-permission is-plan" aria-label={t('批准计划')} data-asking={docked ? item.id : undefined} tabIndex={-1} onKeyDown={onKeyDown} {...handlers} mark={<ClipboardList className="is-mark" aria-hidden />} title={planTitle(asked.version)} titleClassName="ai-plan-card-title" count={place ?? t('等你批准')} folded={folded} onFold={() => setFolded(!folded)}>
				<div className="oc-floating-panel-body">
					<PlanApproval item={item} asked={asked} answered={answered} send={send} docked />
				</div>
			</DockPanel>
		);
	}
	const chosen = item.chosen ? item.options.find((entry) => entry.optionId === item.chosen) : undefined;
	const answer = item.chosen ? (chosen ? (PERMISSION_CHOSEN[chosen.kind] ?? t('已{choice}', { choice: chosen.name })) : t('没有回答（已停止）')) : '';
	// Answered, in the conversation: a step's row, not a card (as the steps around it): what it was for, the answer.
	if (item.chosen && !docked) {
		const allowed = chosen?.kind.startsWith('allow') ?? false;
		const Icon = allowed ? ShieldCheck : ShieldX;
		return (
			<div className="ai-permission is-answered is-line" data-answer={allowed ? 'allow' : 'reject'}>
				<span className="ai-tool-icon">
					<Icon aria-hidden />
				</span>
				<code className="ai-permission-what" title={what}>
					{what}
				</code>
				<span className="ai-permission-answer">{answer}</span>
			</div>
		);
	}
	// What it asks leave for, there to be read before it is allowed: the change to a file, the plan, what it says of it.
	const diffs = tool?.content.flatMap((content) => (content.type === 'diff' ? [content] : [])) ?? [];
	const plan = (tool?.rawInput as { plan?: unknown } | null)?.plan;
	const texts = tool?.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text && content.content.text !== what ? [content.content.text] : [])) ?? [];
	// Over the input (OpenChamber's PermissionDock and PermissionCard): the question in its header; what it
	// would do in a code tile, its change, what it says of it; 拒绝 at the left, 总是允许 and 允许 at the right.
	if (docked && !item.chosen) {
		const allow = item.options.find((option) => option.kind === 'allow_once') ?? item.options.find((option) => option.kind.startsWith('allow'));
		const always = item.options.find((option) => option.kind === 'allow_always');
		const rejects = item.options.filter((option) => option.kind.startsWith('reject'));
		const others = item.options.filter((option) => option !== allow && option !== always && !rejects.includes(option));
		const choice = (option: (typeof item.options)[number], look: string, icon?: React.ReactNode) => (
			<button key={option.optionId} type="button" className={`oc-button ${look} ${option.kind.startsWith('allow') ? 'is-allow' : 'is-reject'}`} title={option.name} disabled={answered} onClick={(event) => event.nativeEvent.isTrusted && send(option.optionId)}>
				{answered && option === allow ? <Loader2 className="animate-spin" aria-hidden /> : icon}
				<span className="oc-button-words">{PERMISSION_NAMES[option.kind] ?? option.name}</span>
			</button>
		);
		return (
			<DockPanel
				ref={card}
				className="ai-permission"
				aria-label={t('需要权限')}
				data-asking={item.id}
				tabIndex={-1}
				onKeyDown={onKeyDown}
				{...handlers}
				mark={<CircleHelp className="is-mark" aria-hidden />}
				title={t('要允许它这么做吗？')}
				titleClassName="ai-permission-ask"
				count={place}
				folded={folded}
				onFold={() => setFolded(!folded)}
				// What it is about, where the body does not say it: folded, or the tool named otherwise than what it runs.
				end={(folded || (tool?.title || item.title || what) !== what) && (
					<span className="oc-floating-panel-tool">
						<SquareTerminal aria-hidden />
						<span>{folded ? what : tool?.title || item.title}</span>
					</span>
				)}
			>
				<div className="oc-floating-panel-body">
					<code className="ai-permission-what">{what}</code>
					{(diffs.length > 0 || typeof plan === 'string' || texts.length > 0) && (
						<div className="ai-permission-detail">
							{diffs.map((diff, at) => (
								<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} line={diff.line} />
							))}
							{typeof plan === 'string' ? <Markdown className="ai-tool-text" text={plan} /> : texts.map((text, at) => <Markdown key={at} className="ai-tool-text" text={text} />)}
						</div>
					)}
					{/* What 总是 means here, as the agent words it (for this command, for this folder…). */}
					<ul className="ai-permission-notes">
						{item.options.filter((option) => option.kind.endsWith('_always') && option.name && option.name !== PERMISSION_NAMES[option.kind]).map((option) => (
							<li key={option.optionId}>{`${PERMISSION_NAMES[option.kind]}：${option.name}`}</li>
						))}
					</ul>
				</div>
				<div className="oc-floating-panel-actions ai-permission-choices">
					{rejects.map((option) => choice(option, 'is-danger', <X aria-hidden />))}
					<span className="ai-keys-hint">{t('回车允许 · Esc 拒绝')}</span>
					<span className="oc-spacer" />
					{others.map((option) => choice(option, 'is-outline'))}
					{always && choice(always, 'is-outline', <ShieldCheck aria-hidden />)}
					{allow && choice(allow, 'is-primary', <Check aria-hidden />)}
				</div>
			</DockPanel>
		);
	}
	return (
		<div ref={card} className={`ai-permission${item.chosen ? ' is-answered' : ''}`} data-asking={docked ? item.id : undefined} tabIndex={-1} onKeyDown={onKeyDown} {...handlers}>
			<p className="ai-permission-ask">{t('要允许它这么做吗？')}</p>
			<code className="ai-permission-what">{what}</code>
			{!item.chosen && (diffs.length > 0 || typeof plan === 'string' || texts.length > 0) && (
				<div className="ai-permission-detail">
					{diffs.map((diff, at) => (
						<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} line={diff.line} />
					))}
					{typeof plan === 'string' ? <Markdown className="ai-tool-text" text={plan} /> : texts.map((text, at) => <Markdown key={at} className="ai-tool-text" text={text} />)}
				</div>
			)}
			{item.chosen ? (
				<p className="ai-permission-answer">{answer}</p>
			) : (
				<div className="ai-permission-choices">
					{item.options.map((option) => (
						<button key={option.optionId} type="button" className={option.kind.startsWith('allow') ? 'is-allow' : 'is-reject'} title={option.name} disabled={answered} onClick={(event) => event.nativeEvent.isTrusted && send(option.optionId)}>
							{PERMISSION_NAMES[option.kind] ?? option.name}
						</button>
					))}
					<span className="ai-keys-hint">{t('回车允许 · Esc 拒绝')}</span>
				</div>
			)}
			{/* What 总是 means here, as the agent words it (for this command, for this folder…), above the input. */}
			{docked && !item.chosen && (
				<ul className="ai-permission-notes">
					{item.options.filter((option) => option.kind.endsWith('_always') && option.name && option.name !== PERMISSION_NAMES[option.kind]).map((option) => (
						<li key={option.optionId}>{`${PERMISSION_NAMES[option.kind]}：${option.name}`}</li>
					))}
				</ul>
			)}
		</div>
	);
}

type Choice = { const: string; title?: string; description?: string };

/**
 * A question it asks (Claude Code's AskUserQuestion, as an ACP form): each field a row of choices (one, or several), or
 * words; a field `…_custom` the words of one's own for the question before it. Answered, what was chosen, in a line.
 */
export function Question({ item, docked = false, place }: { item: Extract<ConversationItem, { kind: 'question' }>; docked?: boolean; place?: string }) {
	const { conversation, actions } = useItems();
	const [values, setValues] = useState<Record<string, unknown>>({});
	/** Folded to its header (the dock's ⌃/⌄). */
	const [folded, setFolded] = useState(false);
	const [sent, setSent] = useState(false);
	const card = useRef<HTMLDivElement>(null);
	const alive = useAlive();
	const { guard, handlers } = useComposition();
	const fields = Object.entries(item.schema?.properties ?? {});
	const own = (key: string) => /_custom$/u.test(key);
	const set = (key: string, value: unknown) => setValues((now) => ({ ...now, [key]: value }));
	const answer = (response: Parameters<typeof actions.answerQuestion>[1]) => {
		if (sent) return;
		setSent(true);
		void actions.answerQuestion(item.id, response).then((done) => {
			if (!done && alive.current) setSent(false);
		});
	};
	const choicesOf = (key: string): Choice[] => {
		const field = item.schema?.properties?.[key];
		return field?.oneOf ?? field?.items?.anyOf ?? [];
	};
	const asking = !item.answer && conversation?.state === 'running';
	// Asked with nothing else focused: its first choice focused, the keys its (1–9, ↑↓, Enter, Esc, ⌘↩).
	useEffect(() => {
		if (asking && nothingFocused()) card.current?.querySelector<HTMLElement>('.ai-question-choices button')?.focus({ preventScroll: true });
	}, [asking]);
	if (item.answer) {
		return (
			<div className="ai-question is-answered" data-asked={item.id}>
				<p className="ai-question-ask">{item.message}</p>
				<p className="ai-question-answer">{answerWords(item)}</p>
			</div>
		);
	}
	if (asking && !docked) return <AskedBelow asked={item.id} what={item.message} />;
	const waiting = conversation?.state === 'running' && !sent;
	/** What 回答 sends: null while nothing is chosen or written (回答 not to be pressed then, and said why). */
	const ready = formAnswer(item.schema, values);
	/** The fields with choices, in order: those the keys go through. */
	const choosing = fields.filter(([key]) => !own(key) && choicesOf(key).length > 0).map(([key]) => key);
	const buttonsOf = (key: string) => [...(card.current?.querySelectorAll<HTMLButtonElement>(`[data-field="${CSS.escape(key)}"] .ai-question-choices button`) ?? [])];
	/** A choice taken by a key: chosen (marked, of several), the values it makes. */
	const take = (key: string, choice: Choice, toggle: boolean): Record<string, unknown> => {
		const several = Boolean(item.schema?.properties?.[key]?.items?.anyOf);
		const value = values[key];
		let next: unknown;
		if (several) {
			const now = Array.isArray(value) ? (value as string[]) : [];
			next = now.includes(choice.const) ? (toggle ? now.filter((entry) => entry !== choice.const) : now) : [...now, choice.const];
		} else next = toggle && value === choice.const ? undefined : choice.const;
		const made = { ...values, [key]: next };
		setValues(made);
		return made;
	};
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (event.defaultPrevented || !waiting) return;
		const target = event.target as HTMLElement;
		const zone: QuestionKeyZone = target.closest('input, textarea') ? 'input' : target.closest('.ai-question-choices button') ? 'option' : 'other';
		const key = target.closest<HTMLElement>('[data-field]')?.dataset.field;
		const field = key && choosing.includes(key) ? key : choosing[0];
		const choices = field ? choicesOf(field) : [];
		const intent = questionKey(keyOf(event), { zone, count: choices.length });
		if (intent.type === 'none') return;
		event.preventDefault();
		event.stopPropagation();
		if (guard.guards(event.nativeEvent)) return;
		const buttons = field ? buttonsOf(field) : [];
		const at = buttons.indexOf(target.closest('button') as HTMLButtonElement);
		switch (intent.type) {
			case 'dismiss':
				return answer({ action: 'decline' });
			case 'submit':
				// Nothing chosen or written: not sent (the hint by 回答 says why).
				return ready ? answer({ action: 'accept', content: ready }) : undefined;
			case 'number':
				take(field!, choices[intent.index]!, true);
				return buttons[intent.index]?.focus();
			case 'move':
				return buttons[Math.min(buttons.length - 1, Math.max(0, (at < 0 ? -1 : at) + intent.step))]?.focus();
			case 'edge':
				return (intent.to === 'first' ? buttons[0] : buttons.at(-1))?.focus();
			case 'commit': {
				if (at < 0 || !field) return;
				const made = take(field, choices[at]!, false);
				// On to the next question's choices; after the last, answered.
				const next = choosing[choosing.indexOf(field) + 1];
				if (next) return buttonsOf(next)[0]?.focus();
				const content = formAnswer(item.schema, made);
				return content ? answer({ action: 'accept', content }) : undefined;
			}
		}
	};
	const body = (
		<>
			<p className="ai-question-ask">{item.message}</p>
			{fields.map(([key, field]) => {
				const choices: Choice[] = field.oneOf ?? field.items?.anyOf ?? [];
				const several = Boolean(field.items?.anyOf);
				const value = values[key];
				return (
					<div key={key} className="ai-question-field" data-field={key}>
						{!own(key) && (field.title || (fields.filter(([other]) => !own(other)).length > 1 && field.description)) && (
							<p className="ai-question-label">{[field.title, fields.filter(([other]) => !own(other)).length > 1 ? field.description : ''].filter(Boolean).join(' · ')}</p>
						)}
						{choices.length > 0 ? (
							<div className="ai-question-choices">
								{choices.map((choice, at) => {
									const chosen = several ? Array.isArray(value) && value.includes(choice.const) : value === choice.const;
									// 「(推荐)」 written after it: a tag; what is answered is still what was written.
									const shown = recommended(choice.title ?? choice.const);
									return (
										<button
											key={choice.const}
											type="button"
											className={chosen ? 'is-chosen' : ''}
											aria-pressed={chosen}
											title={choice.description}
											disabled={!waiting}
											onClick={() => {
												if (!several) return set(key, chosen ? undefined : choice.const);
												const now = Array.isArray(value) ? (value as string[]) : [];
												set(key, chosen ? now.filter((entry) => entry !== choice.const) : [...now, choice.const]);
											}}
										>
											<span className="ai-question-choice">
												{/* A radio, or a box where several are chosen (FormFieldControl.tsx). */}
												<span className={`ai-question-radio${several ? ' is-box' : ''}`} aria-hidden />
												{at < 9 && <kbd className="ai-question-key">{at + 1}</kbd>}
												{shown.label}
												{shown.recommended && <span className="ai-question-tag">{t('推荐')}</span>}
											</span>
											{choice.description && <span className="ai-question-note">{choice.description}</span>}
										</button>
									);
								})}
							</div>
						) : field.type === 'boolean' ? (
							<input type="checkbox" checked={value === true} disabled={!waiting} onChange={(event) => set(key, event.target.checked)} />
						) : (
							<input
								className="ai-question-words"
								type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
								placeholder={own(key) ? t('或者自己写…') : (field.description ?? '')}
								aria-label={own(key) ? t('自己写的回答') : (field.title ?? key)}
								disabled={!waiting}
								value={typeof value === 'string' || typeof value === 'number' ? value : ''}
								onChange={(event) => set(key, field.type === 'number' || field.type === 'integer' ? Number(event.target.value) : event.target.value)}
							/>
						)}
					</div>
				);
			})}
		</>
	);
	if (docked) {
		// Over the input (OpenChamber's FormDock): AI 问你 and how many questions; the fields; 跳过 at the left, 回答 at the right.
		const count = fields.filter(([key]) => !own(key)).length;
		return (
			<DockPanel
				ref={card}
				className="ai-question"
				role="group"
				aria-label={item.message}
				data-asking={item.id}
				tabIndex={-1}
				onKeyDown={onKeyDown}
				{...handlers}
				mark={<CircleHelp className="is-mark is-question" aria-hidden />}
				title={t('AI 问你')}
				count={place ?? (count > 1 ? t('{count} 个问题', { count }) : undefined)}
				folded={folded}
				onFold={() => setFolded(!folded)}
			>
				<div className="oc-floating-panel-body">{body}</div>
				<div className="oc-floating-panel-actions ai-question-actions">
					<button type="button" className="oc-button" disabled={!waiting} onClick={() => answer({ action: 'decline' })}>
						{t('跳过')}
					</button>
					{/* Why 回答 cannot be pressed yet: an empty answer reaches the AI as `undefined`. */}
					{waiting && !ready && <span className="ai-question-need">{t('先选一个，或者自己写一句')}</span>}
					<span className="ai-keys-hint">{t('数字选 · ↑↓ 移动 · 回车确定 · ⌘↩ 回答 · Esc 跳过')}</span>
					<span className="oc-spacer" />
					<button type="button" className="oc-button is-primary is-answer" disabled={!waiting || !ready} title={ready ? undefined : t('先选一个，或者自己写一句')} onClick={() => ready && answer({ action: 'accept', content: ready })}>
						{sent ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
						{t('回答')}
					</button>
				</div>
			</DockPanel>
		);
	}
	return (
		<div ref={card} className="ai-question" role="group" aria-label={item.message} data-asked={item.id} tabIndex={-1} onKeyDown={onKeyDown} {...handlers}>
			{body}
			<div className="ai-question-actions">
				<button type="button" className="is-answer" disabled={!waiting || !ready} title={ready ? undefined : t('先选一个，或者自己写一句')} onClick={() => ready && answer({ action: 'accept', content: ready })}>
					{t('回答')}
				</button>
				<button type="button" disabled={!waiting} onClick={() => answer({ action: 'decline' })}>
					{t('跳过')}
				</button>
				{/* Why 回答 cannot be pressed yet: an empty answer reaches the AI as `undefined`. */}
				{waiting && !ready && <span className="ai-question-need">{t('先选一个，或者自己写一句')}</span>}
				<span className="ai-keys-hint">{t('数字选 · ↑↓ 移动 · 回车确定 · ⌘↩ 回答 · Esc 跳过')}</span>
			</div>
		</div>
	);
}
