import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Copy, Plus, Trash2 } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { asks, filterOps, isGroup, TITLE, type DatabaseConfig, type Filter, type FilterGroup, type FilterOp, type FilterRule } from '@blog/database/config.ts';
import { DayValue, newFilter, opName, OptionValues, typeOf, ValueField, valueText } from './database-filter-value';
import { Choose, MenuLine, MenuRow, Pop } from './database-parts';

/**
 * 高级筛选, as Notion's: a line for each condition (当 …, 且 or 或 …), groups of them among them. What it is of: the
 * view's `filterGroup`; when it has none, its `filter` (all of which must hold, which is what they say as chips), so that
 * the file gets a group only once there is a 或, or a group, in it.
 */
export function AdvancedFilter({ config, change, close }: { config: DatabaseConfig; change(next: DatabaseConfig): void; close(): void }) {
	const group: FilterGroup = config.filterGroup ?? { match: 'all', rules: config.filter };
	/** The conditions beside the group, on chips of their own. */
	const beside = config.filterGroup ? config.filter : [];
	const keep = ({ match, rules }: FilterGroup) => {
		if (!rules.length) change({ ...config, filter: beside, filterGroup: undefined });
		else if (match === 'all' && !beside.length && !rules.some(isGroup)) change({ ...config, filter: rules as Filter[], filterGroup: undefined });
		else change({ ...config, filter: beside, filterGroup: { match, rules } });
		// (None left of it, others on their chips: those are not what this is of.)
		if (!rules.length && beside.length) close();
	};
	// The keys go to the line added, or to the one in the place of the one taken away (once it is there).
	const box = useRef<HTMLDivElement>(null);
	const wanted = useRef<string | null>(null);
	useEffect(() => {
		const found = wanted.current && box.current?.querySelector<HTMLElement>(wanted.current);
		if (!found) return;
		wanted.current = null;
		found.focus();
	});
	return (
		<div ref={box} className="db-menu" data-database-advanced-panel>
			{!group.rules.length && <div className="db-menu-caption">{t('还没有条件，显示所有行')}</div>}
			<Rules config={config} group={group} keep={keep} at="" focus={(selector) => (wanted.current = selector)} />
			{group.rules.length > 0 && (
				<>
					<MenuLine />
					<MenuRow
						icon={Trash2}
						danger
						onClick={() => {
							close();
							change({ ...config, filter: beside, filterGroup: undefined });
						}}
						data-database-advanced-remove
					>
						{t('删除高级筛选')}
					</MenuRow>
				</>
			)}
		</div>
	);
}

/** The lines of a group; `at`: where it is (`''`, in it `0`, `1`…, in the group that is `1`: `1.0`…). */
function Rules({ config, group, keep, at, focus }: { config: DatabaseConfig; group: FilterGroup; keep(next: FilterGroup): void; at: string; focus(selector: string): void }) {
	const { match, rules } = group;
	const path = (index: number) => `${at}${at && '.'}${index}`;
	const line = (index: number, part: string) => `[data-database-rule="${path(index)}"] ${part}`;
	const put = (next: FilterRule[]) => keep({ match, rules: next });
	const add = (rule: FilterRule) => {
		focus(line(rules.length, '.db-rule-column select'));
		put([...rules, rule]);
	};
	const remove = (index: number) => {
		focus(rules.length > 1 ? `[data-database-rule-remove="${path(Math.min(index, rules.length - 2))}"]` : '[data-database-rule-add=""]');
		put(rules.filter((_, each) => each !== index));
	};
	const copy = (index: number) => {
		focus(line(index + 1, '.db-rule-column select'));
		put([...rules.slice(0, index + 1), structuredClone(rules[index]!), ...rules.slice(index + 1)]);
	};
	/** A new condition's column: the last one's (or is most often of the same), else the first. */
	const column = [...rules].reverse().find((rule): rule is Filter => !isGroup(rule))?.column ?? config.columns[0]?.name ?? TITLE;
	const word = match === 'any' ? t('或') : t('且');
	return (
		<div className="db-rules" role="group" aria-label={match === 'any' ? t('满足任意一条') : t('全部满足')}>
			{rules.map((rule, index) => (
				<div key={index} className="db-rule" data-database-rule={path(index)}>
					<div className="db-rule-lead">
						{index === 0 ? (
							<span>{t('当')}</span>
						) : index === 1 ? (
							<Choose aria-label={t('条件之间')} value={match} data-database-rule-match={at} onChange={(event) => keep({ match: event.target.value as FilterGroup['match'], rules })}>
								<option value="all">{t('且')}</option>
								<option value="any">{t('或')}</option>
							</Choose>
						) : (
							<span>{word}</span>
						)}
					</div>
					{isGroup(rule) ? (
						<div className="db-rule-group">
							<Rules config={config} group={rule} keep={(next) => (next.rules.length ? put(rules.map((each, other) => (other === index ? next : each))) : remove(index))} at={path(index)} focus={focus} />
						</div>
					) : (
						<Condition config={config} filter={rule} set={(next) => rules[index] && put(rules.map((each, other) => (other === index ? next : each)))} />
					)}
					<div className="db-rule-tools">
						<button type="button" className="db-icon-button" aria-label={isGroup(rule) ? t('复制条件组') : t('复制条件')} title={t('复制')} data-database-rule-copy={path(index)} onClick={() => copy(index)}>
							<Copy aria-hidden />
						</button>
						<button type="button" className="db-icon-button" aria-label={isGroup(rule) ? t('删除条件组') : t('删除条件')} title={t('删除')} data-database-rule-remove={path(index)} onClick={() => remove(index)}>
							<Trash2 aria-hidden />
						</button>
					</div>
				</div>
			))}
			<button type="button" className="db-rule-add" data-database-rule-add={at} onClick={() => add(newFilter(config, column))}>
				<Plus aria-hidden />
				{t('添加条件')}
			</button>
			{at === '' && (
				<button
					type="button"
					className="db-rule-add"
					data-database-rule-add-group
					onClick={() => {
						// Of the other kind (the same would say nothing more than the lines themselves).
						focus(`[data-database-rule="${rules.length}.0"] .db-rule-column select`);
						put([...rules, { match: match === 'any' ? 'all' : 'any', rules: [newFilter(config, column)] }]);
					}}
				>
					<Plus aria-hidden />
					{t('添加条件组')}
				</button>
			)}
		</div>
	);
}

/** A condition on a line: which column, how, of what. */
function Condition({ config, filter, set }: { config: DatabaseConfig; filter: Filter; set(next: Filter): void }) {
	const [picking, setPicking] = useState(false);
	const type = typeOf(config, filter.column);
	const value = (next: Filter['value']) => set({ ...filter, value: next });
	const text = valueText(config, filter);
	return (
		<div className="db-rule-parts">
			<Choose
				className="db-rule-column"
				aria-label={t('哪个属性')}
				value={filter.column}
				onChange={(event) => {
					const column = event.target.value;
					// (Of the same kind: how and of what stay, but for choices, which are each column's own.)
					set(typeOf(config, column) === type && !Array.isArray(filter.value) ? { ...filter, column } : newFilter(config, column));
				}}
			>
				{[TITLE, ...config.columns.map((column) => column.name)].map((name) => (
					<option key={name}>{name}</option>
				))}
			</Choose>
			{type !== 'checkbox' && (
				<Choose className="db-rule-op" aria-label={t('怎么比')} value={filter.op} data-database-filter-op onChange={(event) => set({ ...filter, op: event.target.value as FilterOp })}>
					{filterOps(type).map((op) => (
						<option key={op} value={op}>
							{opName(op, type)}
						</option>
					))}
				</Choose>
			)}
			{filter.op === 'empty' || filter.op === 'not-empty' ? null : type === 'checkbox' ? (
				<Choose className="db-rule-value" aria-label={t('筛选的值')} value={filter.value === 'false' ? 'false' : 'true'} data-database-filter-checked onChange={(event) => value(event.target.value)}>
					<option value="true">{t('已勾选')}</option>
					<option value="false">{t('未勾选')}</option>
				</Choose>
			) : type === 'select' || type === 'multi' || type === 'date' ? (
				<Pop
					open={picking}
					onOpenChange={setPicking}
					width={type === 'date' ? 280 : 240}
					trigger={
						<button type="button" className="db-rule-value db-rule-pick" aria-label={`${t('筛选的值')}：${text || t('未选')}`} data-database-filter-pick>
							<span className={asks(filter) ? 'db-chip-text' : 'db-chip-text db-faint'}>{text || (type === 'date' ? t('选日期…') : t('选选项…'))}</span>
							<ChevronDown aria-hidden />
						</button>
					}
				>
					<div className="db-menu">
						{type === 'date' ? (
							<DayValue
								value={filter.value}
								set={(day) => {
									setPicking(false);
									value(day);
								}}
							/>
						) : (
							<OptionValues column={config.columns.find((column) => column.name === filter.column) ?? {}} value={filter.value} set={value} />
						)}
					</div>
				</Pop>
			) : (
				<ValueField className="db-rule-value" value={typeof filter.value === 'string' ? filter.value : ''} numeric={type === 'number'} set={value} />
			)}
		</div>
	);
}
