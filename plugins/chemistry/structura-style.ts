/**
 * Structura's stylesheet (chem-structura/style.css) brings Tailwind's utilities with it, global and made
 * stronger with `:not(#\#)`: `.bg-background`, `.focus\:bg-accent`, `.flex`… The RetainNote's shell has
 * classes of the same names (shadcn/ui), so once a structure was drawn its menus and dialogs took Structura's
 * look: a hovered item dark on dark, a dialog with no background (`--background` is Structura's own,
 * defined only within it). Its own resets and colours already keep to `.chem-app` and `.chem-overlay`;
 * here the utilities are made to keep there too: each selector of theirs matched only on those or within
 * them. `:where()` weighs nothing, so within Structura each rule is as strong as it was.
 *
 * (`@scope (.chem-app, .chem-overlay)` would not do: its rules do not reach the root itself, and Structura
 * puts utilities on `.chem-app` and `.chem-overlay` too.)
 */

const ROOTS = ':where(.chem-app,.chem-overlay)';

/** A selector list's selectors, split at the commas between them (not those in `:is(…)`, `[a="…"]` or escaped). */
export function splitSelectors(list: string): string[] {
	const selectors: string[] = [];
	let depth = 0;
	let quote = '';
	let start = 0;
	for (let at = 0; at < list.length; at += 1) {
		const char = list[at];
		if (char === '\\') {
			at += 1;
		} else if (quote) {
			if (char === quote) quote = '';
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if (char === '(' || char === '[') {
			depth += 1;
		} else if (char === ')' || char === ']') {
			depth -= 1;
		} else if (char === ',' && depth === 0) {
			selectors.push(list.slice(start, at).trim());
			start = at + 1;
		}
	}
	selectors.push(list.slice(start).trim());
	return selectors.filter(Boolean);
}

/**
 * A rule's selector kept to Structura: each selector matched on `.chem-app` / `.chem-overlay` or within
 * them. Null for one that is Structura's own already (it names `.chem-…` or `<chem-molecule>`).
 */
export function keptToStructura(selectorText: string): string | null {
	if (selectorText.includes('chem-')) return null;
	return splitSelectors(selectorText)
		.flatMap((selector) => [`${ROOTS}${selector}`, `${ROOTS} ${selector}`])
		.join(',');
}

function keepRules(rules: CSSRuleList): void {
	for (const rule of rules) {
		if (rule instanceof CSSStyleRule) {
			const kept = keptToStructura(rule.selectorText);
			if (kept) rule.selectorText = kept;
		} else if (rule instanceof CSSGroupingRule) {
			// @media, @supports: the utilities in them.
			keepRules(rule.cssRules);
		}
	}
}

let adopted = false;

/** Structura's stylesheet on the page, once, its utilities kept to it. */
export function adoptStructuraStyle(css: string): void {
	if (adopted) return;
	adopted = true;
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(css);
	keepRules(sheet.cssRules);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
