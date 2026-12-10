import assert from 'node:assert/strict';
import test from 'node:test';

import {
	autoThemeForDate, clamp01, createSnowEngine, frostGrowForLength, makeRng, resolveSeasonalTheme, seasonalInWindow, usageFraction,
} from '../src/retainnote/ai/panel/seasonal/seasonal-engines.ts';

// The seasonal layers' numbers (docs/plans/ai-input-seasonal.md): the winter window, the frost
// formula (empty input full, 24 characters nearly gone), the snow ridge's height and flake count
// against the context fraction, and a sharp context drop collapsing it with a puff.

test('the winter window is December whole and New Year\'s Day', () => {
	assert.equal(seasonalInWindow(new Date(2026, 11, 1)), true);
	assert.equal(seasonalInWindow(new Date(2026, 11, 31)), true);
	assert.equal(seasonalInWindow(new Date(2027, 0, 1)), true);
	assert.equal(seasonalInWindow(new Date(2027, 0, 2)), false);
	assert.equal(seasonalInWindow(new Date(2026, 10, 30)), false);
	assert.equal(seasonalInWindow(new Date(2026, 5, 15)), false);
});

test('auto follows the date: winter solstice days wear winter, Christmas christmas, December the plain snow', () => {
	assert.equal(autoThemeForDate(new Date(2026, 11, 21)), 'winter');
	assert.equal(autoThemeForDate(new Date(2026, 11, 23)), 'winter');
	assert.equal(autoThemeForDate(new Date(2026, 11, 25)), 'christmas');
	assert.equal(autoThemeForDate(new Date(2026, 11, 10)), 'snow');
	assert.equal(autoThemeForDate(new Date(2026, 11, 31)), 'snow');
	assert.equal(autoThemeForDate(new Date(2027, 0, 1)), 'snow');
	assert.equal(autoThemeForDate(new Date(2026, 11, 24)), 'snow');
});

test('a chosen costume stays all year; auto is nothing outside the window (yet)', () => {
	assert.equal(resolveSeasonalTheme('christmas', new Date(2026, 5, 15)), 'christmas');
	assert.equal(resolveSeasonalTheme('snow', new Date(2026, 5, 15)), 'snow');
	assert.equal(resolveSeasonalTheme('winter', new Date(2027, 3, 5)), 'winter');
	assert.equal(resolveSeasonalTheme('auto', new Date(2026, 5, 15)), null);
	assert.equal(resolveSeasonalTheme('auto', new Date(2026, 11, 22)), 'winter');
});

test('frost is full on an empty input and nearly gone by 24 characters', () => {
	assert.equal(frostGrowForLength(0), 1);
	assert.ok(Math.abs(frostGrowForLength(12) - 0.53) < 1e-9);
	assert.ok(Math.abs(frostGrowForLength(24) - 0.06) < 1e-9);
	assert.ok(Math.abs(frostGrowForLength(100) - 0.06) < 1e-9);
	assert.equal(frostGrowForLength(-3), 1);
});

test('the ridge grows and the flakes multiply with the context fraction', () => {
	const engine = createSnowEngine();
	engine.setContextFraction(0, { snap: true });
	assert.equal(engine.targetHeightPx(), 3.2);
	assert.equal(engine.activeFlakeCount(), 20);
	engine.setContextFraction(0.5, {});
	assert.ok(Math.abs(engine.targetHeightPx() - (3.2 + 8.8 * Math.pow(0.5, 1.8))) < 1e-9);
	assert.equal(engine.activeFlakeCount(), Math.round(20 + 24 * Math.pow(0.5, 1.5)));
	engine.setContextFraction(1, {});
	assert.equal(engine.targetHeightPx(), 12);
	assert.equal(engine.activeFlakeCount(), 44);
	engine.setContextFraction(1.7, {});
	assert.equal(engine.targetHeightPx(), 12);
});

test('a sharp context drop (a compaction) collapses the ridge with puffs', () => {
	const engine = createSnowEngine();
	engine.resize(400, 124, { x: 11, y: 96, w: 300 });
	engine.setContextFraction(0.8, { snap: true });
	assert.equal(engine.hasActivePuffs(), false);
	engine.setContextFraction(0.6, {}); // a drop of 0.2, past the 0.15 line
	assert.equal(engine.hasActivePuffs(), true);
	engine.clearPuffs();
	assert.equal(engine.hasActivePuffs(), false);
	engine.setContextFraction(0.62, {}); // a small rise: no puff
	assert.equal(engine.hasActivePuffs(), false);
});

test('the seeded RNG is the same every run', () => {
	const one = makeRng(5);
	const two = makeRng(5);
	const draws = Array.from({ length: 8 }, () => one());
	assert.deepEqual(draws, Array.from({ length: 8 }, () => two()));
	assert.ok(draws.every((value) => value >= 0 && value < 1));
});

test('usageFraction is the used share, 0 when the conversation does not say', () => {
	assert.equal(usageFraction({ used: 50, size: 200 }), 0.25);
	assert.equal(usageFraction({ used: 300, size: 200 }), 1);
	assert.equal(usageFraction({ used: 10, size: 0 }), 0);
	assert.equal(usageFraction(null), 0);
	assert.equal(usageFraction(undefined), 0);
	assert.equal(clamp01(2), 1);
});
