import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildMermaidConfig, createMermaidRenderer, mermaidCacheKey, mermaidThemeKey, mermaidVariables, MermaidPictureCache, mixColor, parseColor, type MermaidPicture } from '../src/retainnote/ai/drawings/mermaid-render.ts';
import { colorLuminance, isLength, styleProp, viewBoxSize } from '../src/retainnote/ai/drawings/svg-picture.ts';

/** An answer's SVGs and Mermaid diagrams drawn as pictures (ai/drawings/): what of it is not the browser's. */

const picture = (name: string, size = 10): MermaidPicture => ({ url: name.padEnd(size, '.'), width: 100, xml: '' });
const LIGHT = { ground: '#ffffff', raised: '#ffffff', ink: '55, 53, 47', quiet: '120, 119, 116', dark: false };
const DARK = { ground: '#191919', raised: '#252525', ink: '212, 212, 212', quiet: '155, 155, 155', dark: true };

describe('colours', () => {
	test('parseColor reads hex, rgb(), rgba() and design.css’s bare triplets', () => {
		assert.deepEqual(parseColor('#fff'), [255, 255, 255, 1]);
		assert.deepEqual(parseColor('#2f2e2b'), [47, 46, 43, 1]);
		assert.deepEqual(parseColor('rgba(55, 53, 47, 0.16)'), [55, 53, 47, 0.16]);
		assert.deepEqual(parseColor(' 55, 53, 47 '), [55, 53, 47, 1]);
		assert.equal(parseColor('color-mix(in srgb, red, blue)'), null);
		assert.equal(parseColor('var(--x)'), null);
	});

	test('mixColor lays a colour over its ground', () => {
		assert.equal(mixColor('rgba(0, 0, 0, 0.5)', '#ffffff'), '#808080');
		assert.equal(mixColor('0, 0, 0', '#ffffff', 0.25), '#bfbfbf');
		assert.equal(mixColor('nonsense', '#fff'), null);
	});

	test('mermaid’s variables are all plain colours (khroma reads no var() or triplets), dark ink in light, light in dark', () => {
		for (const tokens of [LIGHT, DARK]) {
			const variables = mermaidVariables(tokens);
			for (const [name, value] of Object.entries(variables)) {
				if (['fontFamily', 'fontSize', 'darkMode', 'dropShadow'].includes(name)) continue;
				assert.match(value, /^#[0-9a-f]{6}$/u, name);
			}
		}
		assert.ok(colorLuminance(mermaidVariables(LIGHT).textColor!)! < 0.3);
		assert.ok(colorLuminance(mermaidVariables(DARK).textColor!)! > 0.7);
		assert.equal(mermaidVariables(DARK).background, '#191919');
		assert.equal(mermaidVariables(DARK).darkMode, 'true');
	});

	test('another theme is another key; the configuration is strict', () => {
		assert.notEqual(mermaidThemeKey(mermaidVariables(LIGHT)), mermaidThemeKey(mermaidVariables(DARK)));
		assert.equal(mermaidThemeKey(mermaidVariables(LIGHT)), mermaidThemeKey(mermaidVariables({ ...LIGHT })));
		const config = buildMermaidConfig(mermaidVariables(DARK));
		assert.equal(config.securityLevel, 'strict');
		assert.equal(config.startOnLoad, false);
		assert.equal(config.htmlLabels, false);
		assert.equal(config.darkMode, true);
		assert.equal((config.themeVariables as Record<string, string>).darkMode, undefined);
	});
});

describe('the pictures kept', () => {
	test('least lately used let go past the count or the bytes; one too large not kept', () => {
		const cache = new MermaidPictureCache(() => ({ maxEntries: 2, maxBytes: 100 }));
		cache.set('a', picture('a'));
		cache.set('b', picture('b'));
		cache.get('a');
		cache.set('c', picture('c'));
		assert.equal(cache.get('b'), undefined);
		assert.ok(cache.get('a') && cache.get('c'));
		assert.equal(cache.set('big', picture('big', 80)), false);
		// 20 + 20 + 80 bytes: past 100, the least lately used (a) let go.
		cache.set('d', picture('d', 40));
		assert.equal(cache.get('a'), undefined);
		assert.equal(cache.size, 2);
		assert.equal(cache.bytes, 100);
	});
});

describe('drawing', () => {
	/** A renderer whose drawing is told to go on by hand. */
	function setup() {
		const runs: (() => void)[] = [];
		const drawn: string[] = [];
		const renderer = createMermaidRenderer({
			renderSvg: async (_id, code) => {
				drawn.push(code);
				if (code === 'bad') throw new Error('Parse error on line 1');
				return { svg: code };
			},
			toPicture: (svg) => ({ url: `data:${svg}`, width: 10, xml: svg }),
			schedule: (run) => {
				runs.push(run);
				return () => runs.splice(runs.indexOf(run), 1);
			},
			cleanup: () => {},
		});
		const step = async () => {
			runs.shift()?.();
			await new Promise((done) => setTimeout(done, 0));
		};
		return { renderer, runs, drawn, step };
	}
	const request = (code: string) => ({ code, themeKey: 'k', variables: { background: '#fff' } });

	test('the same diagram asked for twice is drawn once, then kept', async () => {
		const { renderer, drawn, step } = setup();
		const one = renderer.request(request('graph TD; A-->B'));
		const two = renderer.request(request('graph TD; A-->B'));
		await step();
		assert.deepEqual(await one.promise, await two.promise);
		assert.deepEqual(drawn, ['graph TD; A-->B']);
		assert.ok(renderer.getCached('graph TD; A-->B', 'k'));
		assert.equal(mermaidCacheKey('a', 'k'), 'k\0a');
	});

	test('one by one; one no longer wanted before it began is not drawn; an error is told, not kept', async () => {
		const { renderer, drawn, step } = setup();
		const bad = renderer.request(request('bad'));
		const gone = renderer.request(request('gone'));
		const kept = renderer.request(request('kept'));
		gone.cancel();
		assert.deepEqual(await gone.promise, { error: 'Cancelled' });
		await step();
		assert.deepEqual(await bad.promise, { error: 'Parse error on line 1' });
		await step();
		assert.equal((await kept.promise as MermaidPicture).url, 'data:kept');
		assert.deepEqual(drawn, ['bad', 'kept']);
		assert.equal(renderer.getCached('bad', 'k'), undefined);
		assert.equal(renderer.inFlightCount(), 0);
		assert.equal(renderer.queueLength(), 0);
	});
});

describe('svg pictures', () => {
	test('how light a colour is', () => {
		assert.equal(colorLuminance('black'), 0);
		assert.equal(colorLuminance('#fff'), 1);
		assert.ok(colorLuminance('rgb(30, 30, 30)')! < 0.34);
		assert.equal(colorLuminance('url(#g)'), null);
		assert.equal(colorLuminance('none'), null);
	});

	test('style, view box, lengths', () => {
		assert.equal(styleProp('fill: red; stroke:#000', 'stroke'), '#000');
		assert.equal(styleProp(null, 'fill'), null);
		assert.deepEqual(viewBoxSize('0 0 120 80'), { width: 120, height: 80 });
		assert.deepEqual(viewBoxSize(null), { width: 0, height: 0 });
		assert.equal(isLength('120'), true);
		assert.equal(isLength('12px'), true);
		assert.equal(isLength('100%'), false);
		assert.equal(isLength('0'), false);
	});
});
