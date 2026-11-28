import { section } from '@blog/compute/browser/job-view.ts';
import { broaden, spectrumChart, spectrumNumber } from '@blog/compute/browser/spectrum.ts';
import type { ExcitedState } from '@blog/compute/parsers/qc/qc.mjs';
import { t } from '@blog/i18n/index.mjs';
import { element } from '@blog/ui/dom.ts';

// hc in eV·nm. The broadening is always in energy, including on the wavelength axis.
const HC = 1239.841984;

export function excitedSpectrum(states: readonly ExcitedState[]): HTMLElement {
	const lines = states.filter((state) => state.energy > 0 && state.strength > 0).map((state) => ({
		index: state.state,
		center: state.energy,
		intensity: state.strength,
		label: `${state.energy.toFixed(3)} eV · ${(HC / state.energy).toFixed(1)} nm · f = ${state.strength.toFixed(4)}`,
	}));
	const title = t('紫外–可见光谱');
	if (!lines.length) return section(title, element('p', 'job-section-note', t('没有振子强度大于零的跃迁')));

	const chart = element('div', 'job-spectrum');
	const controls = element('div', 'job-spectrum-controls');
	const axis = element('label', 'job-spectrum-field', t('横轴'));
	const unit = element('select');
	for (const value of ['nm', 'eV']) unit.append(new Option(value, value));
	axis.append(unit);
	const width = spectrumNumber(t('半峰宽（eV）'), { value: 0.15, min: 0.01, max: 1, step: 0.01 });
	const field = width.querySelector('input')!;
	controls.append(axis, width);
	let halfWidth = 0.15;

	const render = () => {
		if (field.validity.valid) halfWidth = field.valueAsNumber;
		else field.value = String(halfWidth);
		const margin = 4 * halfWidth;
		const minimum = lines.reduce((min, line) => Math.min(min, line.center), Infinity);
		const maximum = lines.reduce((max, line) => Math.max(max, line.center), 0);
		const low = Math.max(minimum * 0.5, minimum - margin);
		const high = maximum + margin;
		const wavelength = unit.value === 'nm';
		chart.replaceChildren(spectrumChart({
			label: t('紫外–可见光谱（{unit}）', { unit: unit.value }),
			unit: unit.value,
			yLabel: 'f',
			from: wavelength ? HC / high : low,
			to: wavelength ? HC / low : high,
			sticks: wavelength ? lines.map((line) => ({ ...line, center: HC / line.center })) : lines,
			intensity: (at) => broaden(lines, wavelength ? HC / at : at, halfWidth, 'gaussian'),
		}));
	};
	controls.addEventListener('change', render);
	render();
	return section(title, controls, chart);
}
