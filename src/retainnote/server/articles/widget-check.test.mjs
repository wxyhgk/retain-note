import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { checkWidgets, widgetsIn } from './widget-check.mjs';

test('an article’s widgets, wherever they are, with their lines and options', () => {
	const source = '---\ntitle: x\n---\n\n```widget title="甲" height=300\n<p>甲</p>\n```\n\n- 列表里\n\n  ```widget\n  @file ./assets/b.html\n  ```\n';
	assert.deepEqual(widgetsIn(source).map(({ line, title, height, source: text }) => [line, title, height, text.trim()]), [
		[5, '甲', 300, '<p>甲</p>'],
		[11, '', 240, '@file ./assets/b.html'],
	]);
});

test('widgets run in a headless browser: what went wrong and on which line, what they drew, a picture of each', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'widget-check-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	await mkdir(join(folder, 'assets'));
	await writeFile(join(folder, 'assets', 'data.txt'), '-76.41\n');
	await writeFile(join(folder, 'assets', 'plot.html'), [
		'<p id="out">…</p>',
		'<canvas id="c" width="200" height="100"></canvas>',
		'<script>',
		'note.file("assets/data.txt").then((text) => { out.textContent = "能量 " + text.trim(); });',
		'const g = c.getContext("2d"); g.fillRect(10, 10, 50, 50);',
		'</script>',
	].join('\n'));
	const source = [
		'```widget title="好的"',
		'@file ./assets/plot.html',
		'```',
		'',
		'```widget title="坏的"',
		'<canvas id="c" width="200" height="100"></canvas>',
		'<script>',
		'const T = 10;',
		'T(1);',
		'</script>',
		'```',
		'',
		'```widget',
		'@file ./assets/none.html',
		'```',
		'',
		'```widget',
		'<script src="http://127.0.0.1:9/plotly.js"></script>',
		'```',
	].join('\n');
	let checked;
	try {
		checked = await checkWidgets(folder, source, { settle: 300 });
	} catch (error) {
		if (/找不到能用的浏览器|要用 Playwright/u.test(error.message)) return t.skip(error.message);
		throw error;
	}
	const [good, bad, missing, unloaded] = checked.widgets;
	assert.deepEqual(good.errors, []);
	assert.equal(good.shows.text, '能量 -76.41');
	assert.deepEqual([good.shows.canvases, good.shows.blankCanvases], [1, 0]);
	assert.ok(good.height > 100);
	assert.ok(existsSync(good.picture));
	// The line as the widget's own source counts it (its fence's first line is 1).
	assert.equal(bad.errors.length, 1);
	assert.match(bad.errors[0].message, /T is not a function/u);
	assert.equal(bad.errors[0].line, 4);
	assert.equal(bad.shows.blankCanvases, 1);
	assert.match(missing.errors[0].message, /找不到 \.\/assets\/none\.html/u);
	// A script from the web not loaded: said which.
	assert.match(unloaded.errors[0].message, /^没加载到 http:\/\/127\.0\.0\.1:9\/plotly\.js$/u);
	// One of them only.
	const one = await checkWidgets(folder, source, { only: 2, settle: 100 });
	assert.deepEqual(one.widgets.map((widget) => widget.widget), [2]);
});

test('a widget is run in a frame as large as its fence says: 100vh in it is its fixed height, as in the article', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'widget-check-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const says = '<div id="app" style="height:100vh"></div><script>app.textContent = innerWidth + "x" + innerHeight;</script>';
	const source = [
		`\`\`\`widget fixed-height=680\n${says}\n\`\`\``,
		'```widget fixed-height=200 width=50%\n<div style="height:500px"><b id="b"></b></div><script>b.textContent = innerWidth + "x" + innerHeight;</script>\n```',
		'```widget height=300\n<p id="p"></p><script>p.textContent = innerHeight;</script>\n```',
	].join('\n\n');
	let checked;
	try {
		checked = await checkWidgets(folder, source, { settle: 300 });
	} catch (error) {
		if (/找不到能用的浏览器|要用 Playwright/u.test(error.message)) return t.skip(error.message);
		throw error;
	}
	const [full, small, open] = checked.widgets;
	assert.deepEqual([full.shows.text, full.height, full.fixedHeight, full.scrolls], ['720x680', 680, 680, undefined]);
	assert.deepEqual([small.shows.text, small.height, small.fixedHeight], ['360x200', 200, 200]);
	assert.ok(small.scrolls >= 290, String(small.scrolls));
	// Not fixed: begun as tall as `height=` says, then as tall as what it holds.
	assert.equal(open.shows.text, '300');
	assert.ok(open.height < 100);
	assert.equal(open.fixedHeight, undefined);
});

test('steps done in a widget as the author would: clicked, ticked, a slider set, a key; what each shows, its picture, what went wrong', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'widget-steps-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const source = [
		'```widget title="五步"',
		'<p id="out">第 1 步</p>',
		'<button id="next">下一步</button>',
		'<label><input type="checkbox" id="guard"> 校验 Host</label>',
		'<input type="range" id="size" min="1" max="10" value="1">',
		'<script>',
		'let at = 1;',
		'const show = () => { out.textContent = `第 ${at} 步` + (guard.checked ? "，查 Host" : "") + `，大小 ${size.value}`; };',
		'next.addEventListener("click", () => { at = Math.min(5, at + 1); show(); });',
		'guard.addEventListener("change", show);',
		'size.addEventListener("input", show);',
		'addEventListener("keydown", (event) => { if (event.key === "ArrowRight") next.click(); });',
		'out.addEventListener("click", () => { undefinedThing(); });',
		'</script>',
		'```',
		'',
		'```widget',
		'<p>另一个</p>',
		'```',
	].join('\n');
	const steps = [{ click: 'text=下一步' }, { click: '#next' }, { click: '#next' }, { check: '#guard' }, { set: '#size', value: 7 }, { press: 'ArrowRight', on: '#next' }, { wait: 50 }, { click: '#out' }, { click: '#nowhere' }, { click: '#next' }];
	let checked;
	try {
		checked = await checkWidgets(folder, source, { only: 1, steps, settle: 200, stepSettle: 50 });
	} catch (error) {
		if (/找不到能用的浏览器|要用 Playwright/u.test(error.message)) return t.skip(error.message);
		throw error;
	}
	const [widget] = checked.widgets;
	assert.equal(widget.shows.text.startsWith('第 1 步'), true);
	const done = widget.steps;
	assert.deepEqual(done.map((step) => step.did), ['click text=下一步', 'click #next', 'click #next', 'check #guard', 'set #size = 7', 'press ArrowRight on #next', 'wait 50', 'click #out', 'click #nowhere']);
	assert.match(done[2].shows.text, /^第 4 步/u);
	assert.match(done[3].shows.text, /^第 4 步，查 Host/u);
	assert.match(done[4].shows.text, /^第 4 步，查 Host，大小 7/u);
	assert.match(done[5].shows.text, /^第 5 步/u);
	for (const step of done.slice(0, 8)) assert.ok(existsSync(step.picture), step.did);
	// What went wrong in a step, said with it (and not again after).
	assert.equal(done[6].errors, undefined);
	assert.match(done[7].errors[0].message, /undefinedThing is not defined/u);
	// One that cannot be done: said why, and the rest not done.
	assert.match(done[8].failed, /^没做成/u);
	assert.equal(done[8].picture, undefined);
});

test('steps asked wrong: said which and why, nothing run', async () => {
	const source = '```widget\n<p>甲</p>\n```\n\n```widget\n<p>乙</p>\n```\n';
	const never = async () => assert.fail('no browser for steps asked wrong');
	await assert.rejects(checkWidgets('/nowhere', source, { steps: [{ click: 'p' }], launch: never }), /要说是第几个交互模块/u);
	await assert.rejects(checkWidgets('/nowhere', source, { only: 1, steps: [{ click: 'p', check: 'p' }], launch: never }), /第 1 步要有且只有/u);
	await assert.rejects(checkWidgets('/nowhere', source, { only: 1, steps: [{ set: '#x' }], launch: never }), /第 1 步：set 还要 value/u);
	await assert.rejects(checkWidgets('/nowhere', source, { only: 1, steps: [{ wait: 60_000 }], launch: never }), /wait 是 0 到 10000 毫秒/u);
	await assert.rejects(checkWidgets('/nowhere', source, { only: 1, steps: Array.from({ length: 31 }, () => ({ wait: 1 })), launch: never }), /一次最多 30 步/u);
	await assert.rejects(checkWidgets('/nowhere', source, { only: 1, steps: 'click', launch: never }), /steps 要是一个列表/u);
});
