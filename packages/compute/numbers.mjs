/**
 * Numbers as a calculation's card and sheet show them, the same in the browser and in the blog's build (plugins/qc's
 * card is drawn there): a minus sign, not a hyphen.
 */

/** `text` (a number written out) with a leading hyphen made a minus sign: `-3` → `−3`. */
export function minus(text) {
	return text.replace(/^-/u, '−');
}

/** `value` with `digits` decimals, a minus sign for a negative one: `signed(-76.4, 3)` → `−76.400`. */
export function signed(value, digits) {
	return minus(value.toFixed(digits));
}
