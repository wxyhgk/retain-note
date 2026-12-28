import { strict as assert } from 'node:assert';
import test from 'node:test';

import { chartData, chartPoints, fitted, places, scaleOf, tickText, wordsWidth } from '../chart.ts';
import { calculate, chartOf, newView, readConfig, renamedInViews, switchView, writeConfig, type ChartSettings, type Column, type Row } from '../config.ts';

const COLUMNS: Column[] = [
	{ name: '方法', type: 'select', options: ['MP2', 'DFT', 'HF'] },
	{ name: '标签', type: 'multi', options: ['甲', '乙', '丙'] },
	{ name: '收敛', type: 'checkbox' },
	{ name: '日期', type: 'date' },
	{ name: '能量', type: 'number' },
	{ name: '耗时', type: 'number' },
	{ name: '备注', type: 'text' },
];
let made = 0;
const row = (props: Record<string, unknown>, title = `第${(made += 1)}行`): Row => ({ slug: `r${made}`, title, icon: '', props });
const chart = (settings: ChartSettings, columns = COLUMNS) => chartOf({ columns, chart: settings });
const drawn = (rows: Row[], settings: ChartSettings) => {
	const data = chartData(rows, chart(settings));
	return data.groups.map((group, index) => [group.label, ...data.cells.map((line) => line[index]!.text)]);
};

test('by a choice: in the choices’ order, those with rows; the rest, and none, after; none left out when asked', () => {
	const rows = [row({ 方法: 'DFT' }), row({ 方法: 'CC' }), row({}), row({ 方法: 'MP2' }), row({ 方法: 'DFT' })];
	assert.deepEqual(drawn(rows, { x: '方法' }), [['MP2', '1'], ['DFT', '2'], ['CC', '1'], ['未填', '1']]);
	const data = chartData(rows, chart({ x: '方法', hideEmpty: true }));
	assert.deepEqual([data.groups.length, data.total.text, data.repeated], [3, '4', false]);
	assert.deepEqual(data.groups.map((group) => group.option), ['MP2', 'DFT', 'CC']);
	assert.deepEqual(drawn([row({ 收敛: true }), row({ 收敛: false }), row({})], { x: '收敛' }), [['已勾选', '1'], ['未勾选', '2']]);
	assert.deepEqual(drawn([row({ 备注: '乙' }), row({ 备注: ' ' }), row({ 备注: '甲' })], { x: '备注' }), [['乙', '1'], ['甲', '1'], ['未填', '1']]);
	assert.deepEqual(drawn([row({ 能量: 1 }, '水'), row({ 能量: 2 }, '')], { x: '标题', calc: 'sum', y: '能量' }), [['水', '1'], ['未填', '2']]);
	assert.deepEqual(drawn([], { x: '方法' }), []);
});

test('a row of several choices is in each group; the total has it once', () => {
	const rows = [row({ 标签: ['甲', '乙'], 能量: 2, 方法: 'DFT' }), row({ 标签: ['甲'], 能量: 3, 方法: 'HF' })];
	const data = chartData(rows, chart({ x: '标签', calc: 'sum', y: '能量' }));
	assert.deepEqual([data.cells[0]!.map((cell) => cell.value), data.total.value, data.repeated], [[5, 2], 5, true]);
	// As the series too.
	const split = chartData(rows, chart({ x: '方法', series: '标签' }));
	assert.deepEqual([split.series.map((each) => each.label), split.total.value, split.repeated], [['甲', '乙'], 2, true]);
	assert.deepEqual(split.cells.map((line) => line.map((cell) => cell.value)), [[1, 1], [1, 0]]);
});

test('by days: a day, a week from Monday, a month, a year, those between too; wider when there would be too many', () => {
	const rows = [row({ 日期: '2026-10-31' }), row({ 日期: '2026-12-27' }), row({ 日期: '去年' })];
	assert.deepEqual(drawn(rows, { x: '日期' }), [['2026-10', '1'], ['2026-11', '0'], ['2026-12', '1'], ['未填', '1']]);
	assert.deepEqual(drawn(rows, { x: '日期', by: 'year', hideEmpty: true }), [['2026', '2']]);
	assert.equal(drawn(rows, { x: '日期', by: 'day', hideEmpty: true }).length, 58);
	const weeks = drawn(rows, { x: '日期', by: 'week', hideEmpty: true });
	assert.deepEqual([weeks[0]![0], weeks.at(-1)![0], weeks.length], ['2026-10-26 起', '2026-12-21 起', 9]);
	const long = chartData([row({ 日期: '2024-01-01' }), row({ 日期: '2026-01-01' })], chart({ x: '日期', by: 'day' }));
	assert.deepEqual([long.by, long.wider, long.groups.length], ['week', true, 105]);
	assert.equal(chartData([row({ 日期: '0100-01-01' }), row({ 日期: '9000-01-01' })], chart({ x: '日期', by: 'day' })).groups.length, 2);
	// Nothing to average in the month between: no value, not 0.
	assert.equal(chartData([row({ 日期: '2026-10-01', 能量: 1 }), row({ 日期: '2026-12-01', 能量: 1 })], chart({ x: '日期', calc: 'average', y: '能量' })).cells[0]![1]!.value, null);
});

test('by numbers: in round steps, in steps as wide as asked, each by itself', () => {
	const rows = [-3, 0, 4, 12, 19.9].map((能量) => row({ 能量 }));
	assert.deepEqual(drawn(rows, { x: '能量' }).map(([label]) => label), ['-5 到 0', '0 到 5', '5 到 10', '10 到 15', '15 到 20']);
	assert.deepEqual(drawn(rows, { x: '能量', by: 10 }), [['-10 到 0', '1'], ['0 到 10', '2'], ['10 到 20', '2']]);
	assert.deepEqual(drawn(rows, { x: '能量', by: 'value' }).map(([label]) => label), ['-3', '0', '4', '12', '19.9']);
	assert.deepEqual(drawn([row({ 能量: 0.3 }), row({ 能量: 0.1 })], { x: '能量', by: 0.1 }), [['0.1 到 0.2', '1'], ['0.2 到 0.3', '0'], ['0.3 到 0.4', '1']]);
	const narrow = chartData([row({ 能量: 0 }), row({ 能量: 1e6 })], chart({ x: '能量', by: 0.01 }));
	assert.ok(narrow.wider && narrow.groups.length < 20);
	assert.equal(drawn([row({ 能量: 7 }), row({ 能量: 7 })], { x: '能量' }).length, 1);
});

test('a value is said with the digits the author wrote: none rounded off, none a sum left', () => {
	const rows = [row({ 方法: 'DFT', 能量: -76.4123 }), row({ 方法: 'DFT', 能量: -76.42698765432101 })];
	const said = (calc: ChartSettings['calc'], among = rows) => drawn(among, { x: '方法', calc, y: '能量' })[0]![1];
	assert.equal(said('min'), '-76.42698765432101');
	assert.equal(said('max'), '-76.4123');
	assert.equal(said('sum', [rows[0]!]), '-76.4123');
	assert.equal(said('average', [rows[0]!, row({ 方法: 'DFT', 能量: -76.4124 })]), '-76.41235');
	assert.equal(said('sum', [row({ 方法: 'DFT', 能量: 0.1 }), row({ 方法: 'DFT', 能量: 0.2 })]), '0.3');
	assert.equal(said('average', [1, 1, 2].map((能量) => row({ 方法: 'DFT', 能量 }))), '1.33');
	assert.equal(said('sum', [1e-7, 2e-7].map((能量) => row({ 方法: 'DFT', 能量 }))), '3e-7');
	assert.equal(said('median', [1, 2, 4].map((能量) => row({ 方法: 'DFT', 能量 }))), '2');
	assert.deepEqual([places(-76.4123), places(1e-7), places(1.5e-7), places(1e21), places(3)], [4, 7, 8, 0, 0]);
	// The rows with no number said, not counted as 0.
	const some = chartData([...rows, row({ 方法: 'HF' })], chart({ x: '方法', calc: 'sum', y: '能量' }));
	assert.deepEqual([some.cells[0]!.at(-1), some.without.length], [{ value: null, text: '', rows: [some.without[0]] }, 1]);
});

test('too many: a ring’s least, and the series with the fewest rows, in 其他, worked out of all their rows', () => {
	const many = Array.from({ length: 50 }, (_, index) => Array.from({ length: index + 1 }, () => row({ 备注: `类${index}`, 方法: 'DFT', 能量: index }))).flat();
	const ring = chartData(many, chart({ kind: 'donut', x: '备注' }));
	assert.deepEqual([ring.groups.length, ring.groups.at(-1)!.label, ring.groups[0]!.label], [9, '其他（42 类）', '类42']);
	assert.equal(ring.cells[0]!.reduce((sum, cell) => sum + cell.value!, 0), many.length);
	const split = chartData(many, chart({ x: '方法', series: '备注', calc: 'average', y: '能量' }));
	assert.equal(split.series.length, 8);
	assert.equal(split.cells.at(-1)![0]!.value, workedAverage(many.filter((each) => (each.props.能量 as number) < 43)));
	const titles = chartData(Array.from({ length: 1000 }, () => row({})), chart({ x: '标题' }));
	assert.deepEqual([titles.groups.length, titles.groups.at(-1)!.label], [200, '其他（801 类）']);
});
const workedAverage = (rows: Row[]) => rows.reduce((sum, each) => sum + (each.props.能量 as number), 0) / rows.length;

test('a scatter: a point for each place, in the order of x; the rows that have none said', () => {
	const rows = [row({ 耗时: 10, 能量: 2, 方法: 'DFT' }), row({ 耗时: 1, 能量: -1, 方法: 'HF' }), row({ 耗时: 10, 能量: 2, 方法: 'DFT' }), row({ 能量: 3 }), row({ 耗时: 0, 能量: 1 })];
	const data = chartPoints(rows, chart({ kind: 'scatter', x: '耗时', y: '能量', series: '方法' }));
	assert.deepEqual(data.points.map((point) => [point.x, point.y, data.series[point.series]!.label, point.rows.length]), [[0, 1, '未填', 1], [1, -1, 'HF', 1], [10, 2, 'DFT', 2]]);
	assert.equal(data.without.length, 1);
	const log = chartPoints(rows, chart({ kind: 'scatter', x: '耗时', y: '能量', logX: true, logY: true }));
	assert.deepEqual([log.points.length, log.without.length], [1, 3]);
});

test('an axis has round ticks: bars from 0, whole for a count, below 0, one value, none, all 0, by powers of ten', () => {
	const axis = (values: number[], how = {}) => {
		const { from, to, ticks } = scaleOf(values, how);
		return [from, to, ticks.map((tick) => tick.text).join(' ')];
	};
	assert.deepEqual(axis([3, 97], { zero: true }), [0, 100, '0 20 40 60 80 100']);
	assert.deepEqual(axis([-37, 12], { zero: true }), [-40, 20, '-40 -30 -20 -10 0 10 20'].map((each) => each));
	assert.deepEqual(axis([1, 2], { zero: true, whole: true }), [0, 2, '0 1 2']);
	assert.deepEqual(axis([0, 0], { zero: true }), [0, 1, '0 0.2 0.4 0.6 0.8 1']);
	assert.deepEqual(axis([0], { zero: true, whole: true }), [0, 1, '0 1']);
	assert.deepEqual(axis([]), [0, 1, '0 0.2 0.4 0.6 0.8 1']);
	const near = scaleOf([-76.4123, -76.4119]);
	assert.ok(near.from > -76.42 && near.to < -76.41 && new Set(near.ticks.map((tick) => tick.text)).size === near.ticks.length);
	assert.equal(scaleOf([5]).place(5), 0.5);
	assert.deepEqual(axis([0.002, 5000], { log: true, zero: true }), [0.001, 10000, '0.001 0.1 10 1000']);
	const points = scaleOf([0.8, 12000], { log: true });
	assert.ok(points.from > 0.5 && points.to < 20000 && points.place(0.8)! > 0);
	assert.deepEqual(points.ticks.map((tick) => tick.text), ['1', '10', '100', '1000', '10000']);
	assert.deepEqual(axis([1e-9, 1], { log: true, zero: true })[2], '10⁻¹⁰ 10⁻⁸ 10⁻⁶ 10⁻⁴ 10⁻² 10⁰');
	assert.deepEqual(axis([10, 100], { log: true, zero: true }), [1, 100, '1 10 100']);
	assert.equal(scaleOf([1, 100], { log: true }).place(0), null);
	assert.deepEqual(axis([-1], { log: true }), [1, 10, '1 10']);
	assert.deepEqual([tickText(2e7), tickText(1e-6), tickText(-1e9), tickText(1500)], ['2×10⁷', '10⁻⁶', '-1×10⁹', '1500']);
});

test('words cut to their room', () => {
	assert.deepEqual(fitted('B3LYP', 100, 12), ['B3LYP']);
	const cut = fitted('ωB97X-D3/def2-TZVPP 很长的名字', 60, 12, 2);
	assert.equal(cut.length, 2);
	assert.ok(cut[1]!.endsWith('…') && cut.every((line) => wordsWidth(line, 12) <= 62));
	assert.deepEqual(fitted('很长', 2, 12), ['很…']);
});

test('what a chart is not told is filled in; what cannot be is not', () => {
	assert.deepEqual([chart({}).x!.name, chart({}).calc, chart({}).kind], ['方法', 'count', 'column']);
	assert.equal(chart({}, [{ name: '能量', type: 'number' }]).x!.type, 'title');
	assert.equal(chart({ kind: 'donut', x: '方法', calc: 'average', y: '能量' }).calc, 'sum');
	assert.equal(chart({ x: '方法', calc: 'sum' }).calc, 'count');
	assert.equal(chart({ x: '方法', series: '方法' }).series, null);
	const scatter = chart({ kind: 'scatter', x: '方法', y: '能量' });
	assert.deepEqual([scatter.x!.name, scatter.y!.name], ['耗时', '能量']);
	const one = chart({ kind: 'scatter' }, [{ name: '能量', type: 'number' }]);
	assert.deepEqual([one.x!.name, one.y], ['能量', null]);
	assert.equal(chart({ x: '方法', series: '标签', calc: 'average', y: '能量' }).stacked, false);
	assert.equal(chart({ x: '方法', series: '标签' }).stacked, true);
});

test('a chart in the settings: written, read, renamed with its columns, checked against them; a view of another kind not a byte more', () => {
	const plain = '{\n  "columns": [\n    {\n      "name": "方法",\n      "type": "select",\n      "options": [\n        "DFT"\n      ]\n    }\n  ],\n  "view": "table"\n}';
	assert.equal(writeConfig(readConfig(plain)), plain);
	const settings: ChartSettings = { kind: 'line', x: '日期', by: 'week', calc: 'average', y: '能量', series: '方法', logY: true };
	const written = { columns: COLUMNS, views: [{ id: 'aaaaaa', name: '表', type: 'table' }, { id: 'bbbbbb', name: '图', type: 'chart', chart: settings }] };
	const config = readConfig(JSON.stringify(written));
	assert.deepEqual(JSON.parse(writeConfig(config)), written);
	assert.deepEqual(JSON.parse(writeConfig(readConfig(JSON.stringify(switchView(config, 1))))), written);
	assert.deepEqual(renamedInViews(config.views, '能量', 'E')[1]!.chart, { ...settings, y: 'E' });
	const one = { columns: COLUMNS, view: 'chart', chart: { ...settings, later: 1 } };
	assert.deepEqual(JSON.parse(writeConfig(readConfig(JSON.stringify(one)))), one);
	// The column gone, or of another kind: what was of it too.
	const read = (columns: Column[]) => readConfig(JSON.stringify({ ...one, chart: settings, columns })).chart;
	assert.deepEqual(read(COLUMNS.filter((column) => column.name !== '日期')), { kind: 'line', calc: 'average', y: '能量', series: '方法', logY: true });
	assert.deepEqual(read(COLUMNS.map((column) => (column.name === '日期' || column.name === '能量' ? { ...column, type: 'text' } : column))), { kind: 'line', x: '日期', calc: 'average', series: '方法', logY: true });
	assert.deepEqual(readConfig(JSON.stringify({ columns: COLUMNS, view: 'chart', chart: { kind: 'pie', x: '没有', by: 3, calc: 'range', grouped: 'yes' } })).chart, undefined);
	assert.deepEqual(newView(config, 'chart', '图 2').chart, { x: '方法' });
});

test('the foot of the table works out what it did', () => {
	const rows = [3, 1, 2.5, null, ''].map((能量) => row({ 能量 }));
	const energy = COLUMNS[4]!;
	assert.deepEqual((['sum', 'average', 'median', 'min', 'max', 'range'] as const).map((kind) => calculate(kind, rows, energy)), ['6.5', '2.166667', '2.5', '1', '3', '2']);
	assert.equal(calculate('sum', [], energy), '');
});

test('a thousand rows of fifty kinds are worked out at once', () => {
	const rows = Array.from({ length: 1000 }, (_, index) => row({ 备注: `类${index % 50}`, 方法: ['DFT', 'HF', 'MP2'][index % 3], 能量: -index / 7 }));
	const begun = performance.now();
	for (let time = 0; time < 10; time += 1) chartData(rows, chart({ x: '备注', series: '方法', calc: 'median', y: '能量' }));
	assert.ok(performance.now() - begun < 1000);
});

test('a view added by a RetainNote from before charts: the chart it left at the top is the first one’s again', () => {
	const columns = [{ name: '方法', type: 'select', options: ['HF'] }];
	const config = readConfig(JSON.stringify({ columns, views: [{ id: 'aaaaaa', type: 'table' }, { id: 'bbbbbb', name: '二', type: 'table' }], chart: { x: '方法', hideEmpty: true } }));
	assert.deepEqual(config.views.map((view) => view.chart), [{ x: '方法', hideEmpty: true }, undefined]);
	assert.deepEqual(Object.keys(JSON.parse(writeConfig(config))), ['columns', 'views']);
});
