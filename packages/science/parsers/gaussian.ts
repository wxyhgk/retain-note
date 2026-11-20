import { t } from '@blog/i18n/index.mjs';
import { ELEMENT_SYMBOLS } from '../chem/chem.mjs';


export class UnsupportedGaussianCoordinatesError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UnsupportedGaussianCoordinatesError';
	}
}

/** Convert the first Cartesian geometry in a Gaussian input file to XYZ. */
export function gaussianToXyz(source: string): string {
	const lines = source.split(/\r?\n/);
	const chargeMultiplicityIndex = lines.findIndex((line) => /^\s*[+-]?\d+\s+\d+\s*$/.test(line));
	if (chargeMultiplicityIndex < 0) {
		throw new UnsupportedGaussianCoordinatesError(t('GJF 中没有找到电荷与多重度行'));
	}

	const atoms: string[] = [];
	for (const line of lines.slice(chargeMultiplicityIndex + 1)) {
		if (!line.trim()) break;
		const parts = line.trim().replaceAll(',', ' ').split(/\s+/);
		const coordinateValues = parts.slice(1)
			.map((value) => value.replace(/[dD]/g, 'E'))
			.filter((value) => Number.isFinite(Number(value)));
		if (coordinateValues.length < 3) {
			throw new UnsupportedGaussianCoordinatesError(t('GJF 暂时只支持笛卡尔坐标，不支持 Z-matrix'));
		}

		const atomicNumber = Number.parseInt(parts[0], 10);
		const symbolMatch = parts[0].match(/^[A-Za-z]{1,2}/);
		const matchedSymbol = symbolMatch?.[0];
		const symbol = /^\d+$/.test(parts[0])
			? atomicNumber > 0 ? ELEMENT_SYMBOLS[atomicNumber] : undefined
			: matchedSymbol
				? `${matchedSymbol[0].toUpperCase()}${matchedSymbol.slice(1).toLowerCase()}`
				: undefined;
		if (!symbol) throw new UnsupportedGaussianCoordinatesError(t('无法识别 GJF 原子：{atom}', { atom: parts[0] }));

		const [x, y, z] = coordinateValues.slice(-3);
		atoms.push(`${symbol} ${x} ${y} ${z}`);
	}

	if (!atoms.length) throw new UnsupportedGaussianCoordinatesError(t('GJF 中没有找到笛卡尔坐标'));
	return `${atoms.length}\nGaussian input\n${atoms.join('\n')}`;
}
