/**
 * A page opened otherwise takes the place of the one in the tab open, as in Notion; asked for in a tab of its own
 * (在新标签页打开, ⌘-click on a link, the strip's ＋), it is said here first, and the strip (PageStrip.tsx) takes it as
 * the page is shown.
 */
let wanted: string | null = null;

/** Opens `slug` by `open`, in a tab of its own; not shown after all (a save refused, no such page): forgotten. */
export async function inNewTab(slug: string, open: () => Promise<boolean>): Promise<boolean> {
	wanted = slug;
	let shown = false;
	try {
		shown = await open();
	} finally {
		if (!shown && wanted === slug) wanted = null;
	}
	return shown;
}

/** Whether `slug`, now shown, was asked for in a tab of its own (once). */
export function takeNewTab(slug: string): boolean {
	const own = wanted === slug;
	wanted = null;
	return own;
}
