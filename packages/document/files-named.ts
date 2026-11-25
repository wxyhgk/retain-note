/** The article's files a piece of its Markdown names (`./img/a.png`, `@file ./assets/opt.log`), as `img/a.png`. */
export function filesNamed(markdown: string): string[] {
	const found = new Set<string>();
	for (const match of markdown.matchAll(/\.\/((?:img|assets)\/[^\s)"'<>\]]+)/gu)) {
		let path = match[1]!;
		try {
			path = decodeURI(path);
		} catch {
			// Kept as written.
		}
		found.add(path);
	}
	return [...found];
}
