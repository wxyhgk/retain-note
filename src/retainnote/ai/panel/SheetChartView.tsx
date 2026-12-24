import { memo } from 'react';
import { t } from '@blog/i18n/index.mjs';
import type { SheetChart } from '@blog/office/sheet-data.ts';
import { startOf, type Axis } from '@blog/office/sheet-layout.ts';

// Kettu src/renderer/src/features/files/sheet-viewer.tsx places a chart in
// the sheet. Use our grid's rounded, zoomed axes, including zero-size rows.
const colors = ['#3475c9', '#d57c2c', '#30967d', '#905fc0', '#ce5367', '#58a3ba', '#b78e27', '#657493'];
const color = (i: number) => colors[i % colors.length];
const short = (text: string, max: number) => text.length <= max ? text : text.slice(0, max - 1) + '…';
const numeric = (value: number) => String(Number(value.toPrecision(4)));

function Pie({ chart }: { chart: SheetChart }) {
	const values = chart.series[0]!.values;
	const sum = values.reduce((total, value) => total + value, 0);
	let start = -Math.PI / 2;
	return <>
		{values.map((value, i) => {
			const angle = 2 * Math.PI * value / sum;
			const end = start + angle;
			const point = (a: number) => `${142 + 94 * Math.cos(a)} ${149 + 94 * Math.sin(a)}`;
			const path = `M142 149 L${point(start)} A94 94 0 ${angle > Math.PI ? 1 : 0} 1 ${point(end)} Z`;
			start = end;
			const title = <title>{chart.labels[i]} · {value} ({(100 * value / sum).toFixed(1)}%)</title>;
			if (!value) return null;
			return value === sum ? <circle key={i} cx={142} cy={149} r={94} fill={color(i)}>{title}</circle>
				: <path key={i} d={path} fill={color(i)}>{title}</path>;
		})}
		{chart.labels.slice(0, 9).map((label, i) => (
			<g key={i} transform={`translate(278 ${64 + 22 * i})`}>
				<rect y={-10} width={11} height={11} fill={color(i)} />
				<text x={19}>{short(label, 8)}<title>{label}</title></text>
				<text x={182} textAnchor="end">{(100 * values[i]! / sum).toFixed(1)}%</text>
			</g>
		))}
		{values.length > 9 && <text x={278} y={262}>… +{values.length - 9}</text>}
	</>;
}

function Plot({ chart }: { chart: SheetChart }) {
	const all = chart.series.flatMap((item) => item.values);
	const min = Math.min(...all, 0);
	const max = Math.max(...all, 0);
	const y = (value: number) => 222 - (value - min) / (max - min || 1) * 160;
	const group = 386 / chart.labels.length;
	const x = (i: number) => 76 + (i + 0.5) * group;
	const width = group * 0.8 / chart.series.length;
	const every = Math.ceil(chart.labels.length / 6);
	return <>
		{[...new Set([min, max, 0])].map((value) => (
			<g key={value} transform={`translate(0 ${y(value)})`}>
				<line x1={76} x2={462} stroke="currentColor" opacity={value === 0 ? 0.45 : 0.15} />
				<text x={70} y={4} textAnchor="end">{numeric(value)}</text>
			</g>
		))}
		{chart.labels.map((label, i) => i % every === 0 && (
			<text key={i} x={x(i)} y={242} textAnchor="middle">{short(label, 5)}<title>{label}</title></text>
		))}
		{chart.series.map(({ name, values }, s) => (
			<g key={s}>
				{chart.kind === 'line' && <polyline fill="none" stroke={color(s)} strokeWidth={2.5}
					points={values.map((value, i) => `${x(i)},${y(value)}`).join(' ')} />}
				{values.map((value, i) => {
					const title = <title>{[name, chart.labels[i], value].filter((item) => item !== '').join(' · ')}</title>;
					return chart.kind === 'line'
						? <circle key={i} cx={x(i)} cy={y(value)} r={Math.min(3, Math.max(1, group / 4))} fill={color(s)}>{title}</circle>
						: <rect key={i} x={x(i) - group * 0.4 + s * width} y={Math.min(y(value), y(0))}
							width={width} height={Math.abs(y(0) - y(value))} fill={color(s)}>{title}</rect>;
				})}
				<g transform={`translate(${26 + (s % 4) * 115} ${262 + Math.floor(s / 4) * 18})`}>
					<rect y={-10} width={11} height={11} fill={color(s)} />
					<text x={16}>{name ? short(name, 7) : t('系列 {n}', { n: s + 1 })}<title>{name}</title></text>
				</g>
			</g>
		))}
	</>;
}

type Props = { chart: SheetChart; layout: { rows: Axis; cols: Axis; headWidth: number; headHeight: number }; zoom: number };

export const SheetChartView = memo(function SheetChartView({ chart, layout: { rows, cols, headWidth, headHeight }, zoom }: Props) {
	const { from, to } = chart;
	const x = startOf(cols, from.col) + from.x * zoom;
	const y = startOf(rows, from.row) + from.y * zoom;
	const width = to ? startOf(cols, to.col) + to.x * zoom - x : chart.width * zoom;
	const height = to ? startOf(rows, to.row) + to.y * zoom - y : chart.height * zoom;
	if (width <= 0 || height <= 0) return null;
	const title = chart.title || (chart.kind === 'column' ? t('柱形图') : chart.kind === 'pie' ? t('饼图') : t('折线图'));
	return (
		<svg className="ai-book-chart" role="img" aria-label={title} data-kind={chart.kind}
			style={{ left: headWidth + x, top: headHeight + y, width, height }}
			viewBox="0 0 480 296" fill="currentColor" fontSize={13}>
			<text x={240} y={30} textAnchor="middle" fontWeight={600} fontSize={18}>{short(title, 24)}<title>{title}</title></text>
			{chart.kind === 'pie' ? <Pie chart={chart} /> : <Plot chart={chart} />}
		</svg>
	);
});
