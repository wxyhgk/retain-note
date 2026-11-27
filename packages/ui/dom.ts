/**
 * Making the page's elements by hand (the parts drawn without React: block cards and sheets, the Office viewer, the
 * RetainNote's own few), the same way everywhere.
 */

/** A `tag` element, of `className` when one is given, holding `text` when given. */
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const made = document.createElement(tag);
	if (className) made.className = className;
	if (text !== undefined) made.textContent = text;
	return made;
}

/**
 * A button of a block in the editor, saying `label` (and `title` when hovered), doing `action` when clicked. Pressing it
 * leaves the editor's selection and focus where they are (no mousedown), and its click goes no further.
 */
export function blockButton(label: string, action: () => void, title = ''): HTMLButtonElement {
	const made = element('button', '', label);
	made.type = 'button';
	if (title) made.title = title;
	made.addEventListener('mousedown', (event) => event.preventDefault());
	made.addEventListener('click', (event) => {
		event.preventDefault();
		action();
	});
	return made;
}
