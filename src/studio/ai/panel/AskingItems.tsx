import { useState } from 'react';


import { t } from '@blog/i18n/index.mjs';
import type { ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { answerWords } from './asked-list';
import { commandOf } from './tool-words';
import { Diff, Markdown, useItems, type ToolItem } from './item-base';

/** What the AI asks the author, as items of the AI panel: leave to do something, a question with its choices. */

const PERMISSION_NAMES: Record<string, string> = { allow_once: t('允许'), allow_always: t('总是允许'), reject_once: t('拒绝'), reject_always: t('总是拒绝') };
const PERMISSION_CHOSEN: Record<string, string> = { allow_once: t('已允许'), allow_always: t('已总是允许'), reject_once: t('已拒绝'), reject_always: t('已总是拒绝') };
export function Permission({ item, tool }: { item: Extract<ConversationItem, { kind: 'permission' }>; tool: ToolItem | undefined }) {
	const { actions } = useItems();
	const [answered, setAnswered] = useState(false);
	const what = (tool && commandOf(tool)) || item.title || t('这一步');
	const chosen = item.chosen ? item.options.find((entry) => entry.optionId === item.chosen) : undefined;
	// What it asks leave for, there to be read before it is allowed: the change to a file, the plan, what it says of it.
	const diffs = tool?.content.flatMap((content) => (content.type === 'diff' ? [content] : [])) ?? [];
	const plan = (tool?.rawInput as { plan?: unknown } | null)?.plan;
	const texts = tool?.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text && content.content.text !== what ? [content.content.text] : [])) ?? [];
	return (
		<div className={`ai-permission${item.chosen ? ' is-answered' : ''}`}>
			<p className="ai-permission-ask">{t('要允许它这么做吗？')}</p>
			<code className="ai-permission-what">{what}</code>
			{!item.chosen && (diffs.length > 0 || typeof plan === 'string' || texts.length > 0) && (
				<div className="ai-permission-detail">
					{diffs.map((diff, at) => (
						<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} />
					))}
					{typeof plan === 'string' ? <Markdown className="ai-tool-text" text={plan} /> : texts.map((text, at) => <Markdown key={at} className="ai-tool-text" text={text} />)}
				</div>
			)}
			{item.chosen ? (
				<p className="ai-permission-answer">{chosen ? (PERMISSION_CHOSEN[chosen.kind] ?? t('已{choice}', { choice: chosen.name })) : t('没有回答（已停止）')}</p>
			) : (
				<div className="ai-permission-choices">
					{item.options.map((option) => (
						<button
							key={option.optionId}
							type="button"
							className={option.kind.startsWith('allow') ? 'is-allow' : 'is-reject'}
							title={option.name}
							disabled={answered}
							onClick={() => {
								setAnswered(true);
								actions.answer(item.id, option.optionId);
							}}
						>
							{PERMISSION_NAMES[option.kind] ?? option.name}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

type Choice = { const: string; title?: string; description?: string };

/**
 * A question it asks (Claude Code's AskUserQuestion, as an ACP form): each field a row of choices (one, or several), or
 * words; a field `…_custom` the words of one's own for the question before it. Answered, what was chosen, in a line.
 */
export function Question({ item }: { item: Extract<ConversationItem, { kind: 'question' }> }) {
	const { conversation, actions } = useItems();
	const [values, setValues] = useState<Record<string, unknown>>({});
	const [sent, setSent] = useState(false);
	const fields = Object.entries(item.schema?.properties ?? {});
	const own = (key: string) => /_custom$/u.test(key);
	const set = (key: string, value: unknown) => setValues((now) => ({ ...now, [key]: value }));
	const answer = (response: Parameters<typeof actions.answerQuestion>[1]) => {
		setSent(true);
		actions.answerQuestion(item.id, response);
	};
	if (item.answer) {
		return (
			<div className="ai-question is-answered" data-asked={item.id}>
				<p className="ai-question-ask">{item.message}</p>
				<p className="ai-question-answer">{answerWords(item)}</p>
			</div>
		);
	}
	const waiting = conversation?.state === 'running' && !sent;
	return (
		<div className="ai-question" role="group" aria-label={item.message} data-asked={item.id}>
			<p className="ai-question-ask">{item.message}</p>
			{fields.map(([key, field]) => {
				const choices: Choice[] = field.oneOf ?? field.items?.anyOf ?? [];
				const several = Boolean(field.items?.anyOf);
				const value = values[key];
				return (
					<div key={key} className="ai-question-field">
						{!own(key) && (field.title || (fields.filter(([other]) => !own(other)).length > 1 && field.description)) && (
							<p className="ai-question-label">{[field.title, fields.filter(([other]) => !own(other)).length > 1 ? field.description : ''].filter(Boolean).join(' · ')}</p>
						)}
						{choices.length > 0 ? (
							<div className="ai-question-choices">
								{choices.map((choice) => {
									const chosen = several ? Array.isArray(value) && value.includes(choice.const) : value === choice.const;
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
											<span className="ai-question-choice">{choice.title ?? choice.const}</span>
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
			<div className="ai-question-actions">
				<button type="button" className="is-answer" disabled={!waiting} onClick={() => answer({ action: 'accept', content: values })}>
					{t('回答')}
				</button>
				<button type="button" disabled={!waiting} onClick={() => answer({ action: 'decline' })}>
					{t('跳过')}
				</button>
			</div>
		</div>
	);
}
