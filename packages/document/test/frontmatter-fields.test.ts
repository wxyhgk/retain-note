import assert from 'node:assert/strict';
import test from 'node:test';

import { parseFrontmatter } from '@astrojs/markdown-remark';
import {
	setFrontmatterField,
	setFrontmatterProps,
	setFrontmatterTitle,
	updateRetainNoteFrontmatter,
} from '@blog/document/frontmatter.ts';

// Changing one property leaves every other as it was, however its key and value are written: read back with the YAML
// parser the notes are read with (js-yaml, by way of parseFrontmatter).

const read = (source: string): Record<string, unknown> => parseFrontmatter(source).frontmatter;
const page = (yaml: string): string => `---\n${yaml}---\n正文\n`;

function without(values: Record<string, unknown>, key: string): Record<string, unknown> {
	const rest = { ...values };
	delete rest[key];
	return rest;
}

/** `source` with `key` set to `value` (null: taken out): that key as said, the others and the body as they were. */
function changed(source: string, key: 'title' | 'parent' | 'order', value: string | number | null): string {
	const next = setFrontmatterField(source, key, value);
	const [before, after] = [read(source), read(next)];
	assert.deepEqual(without(after, key), without(before, key), `the others, ${key} = ${value}:\n${next}`);
	assert.deepEqual(after[key], value ?? undefined);
	assert.ok(next.endsWith('正文\n') || next.endsWith('正文\r\n'));
	return next;
}

/** Fields that are not the one changed: each is put after it, before it, and between it and another. */
const NEIGHBOURS: Record<string, string> = {
	'a Chinese key': '方法: B3LYP\n基组: def2-SVP\n',
	'a key with a dot': 'my.key: 1\n',
	'quoted keys': '"方 法: 一": x\n\'it\'\'s\': y\n',
	'a key with spaces': 'basis set: def2-SVP\n键 名 : 1\n',
	'a key starting with a digit or a sign': '2d: 1\n-x: 2\n$ref: 3\n(注): 4\n',
	'an emoji key': '🧪: 1\n',
	'a key with an anchor, and its alias': '&k 甲: &v 1\n乙: *v\n',
	'a list not indented': '溶剂:\n- 水\n- "气: 相"\n- 名: 甲\n  值: 乙\n',
	'a list indented': '溶剂:\n  - 水\n  - 气相\n',
	'a map': '宏:\n  Ha: \\hat{H}\n\n  # 里面的注释\n  title: 里面的\n',
	'block text with lines like fields': '说明: |\n  title: 不是标题\n  - 一\n\n  # 不是注释\n',
	'block text folded, stripped': '说明: >-\n  一\n  二\n',
	'block text with its indentation given': '说明: |2\n    缩进\n  "没关的引号\n',
	'block text in a list': '说明:\n- |\n  "没关\n- >-\n  [没关\n',
	'a quoted string over lines, not indented': '说明: "第一行\ntitle: 不是标题\n\\"parent: 也不是\n最后"\n',
	'a single-quoted string over lines, not indented': "说明: '第一行\ntitle: it''s\n最后' # 注释\n",
	'a quoted string over lines in a list': '说明:\n  - "第一行\ntitle: 不是\n最后"\n  - 二\n',
	'a flow list over lines, not indented': '标签: [\n甲, # 注释 ]\n"title: ]",\nit\'s,\n乙\n]\n',
	'a flow map over lines': '参数: {\n  title: 里面的,\n  "a":"}",\n  b: [1, 2]\n}\n',
	'plain text over lines': '说明: 第一行\n  "第二行\n  [第三行\n',
	'plain text with quotes and brackets in it': "说明: it's [a\n乙: 5\" x {\n",
	'comments and blank lines': '\n# 上面的注释 title: x\n方法: B3LYP # 行尾\n\n# 下面的注释\n\n',
	'no value': '空:\n空二: # 注释\n',
	'a tag': '日: !!str 2026-12-27\n文: !!str |\n  "a\n',
};

/** How the changed field itself may be written. */
const TITLES: Record<string, string> = {
	'plain': 'title: 旧标题\n',
	'quoted': 'title: "旧: 标题" # 注释\n',
	'over lines, quoted': 'title: "旧\n方法: 不是键\n标题" # 注释\n',
	'block text': 'title: |\n  旧\n\n  # 标题\n',
	'plain over lines': 'title: 旧\n  标题\n',
	'a quoted key': '"title": 旧\n',
	'a key with space after it': "'title' : 旧\n",
};

for (const [name, fields] of Object.entries(NEIGHBOURS)) {
	test(`the others stay: ${name}`, () => {
		for (const title of Object.values(TITLES)) {
			for (const yaml of [`${title}${fields}`, `${fields}${title}`, `${fields}${title}tags: [a]\n`, `order: 1\n${title}${fields}parent: p\n`]) {
				for (const source of [page(yaml), page(yaml).replaceAll('\n', '\r\n'), `\uFEFF${page(yaml)}`]) {
					for (const value of ['新: "标题"', null]) {
						const next = changed(source, 'title', value);
						// The fields' bytes, not only their values.
						const kept = source.includes('\r\n') ? fields.replaceAll('\n', '\r\n') : fields;
						if (value !== null) assert.ok(next.includes(kept), next);
						assert.equal(next.startsWith('\uFEFF'), source.startsWith('\uFEFF'));
						if (source.includes('\r\n')) assert.doesNotMatch(next, /[^\r]\n/u);
					}
				}
			}
		}
		// Added, where there was none.
		changed(page(fields), 'title', '新');
		changed(page(fields), 'order', 3);
		assert.equal(setFrontmatterField(page(fields), 'title', null), page(fields), 'none to take out: nothing changed');
	});
}

test('only the field changed is written over: every other byte as it was', () => {
	const source = '---\r\n# 头\r\ntitle: 旧 # 标题\r\n方法:  B3LYP\r\n\r\n# 注\r\n基组: "def2-SVP"\r\ntags: [a]\r\n---\r\n正文';
	assert.equal(setFrontmatterField(source, 'title', '新标题'), source.replace('旧', '"新标题"'));
	assert.equal(setFrontmatterField(source, 'title', null), source.replace('title: 旧 # 标题\r\n', ''));
	assert.equal(setFrontmatterField(source, 'parent', 'p'), source.replace('[a]\r\n', '[a]\r\nparent: "p"\r\n'));
});

test('a key written in quotes is that key: changed where it is, in its quotes, not added again', () => {
	assert.equal(setFrontmatterField(page('"title": 旧\n方法: x\n'), 'title', '新'), page('"title": "新"\n方法: x\n'));
	assert.equal(setFrontmatterField(page("'title' : 旧\n"), 'title', '新'), page("'title' : \"新\"\n"));
	assert.equal(setFrontmatterField(page('"title": 旧\n方法: x\n'), 'title', null), page('方法: x\n'));
});

test('the page head and a row’s values keep the author’s own properties too', () => {
	const source = page('title: 旧\n方法: B3LYP\ndescription: |\n  一\n  # 二\nmy.key: 1\npubDate: 2026-10-17\ntags:\n- 甲\n基 组: x\ndraft: true\nheroImage: a.png\n封面说明: y\nprops:\n  能量: 1\n溶剂: 水\n');
	const own = (values: Record<string, unknown>) => ['方法', 'my.key', '基 组', '封面说明', '溶剂'].map((key) => values[key]);
	const edited = updateRetainNoteFrontmatter(source, { title: '新', description: '', pubDate: '2026-10-18', tags: [], draft: false, icon: '🧪', cover: '', coverY: 10, props: { 能量: 2 } });
	assert.deepEqual(own(read(edited)), ['B3LYP', 1, 'x', 'y', '水']);
	const covered = updateRetainNoteFrontmatter(source, { title: '新', description: '', pubDate: '2026-10-18', tags: [], draft: false, cover: 'b.png', coverY: 10 });
	assert.match(covered, /^heroImage: "b\.png"\nheroImagePosition: 10\n封面说明: y$/mu);
	assert.deepEqual(own(read(setFrontmatterProps(source, null))), ['B3LYP', 1, 'x', 'y', '水']);
	assert.deepEqual(read(setFrontmatterProps(source, { 能量: 3 })), { ...read(source), props: { 能量: 3 } });
});

test('taken out from after block text, what is left does not become part of that text', () => {
	const kept = page('说明: |+\n  一\n\ntitle: 旧\n\n\n  # 注释\n方法: x\n');
	assert.match(changed(kept, 'title', null), /^# 注释$/mu);
	changed(page('说明: |+\n  一\ntitle: 旧\n\n方法: x\n'), 'title', null);
	assert.match(changed(page('说明: |\n  一\ntitle: 旧\n  # 注释\n方法: x\n'), 'title', null), /# 注释/u);
});

test('YAML that is broken loses nothing: put right where only the field changed is wrong, else refused', () => {
	// A quote or bracket never closed ends with its line; the fields after it are kept.
	assert.equal(setFrontmatterField(page('title: "旧\n方法: x\n基组: "y"\n'), 'title', '新'), page('title: "新"\n方法: x\n基组: "y"\n'));
	assert.equal(setFrontmatterField(page('title: 旧\ntags: [没关\n方法: x\n'), 'title', '新'), page('title: "新"\ntags: [没关\n方法: x\n'));
	assert.equal(setFrontmatterField(page('title: 甲: 乙\n方法: x\n'), 'title', '新'), page('title: "新"\n方法: x\n'));
	assert.equal(setFrontmatterField(page('title: 旧\n不是属性的一行\n方法: x\n'), 'title', '新'), page('title: "新"\n不是属性的一行\n方法: x\n'));
	// Lines that would go with the field and are not its value; a top that is no list of fields.
	for (const yaml of ['title: 旧\n  方法: x\n', 'title: "旧"\n  方法: x\n', 'title: 旧\n- 方法\n', 'title: "旧\n  方法: x\n', '{ title: 旧, 方法: x }\n', '  title: 旧\n  方法: x\n', '? title\n: 旧\n']) {
		assert.throws(() => setFrontmatterField(page(yaml), 'title', '新'), /YAML/u, yaml);
	}
	// Another field's trouble does not stop it, nor one not there being taken out.
	assert.match(setFrontmatterField(page('甲: 1\n  乙: 2\ntitle: 旧\n'), 'title', '新'), /^甲: 1\n {2}乙: 2\ntitle: "新"$/mu);
	assert.equal(setFrontmatterField(page('  甲: 1\n'), 'parent', null), page('  甲: 1\n'));
	assert.throws(() => setFrontmatterField(page('  甲: 1\n  parent: p\n'), 'parent', null), /YAML/u, 'there, and not to be told apart: said, not passed over');
});

test('a row’s title: in single quotes, none kept as an empty one, the whole of the old one replaced', () => {
	assert.equal(setFrontmatterTitle(page('title: "旧\n  标题" # 注\n方法: x\n'), " O'Neil "), page("title: 'O''Neil' # 注\n方法: x\n"));
	assert.equal(setFrontmatterTitle(page('title: 旧\n'), ''), page("title: ''\n"));
	assert.equal(setFrontmatterTitle('---\n方法: x\n---\ntitle: 正文\n', '新'), "---\n方法: x\ntitle: '新'\n---\ntitle: 正文\n");
});
