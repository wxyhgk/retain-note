/**
 * Which rows a view shows, as kept in its settings (config.ts): `filter`, conditions every one of which must hold, and
 * beside them (they too must hold) `filterGroup`, conditions of which all or any must (高级筛选), groups of them among them:
 *
 *     "filter": [{ "column": "方法", "op": "any", "value": ["B3LYP"] }],
 *     "filterGroup": { "match": "any", "rules": [{ "column": "能量", "op": "lt", "value": "-76" }, { "match": "all", "rules": [...] }] }
 *
 * A setting of its own, not an entry among `filter`'s: a RetainNote from before it takes out of `filter` what it does not
 * know, but writes a setting it does not know back as it is.
 */

/**
 * A row is shown when its value in `column` is as `op` says of `value`: words held (`contains`), a number or a date
 * compared, one of some choices (`any`, `value` a list), a box ticked or not (`checked`, `"true"`), nothing in it.
 * A date may be compared to a word (RELATIVE_DAYS), which is what day it is when the rows are shown.
 */
export type FilterOp = 'contains' | 'not-contains' | 'is' | 'is-not' | 'gt' | 'lt' | 'ge' | 'le' | 'before' | 'after' | 'any' | 'none' | 'checked' | 'empty' | 'not-empty';
export type Filter = { column: string; op: FilterOp; value: string | string[] };
/** Conditions of which all (且) or any (或) must hold. */
export type FilterGroup = { match: 'all' | 'any'; rules: FilterRule[] };
export type FilterRule = Filter | FilterGroup;
/** What a view (and the config showing it) says of the rows shown. */
export type Filters = { filter: Filter[]; filterGroup?: FilterGroup };

export const isGroup = (rule: FilterRule): rule is FilterGroup => 'rules' in rule;

/** Whether a condition is filled in: one that is not yet has no say (among those of which any must hold too). */
export function asks(rule: FilterRule): boolean {
	if (isGroup(rule)) return rule.rules.some(asks);
	return rule.op === 'empty' || rule.op === 'not-empty' || rule.op === 'checked' || rule.value.length > 0;
}

/** How many conditions there are in a group, those of the groups in it too. */
export const countRules = (group: FilterGroup): number => group.rules.reduce((count, rule) => count + (isGroup(rule) ? countRules(rule) : 1), 0);

/** A group as written, each of its conditions read by `one` (null: not one); undefined when nothing is left of it. */
export function readGroup(raw: unknown, one: (raw: unknown) => Filter | null): FilterGroup | undefined {
	const rulesOf = (each: unknown) => (each && typeof each === 'object' && Array.isArray((each as FilterGroup).rules) ? (each as FilterGroup).rules : null);
	const rules = rulesOf(raw)
		?.map((each) => (rulesOf(each) ? readGroup(each, one) : one(each)))
		.filter((each): each is FilterRule => Boolean(each));
	return rules?.length ? { match: (raw as FilterGroup).match === 'any' ? 'any' : 'all', rules } : undefined;
}

function mapGroup(group: FilterGroup, change: (filter: Filter) => Filter | null): FilterGroup | undefined {
	const rules = group.rules.map((rule) => (isGroup(rule) ? mapGroup(rule, change) : change(rule))).filter((rule): rule is FilterRule => Boolean(rule));
	return rules.length ? { ...group, rules } : undefined;
}

/** Every condition, in the groups too, as `change` makes it (null: taken away; a group with none left goes with them). */
export function mapFilters({ filter, filterGroup }: Filters, change: (filter: Filter) => Filter | null): Filters {
	return {
		filter: filter.map(change).filter((each): each is Filter => each !== null),
		filterGroup: filterGroup && mapGroup(filterGroup, change),
	};
}

/** The conditions on `column` taken away (it is gone, or of another kind). */
export const withoutFiltersOn = (filters: Filters, column: string): Filters => mapFilters(filters, (each) => (each.column === column ? null : each));

/** A choice of `column` renamed in the conditions, or (null) taken out of them. */
export const renamedChoice = (filters: Filters, column: string, from: string, to: string | null): Filters =>
	mapFilters(filters, (each) => (each.column === column && Array.isArray(each.value) ? { ...each, value: each.value.flatMap((value) => (value !== from ? [value] : to === null ? [] : [to])) } : each));

/** A group that says no more than `filter` can (no 或, no group in it) put among it: the file as it is without groups. */
export function foldedFilters({ filter, filterGroup }: Filters): Filters {
	if (!filterGroup || (filterGroup.match === 'any' && filterGroup.rules.length > 1) || filterGroup.rules.some(isGroup)) return { filter, filterGroup };
	return { filter: [...filter, ...(filterGroup.rules as Filter[])], filterGroup: undefined };
}

/** The days a date may be compared to by a word: 今天, 昨天, 明天, 过去 7 天, 未来 7 天 (today the last, the first of them), 本周 (from Monday), 本月. */
export const RELATIVE_DAYS = ['today', 'yesterday', 'tomorrow', 'past-7-days', 'next-7-days', 'this-week', 'this-month'] as const;
export type RelativeDay = (typeof RELATIVE_DAYS)[number];
export const isRelativeDay = (value: unknown): value is RelativeDay => RELATIVE_DAYS.includes(value as RelativeDay);

/** A day as it is kept, by the clock here: `2026-10-20`. */
export const dayText = (date: Date): string => [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

/** The first and the last day a word means, by the clock and the time zone here. */
export function relativeDays(word: RelativeDay, now = new Date()): { from: string; to: string } {
	const [year, month, date] = [now.getFullYear(), now.getMonth(), now.getDate()];
	// (Days counted on the calendar, not in hours: a day the clocks change is one too.)
	const days = (from: number, to: number) => ({ from: dayText(new Date(year, month, date + from)), to: dayText(new Date(year, month, date + to)) });
	switch (word) {
		case 'today':
			return days(0, 0);
		case 'yesterday':
			return days(-1, -1);
		case 'tomorrow':
			return days(1, 1);
		case 'past-7-days':
			return days(-6, 0);
		case 'next-7-days':
			return days(0, 6);
		case 'this-week': {
			const since = (now.getDay() + 6) % 7;
			return days(-since, 6 - since);
		}
		case 'this-month':
			return { from: dayText(new Date(year, month, 1)), to: dayText(new Date(year, month + 1, 0)) };
	}
}
