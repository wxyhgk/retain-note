import { useEffect, useState, type ReactNode } from 'react';
import { ChartBars, ChartColumnBig, ChartDonut, ChartLine, ChartScatter } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Switch } from '@retainnote/ui/switch';
import { calcName, CHART_CALCS, CHART_KINDS, CHART_UNITS, chartOf, fitsBy, seriesColumns, TITLE, type ChartCalc, type ChartKind, type ChartSettings, type ChartUnit, type DatabaseConfig } from '@blog/database/config.ts';
import { Choose } from './database-parts';

const KIND_ICONS = { column: ChartColumnBig, bar: ChartBars, line: ChartLine, donut: ChartDonut, scatter: ChartScatter };
export const chartKindName = (kind: ChartKind) => ({ column: t('竖柱'), bar: t('横条'), line: t('折线'), donut: t('环形'), scatter: t('散点') })[kind];

/** 视图设置 › 图表: what a chart shows and how, each choice in force as it is made. */
export function ChartChoices({ config, change }: { config: DatabaseConfig; change(next: DatabaseConfig): void }) {
	const chart = chartOf(config);
	const { kind, x, y } = chart;
	const numbers = config.columns.filter((column) => column.type === 'number');
	/** Some settings changed (undefined: as a new chart has it). */
	const set = (next: ChartSettings) => change({ ...config, chart: Object.fromEntries(Object.entries({ ...config.chart, ...next }).filter(([, value]) => value !== undefined && value !== false)) });
	const scatter = kind === 'scatter';
	const ring = kind === 'donut';
	/** Its groups are not along the foot of it. */
	const turned = ring || kind === 'bar';
	const splits = seriesColumns(config.columns, kind).filter((column) => column.name !== x?.name);
	const calcs = ring ? (['count', 'sum'] as ChartCalc[]) : CHART_CALCS;
	const measured = numbers.length ? calcs : (['count'] as ChartCalc[]);
	return (
		<div data-chart-settings>
			<div className="db-layouts" role="radiogroup" aria-label={t('图形')}>
				{CHART_KINDS.map((each) => {
					const Icon = KIND_ICONS[each];
					return (
						<button key={each} type="button" role="radio" aria-checked={kind === each} className="db-layout" data-chart-kind={each} onClick={() => set({ kind: each === 'column' ? undefined : each })}>
							<Icon aria-hidden />
							{chartKindName(each)}
						</button>
					);
				})}
			</div>
			{scatter && numbers.length < 2 && <div className="db-menu-caption">{t('散点要两个数字属性')}</div>}
			<Line name={turned ? t('按什么分') : t('横轴')}>
				<Choose
					value={x?.name ?? ''}
					data-chart-x
					// (How the one before was put together is not this one's.)
					onChange={(event) => set({ x: event.target.value, by: undefined, ...(scatter && event.target.value === y?.name && x ? { y: x.name } : {}) })}
				>
					{scatter ? (
						<Names names={numbers.map((column) => column.name)} none={x ? undefined : t('无')} />
					) : (
						<Names names={[TITLE, ...config.columns.map((column) => column.name)]} />
					)}
				</Choose>
			</Line>
			{!scatter && x?.type === 'date' && (
				<Line name={t('按')}>
					<Choose value={chart.by as ChartUnit} data-chart-by onChange={(event) => set({ by: event.target.value as ChartUnit })}>
						{CHART_UNITS.map((unit) => (
							<option key={unit} value={unit}>
								{{ day: t('天'), week: t('周（周一起）'), month: t('月'), year: t('年') }[unit]}
							</option>
						))}
					</Choose>
				</Line>
			)}
			{!scatter && x?.type === 'number' && (
				<>
					<Line name={t('按')}>
						<Choose value={chart.by === 'value' ? 'value' : 'steps'} data-chart-by onChange={(event) => set({ by: event.target.value === 'value' ? 'value' : undefined })}>
							<option value="steps">{t('分段')}</option>
							<option value="value">{t('每个值')}</option>
						</Choose>
					</Line>
					{chart.by !== 'value' && (
						<Line name={t('每段宽')}>
							<Width value={typeof chart.by === 'number' ? chart.by : null} set={(by) => set({ by: by ?? undefined })} />
						</Line>
					)}
				</>
			)}
			{scatter ? (
				<Line name={t('纵轴')}>
					<Choose value={y?.name ?? ''} data-chart-y onChange={(event) => set({ y: event.target.value, ...(event.target.value === x?.name && y ? { x: y.name } : {}) })}>
						<Names names={numbers.map((column) => column.name)} none={y ? undefined : t('无')} />
					</Choose>
				</Line>
			) : (
				<>
					<Line name={ring ? t('大小') : turned ? t('长短') : t('纵轴')}>
						<Choose
							value={chart.calc}
							data-chart-calc
							onChange={(event) => {
								const calc = event.target.value as ChartCalc;
								set(calc === 'count' ? { calc: undefined, y: undefined } : { calc, y: y?.name ?? numbers[0]?.name });
							}}
						>
							{measured.map((calc) => (
								<option key={calc} value={calc}>
									{calc === 'count' ? t('行数') : calcName(calc)}
								</option>
							))}
						</Choose>
					</Line>
					{y && (
						<Line name={t('哪个数字')}>
							<Choose value={y.name} data-chart-y onChange={(event) => set({ y: event.target.value })}>
								<Names names={numbers.map((column) => column.name)} />
							</Choose>
						</Line>
					)}
					{!numbers.length && <div className="db-menu-caption">{t('加一个数字属性，就能画它的求和、平均……')}</div>}
				</>
			)}
			{!ring && (
				<Line name={t('分成系列')}>
					<Choose value={chart.series?.name ?? ''} data-chart-series onChange={(event) => set({ series: event.target.value || undefined })}>
						<option value="">{splits.length ? t('不分') : t('不分（要有单选、勾选或文本属性）')}</option>
						<Names names={splits.map((column) => column.name)} />
					</Choose>
				</Line>
			)}
			{chart.series && (kind === 'column' || kind === 'bar') && (chart.calc === 'count' || chart.calc === 'sum') && !chart.logY && (
				<Toggle name={t('堆叠')} on={chart.stacked} set={(on) => set({ grouped: !on })} mark="stacked" />
			)}
			{(!scatter || chart.series) && <Toggle name={t('显示「未填」')} on={!chart.hideEmpty} set={(on) => set({ hideEmpty: !on })} mark="empty" />}
			{scatter && <Toggle name={t('横轴用对数')} on={chart.logX} set={(logX) => set({ logX })} mark="log-x" />}
			{!ring && <Toggle name={turned ? t('用对数') : t('纵轴用对数')} on={chart.logY} set={(logY) => set({ logY })} mark="log-y" />}
		</div>
	);
}

const Names = ({ names, none }: { names: string[]; none?: string }) => (
	<>
		{none !== undefined && <option value="">{none}</option>}
		{names.map((name) => (
			<option key={name} value={name}>
				{name}
			</option>
		))}
	</>
);

const Line = ({ name, children }: { name: string; children: ReactNode }) => (
	<label className="db-chart-setting">
		<span>{name}</span>
		{children}
	</label>
);

const Toggle = ({ name, on, set, mark }: { name: string; on: boolean; set(on: boolean): void; mark: string }) => (
	<label className="db-menu-row db-switch-row">
		<span className="db-menu-label">{name}</span>
		<Switch size="sm" checked={on} data-chart-toggle={mark} onCheckedChange={set} />
	</label>
);

/** How wide the steps of numbers are, typed (none: as wide as reads well); kept as it is left, or on Enter. */
function Width({ value, set }: { value: number | null; set(next: number | null): void }) {
	const [typed, setTyped] = useState(value === null ? '' : String(value));
	useEffect(() => setTyped(value === null ? '' : String(value)), [value]);
	const keep = () => {
		const next = typed.trim() ? Number(typed) : null;
		if (next !== null && !fitsBy('number', next)) return setTyped(value === null ? '' : String(value));
		if (next !== value) set(next);
	};
	return <input className="db-chart-width" inputMode="decimal" value={typed} placeholder={t('自动')} data-chart-step onChange={(event) => setTyped(event.target.value)} onBlur={keep} onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && keep()} />;
}
