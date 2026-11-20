/** An atom where it is, in ångström. */
export type Atom = { symbol: string; x: number; y: number; z: number };
export const ELEMENT_SYMBOLS: readonly string[];
export const HARTREE_IN_EV: number;
export const HARTREE_IN_KCAL: number;
export function elementSymbol(written: string): string;
export function formulaOf(atoms: ReadonlyArray<{ symbol: string }>): string;
