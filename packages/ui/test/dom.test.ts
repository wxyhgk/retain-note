import assert from 'node:assert/strict';
import test from 'node:test';

import { blockButton, element } from '../dom.ts';

/** Just enough of a page's document for elements made by hand. */
class FakeElement extends EventTarget {
	className = '';
	textContent = '';
	title = '';
	type = '';
	readonly tagName: string;
	constructor(tagName: string) {
		super();
		this.tagName = tagName;
	}
}
Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (tag: string) => new FakeElement(tag.toUpperCase()) } });

test('an element of a tag, with its class and words when given', () => {
	const plain = element('div') as unknown as FakeElement;
	assert.equal(plain.tagName, 'DIV');
	assert.equal(plain.className, '');
	assert.equal(plain.textContent, '');
	const said = element('span', 'note', '说明') as unknown as FakeElement;
	assert.equal(said.className, 'note');
	assert.equal(said.textContent, '说明');
	assert.equal((element('p', '', '') as unknown as FakeElement).textContent, '');
});

test('a block’s button: does its action on a click, leaves the editor’s selection on a press', () => {
	let clicked = 0;
	const button = blockButton('打开', () => (clicked += 1), '在新标签页打开') as unknown as FakeElement;
	assert.equal(button.type, 'button');
	assert.equal(button.textContent, '打开');
	assert.equal(button.title, '在新标签页打开');
	const press = new Event('mousedown', { cancelable: true });
	button.dispatchEvent(press);
	assert.equal(press.defaultPrevented, true);
	const click = new Event('click', { cancelable: true });
	button.dispatchEvent(click);
	assert.equal(click.defaultPrevented, true);
	assert.equal(clicked, 1);
	assert.equal((blockButton('x', () => {}) as unknown as FakeElement).title, '');
});
