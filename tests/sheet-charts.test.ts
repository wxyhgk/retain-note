import assert from 'node:assert/strict';
import test from 'node:test';
import { chartWorkbook } from './fixtures/chart-workbook.ts';
import { parseWorkbook } from '../packages/office/sheet-parse.ts';
import type { SheetData } from '../packages/office/sheet-data.ts';
import { checkedArchive } from '../packages/office/sheet-charts.ts';

function sheets(bytes: Uint8Array) {
	const result: SheetData[] = [];
	assert.equal(parseWorkbook(bytes, (sheet) => result.push(sheet)), null);
	return result;
}

test('charts resolve visible, stored cells on their own sheet and retain both kinds of anchor', async () => {
	const [sheet, other] = sheets(await chartWorkbook());
	assert.equal(other!.charts, undefined);
	assert.deepEqual(sheet!.charts?.map((chart) => chart.kind), ['column', 'line', 'pie']);
	assert.equal(sheet!.chartWarning, undefined);
	const [chart, second] = sheet!.charts!;
	assert.equal(chart!.title, 'Count & day');
	assert.deepEqual(chart!.labels, ['Mon', 'Wed']);
	assert.deepEqual(chart!.series, [{ name: 'Count', values: [3, 5] }]);
	assert.equal(chart!.width, 280);
	assert.equal(chart!.height, 180);
	assert.equal(second!.to?.col, 6);
	assert.equal(sheet!.colWidths?.[2], 0);
	assert.equal(sheet!.rowHeights?.[2], 0);
});

test('a damaged, oversized, unsupported, cross-sheet or uncached chart never replaces the grid', async () => {
	for (const options of [{ formula: 'Other!B2:B4' }, { formula: 'B2:B9999' }, { missing: true }, { kinds: ['scatterChart'] }]) {
		const [sheet] = sheets(await chartWorkbook(options));
		assert.match(sheet!.text, /Mon/u);
		assert.equal(sheet!.charts, undefined);
		assert.ok(sheet!.chartWarning);
	}
	const [broken] = sheets(await chartWorkbook({ broken: true }));
	assert.equal(broken!.charts?.length, 2);
	assert.ok(broken!.chartWarning);
	const [many] = sheets(await chartWorkbook({ kinds: Array(30).fill('pieChart') }));
	assert.equal(many!.charts?.length, 24);
	assert.ok(many!.chartWarning);
	const bytes = await chartWorkbook();
	assert.ok(checkedArchive(bytes));
	new DataView(bytes.buffer, bytes.byteOffset).setUint32(22, 0xffffffff, true);
	assert.equal(checkedArchive(bytes), null);
});
