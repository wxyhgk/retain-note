import { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, KeyRound, LoaderCircle, RefreshCw, Sparkles, Square } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { AI_PROMPT_MOST, shown, type Column, type Row } from '@blog/database/config.ts';
import { MenuLine, MenuRow } from './database-parts';
import type { Database } from './DatabaseView';

// From Ramet: packages/web/src/collection/ai-prop-settings.tsx (AGPL): an AI column's settings in its menu, its
// instruction typed (kept as it is left), 填空白行, 全部重新生成, 自动更新.

/** How many characters of a row's text the AI reads, as the server says (ai-columns.mjs BODY_MOST) until it has. */
const BODY_MOST = 4000;

/**
 * An AI column's part of its menu (DatabaseTable.tsx ColumnMenu): what the AI is to fill it with (typed; kept once the
 * field is left, or the menu closes: `draft`), what it is given of a row and how much of its text; whether there is a
 * model to ask (none: 去填 key); 填空白行; 全部重新生成 (asked first; a name typed in the menu kept first: `commitName`;
 * the menu closed then, the cells seen); how many rows are being filled, 停止; 自动更新.
 */
export function AiColumnSettings({ column, database, draft, commitName }: { column: Column; database: Database; draft: { current: string | null }; commitName(): string }) {
	const stored = column.prompt ?? '';
	const [typed, setTyped] = useState(stored);
	const [asking, setAsking] = useState(false);
	const editing = useRef(false);
	useEffect(() => {
		if (!editing.current) setTyped(stored);
	}, [stored]);
	useEffect(() => void database.readAi(), []);
	const keep = () => {
		editing.current = false;
		database.setAiPrompt(column.name, typed);
		draft.current = null;
	};
	const fill = (scope: 'empty' | 'all') => {
		// A name typed in the menu: kept first, the cells written under it.
		const name = commitName();
		editing.current = false;
		database.setAiPrompt(name, typed);
		draft.current = null;
		setAsking(false);
		// The menu out of the way: the cells seen as they are filled (停止 in it again).
		database.setMenuFor(null);
		void database.fillAi({ ...column, name }, scope, typed.trim());
	};
	const model = database.aiModel;
	const busy = database.aiBusy(column.name);
	const most = database.aiBodyMost ?? BODY_MOST;
	return (
		<div className="db-ai-settings" data-database-ai-settings>
			<div className="db-menu-caption">{t('要 AI 填什么')}</div>
			<textarea
				className="db-ai-prompt"
				data-database-ai-prompt
				rows={3}
				maxLength={AI_PROMPT_MOST}
				placeholder={t('比如「用一句话总结这篇文献的结论」「判断优先级：高 / 中 / 低」')}
				value={typed}
				onFocus={() => (editing.current = true)}
				onChange={(event) => {
					setTyped(event.target.value);
					draft.current = event.target.value;
				}}
				onBlur={keep}
				onKeyDown={(event) => event.stopPropagation()}
			/>
			<p className="db-ai-note">{t('AI 读每一行的标题、其他属性和页面正文（正文只读前 {count} 字），只把这些发给模型；别的 AI 列不读。', { count: most })}</p>
			{model && !model.ready ? (
				<div className="db-ai-model is-missing" data-database-ai-model="missing">
					<span>{t('还没有便宜的模型，AI 列要用它')}</span>
					<button type="button" className="db-ai-model-go" data-database-ai-choose-model onClick={() => database.host.ai?.chooseModel()}>
						<KeyRound aria-hidden />
						{t('去填 key')}
					</button>
				</div>
			) : model ? (
				<div className="db-ai-model" data-database-ai-model="ready" title={model.label}>
					{t('用 {model}', { model: model.label })}
				</div>
			) : null}
			{asking ? (
				<>
					<p className="db-menu-text" data-database-ai-confirm>
						{t('全部重新生成「{name}」？每一行的这一格都会被 AI 重写，手改过的也会（各页改之前都存了历史版本）。', { name: column.name })}
					</p>
					<MenuRow icon={RefreshCw} onClick={() => fill('all')} data-database-ai-confirm-all>
						{t('重新生成')}
					</MenuRow>
					<MenuRow onClick={() => setAsking(false)}>{t('取消')}</MenuRow>
				</>
			) : (
				<>
					<MenuRow icon={Sparkles} onClick={() => fill('empty')} data-database-ai-fill="empty">
						{t('填空白行')}
					</MenuRow>
					<MenuRow icon={RefreshCw} onClick={() => setAsking(true)} data-database-ai-fill="all">
						{t('全部重新生成')}
					</MenuRow>
				</>
			)}
			{busy > 0 && (
				<MenuRow icon={Square} onClick={() => void database.cancelAi(column)} note={t('正在填 {count} 行', { count: busy })} data-database-ai-stop>
					{t('停止')}
				</MenuRow>
			)}
			<MenuLine />
			<MenuRow icon={RefreshCw} onClick={() => database.setAiAuto(column.name, !column.auto)} note={column.auto ? <Check aria-hidden /> : null} data-database-ai-auto={column.auto ? 'on' : 'off'}>
				{t('自动更新')}
			</MenuRow>
			<p className="db-ai-note">{t('新加一行，或一行的标题、其他属性改了，停手几秒后重新生成这一格（改正文不算）。AI 自己写的、你手改的这一格不会再触发。')}</p>
		</div>
	);
}

/**
 * An AI column's cell (not being typed in): its words; while the AI fills it, a turning mark over a shimmer; failed,
 * why (red; its words kept if it had some); on hover, ↻ to have it filled again. Clicked, typed in as a text cell.
 */
export function AiCell({ row, column, database }: { row: Row; column: Column; database: Database }) {
	const value = row.props[column.name];
	const cell = database.aiCell(row.slug, column.name);
	const busy = cell?.state === 'queued' || cell?.state === 'running';
	const error = cell?.state === 'error' ? (cell.error ?? t('没能生成')) : '';
	const text = shown(value);
	return (
		<div
			role="button"
			tabIndex={-1}
			className={cn('db-cell db-ai-cell', busy && 'is-ai-busy', error && 'is-ai-error')}
			data-database-cell
			data-ai-state={cell?.state ?? 'idle'}
			onClick={() => database.setEditing({ slug: row.slug, column: column.name })}
		>
			{busy && <LoaderCircle aria-label={cell?.state === 'running' ? t('AI 正在填') : t('等着 AI 填')} className="db-ai-spin" />}
			{text ? <span className="db-cell-text">{text}</span> : error ? <span className="db-ai-error-text" title={error}>{error}</span> : null}
			{error && text && (
				<span className="db-ai-error-mark" title={error} role="img" aria-label={error}>
					<CircleAlert aria-hidden />
				</span>
			)}
			{!busy && database.host.ai && (
				<button
					type="button"
					className="db-ai-again"
					aria-label={t('让 AI 重新生成这一格')}
					title={t('让 AI 重新生成这一格')}
					data-database-ai-again
					onMouseDown={(event) => event.stopPropagation()}
					onClick={(event) => {
						event.stopPropagation();
						void database.fillAi(column, 'rows', undefined, [row.slug]);
					}}
				>
					<RefreshCw aria-hidden />
				</button>
			)}
		</div>
	);
}
