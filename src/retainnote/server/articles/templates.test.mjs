import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ArticleTemplates, fillTemplate, parseTemplate } from './templates.mjs';

async function fixture(t) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-templates-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	return { folder, templates: new ArticleTemplates(join(folder, 'templates')) };
}

const at = new Date(2026, 9, 29, 9, 5);

test('a template’s own lines and its body; what is filled in', () => {
	const parsed = parseTemplate("---\nname: 计算记录\ntitle: '{{date}} 计算记录'\n---\n\n## 体系\n");
	assert.deepEqual(parsed, { name: '计算记录', description: '', title: '{{date}} 计算记录', tags: [], body: '\n## 体系\n' });
	assert.deepEqual(parseTemplate("---\ntags: [组会, '周报']\n---\n").tags, ['组会', '周报']);
	assert.deepEqual(parseTemplate('---\ntags: 文献，阅读\n---\n').tags, ['文献', '阅读']);
	assert.equal(fillTemplate('{{date}} {{time}} {{weekday}} {{year}}/{{month}}/{{day}} 《{{title}}》 {{other}}', { now: at, title: '甲' }), '2026-10-29 09:05 星期四 2026/10/29 《甲》 {{other}}');
	assert.equal(parseTemplate('只有正文').body, '只有正文');
});

const mine = async (templates) => (await templates.list()).filter((each) => !each.builtin);

test('templates listed by name; one rendered for a page made now; none there, an empty list', async (t) => {
	const { folder, templates } = await fixture(t);
	assert.deepEqual(await mine(templates), []);
	await mkdir(join(folder, 'templates'));
	await writeFile(join(folder, 'templates', 'journal.md'), "---\nname: 日志\ntitle: '{{date}}'\n---\n\n# {{title}}\n\n今天：\n");
	await writeFile(join(folder, 'templates', 'calc.md'), '---\nname: 计算记录\ndescription: 体系、方法\n---\n\n## 体系\n');
	await writeFile(join(folder, 'templates', 'Not An Id.md'), 'x');
	assert.deepEqual((await mine(templates)).map((each) => each.id), ['calc', 'journal']);
	assert.deepEqual(await templates.render('journal', { now: at }), { id: 'journal', name: '日志', title: '2026-10-29', tags: [], body: '\n# 2026-10-29\n\n今天：\n' });
	assert.equal((await templates.render('journal', { now: at, title: '自己起的' })).title, '自己起的');
	await assert.rejects(templates.render('none'), /没有模板/u);
	await assert.rejects(templates.render('../x'), /无效/u);
});

test('lists only regular user templates and never follows symbolic links', async (t) => {
	const { folder, templates } = await fixture(t);
	await mkdir(join(folder, 'templates'));
	await writeFile(join(folder, 'templates', 'good.md'), '正文');
	await writeFile(join(folder, 'outside.md'), '外部');
	await symlink(join(folder, 'outside.md'), join(folder, 'templates', 'linked.md'));
	await symlink(join(folder, 'outside.md'), join(folder, 'templates', 'loop.md'));
	assert.deepEqual((await templates.list()).filter(({ builtin }) => !builtin).map(({ id }) => id), ['good']);
	await assert.rejects(templates.render('linked'), /没有模板/u);
	await assert.rejects(templates.render('loop'), /没有模板/u);
});

test('a page kept as a template: a new file each time, its pictures left out', async (t) => {
	const { folder, templates } = await fixture(t);
	assert.deepEqual(await templates.save('我的模板', '## 方法\n\n![图](./img/a.png)\n\n结果。\n'), { id: 'template', name: '我的模板' });
	assert.equal(await readFile(join(folder, 'templates', 'template.md'), 'utf8'), '---\nname: 我的模板\n---\n\n## 方法\n\n结果。\n');
	assert.equal((await templates.save('又一个', 'x')).id, 'template-1');
	await assert.rejects(templates.save('', 'x'));
});

test('the RetainNote’s own templates: after the author’s, filled in as theirs, copied into templates/ to be changed', async (t) => {
	const { folder, templates } = await fixture(t);
	const listed = await templates.list();
	assert.deepEqual(
		listed.map((each) => [each.id, each.name]),
		[
			['builtin:experiment', '实验/计算记录'],
			['builtin:literature', '文献笔记'],
			['builtin:group-meeting', '组会记录'],
			['builtin:weekly', '周报'],
			['builtin:reading', '读书笔记'],
			['builtin:project', '项目计划'],
		],
	);
	assert.ok(listed.every((each) => each.builtin && each.description));
	const meeting = await templates.render('builtin:group-meeting', { now: at });
	assert.equal(meeting.title, '2026-10-29 组会');
	assert.deepEqual(meeting.tags, ['组会']);
	assert.match(meeting.body, /2026-10-29 星期四/u);
	assert.match(meeting.body, /- \[ \] /u);
	assert.equal((await templates.render('builtin:experiment', { now: at })).title, '2026-10-29 计算记录');
	assert.equal((await templates.render('builtin:literature', { now: at, title: '某篇文章' })).title, '某篇文章');
	await assert.rejects(templates.render('builtin:none'), /没有模板/u);
	await assert.rejects(templates.render('builtin:../templates'), /没有模板/u);

	assert.deepEqual(await templates.copy('builtin:weekly'), { id: 'weekly', name: '周报' });
	const copied = await readFile(join(folder, 'templates', 'weekly.md'), 'utf8');
	assert.match(copied, /^---\nname: 周报\n/u);
	assert.match(copied, /\{\{date\}\}/u, 'as it is, not filled in');
	assert.equal((await templates.copy('builtin:weekly')).id, 'weekly-1');
	assert.deepEqual((await mine(templates)).map((each) => each.id), ['weekly', 'weekly-1']);
	await assert.rejects(templates.copy('weekly'), /只能复制内置模板/u);
});
