import assert from 'node:assert/strict';
import test from 'node:test';

import { ELEMENT_SYMBOLS, HARTREE_IN_KCAL, elementSymbol, formulaOf } from '../chem/chem.mjs';

test('the elements by atomic number, a dummy atom first; symbols written in any case are the elements', () => {
	assert.equal(ELEMENT_SYMBOLS[0], 'X');
	assert.equal(ELEMENT_SYMBOLS[8], 'O');
	assert.equal(ELEMENT_SYMBOLS[118], 'Og');
	assert.equal(elementSymbol('CL'), 'Cl');
	assert.equal(Math.round(HARTREE_IN_KCAL), 628);
});

test('a sum formula in Hill order: C, H, then the rest; without carbon, all by symbol; any case the same element', () => {
	const atom = (symbol: string) => ({ symbol, x: 0, y: 0, z: 0 });
	assert.equal(formulaOf(['C', 'H', 'H', 'O', 'c', 'H', 'H', 'H', 'H'].map(atom)), 'C2H6O');
	assert.equal(formulaOf(['O', 'H', 'H'].map(atom)), 'H2O');
	assert.equal(formulaOf(['Cl', 'n', 'H', 'H', 'H', 'H'].map(atom)), 'ClH4N');
	assert.equal(formulaOf([]), '');
});
